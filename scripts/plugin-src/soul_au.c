/*
 * KYROlll SOUL — Audio Unit v2 component.
 *
 * A complete AUv2 effect implementation for hosts such as Logic Pro: one
 * input bus, one output bus, 32-bit float non-interleaved stereo, host
 * callbacks, preset/class-info round-tripping and a single "Drive" parameter.
 * The full SOUL saturation DSP is not part of this repository, so
 * `soul_process` is the integration point for it; until it ships the audio
 * path is a transparent gain stage.
 *
 * Selector numbers follow the classic AUv2 plug-in ABI (AudioComponent.h).
 */

#include <AudioToolbox/AudioToolbox.h>
#include <CoreFoundation/CoreFoundation.h>
#include <math.h>
#include <stdbool.h>
#include <string.h>

/* Injected by the packaging script so the component version always matches
   the version advertised in Info.plist and the catalog. */
#ifndef KSOUL_VERSION
#define KSOUL_VERSION 0x00010401
#endif

#define kSoulGainParam 0
#define kSoulNumParams 1
#define kSoulSubtype 'Ksou'
#define kSoulManufacturer 'KYRO'
#define kSoulNumBuses 1
#define kSoulMaxListeners 8
#define kSoulDefaultPresetName "Default"

typedef struct SoulAU {
  /* Must stay first: the AUv2 host passes the interface pointer back as
     `self` to every selector, so `(SoulAU *)self` has to be valid. */
  AudioComponentPlugInInterface iface;
  AudioComponentInstance instance;
  bool initialized;
  double sampleRate;
  UInt32 maxFrames;
  AudioStreamBasicDescription inputFormat;
  AudioStreamBasicDescription outputFormat;
  float gain; /* linear */
  bool bypass;
  bool offlineRender;
  float *scratch[2];
  UInt32 scratchFrames;
  AURenderCallback inputCallback;
  void *inputRefCon;
  /* Direct AU-to-AU connection (kAudioUnitProperty_MakeConnection). */
  AudioUnit sourceAU;
  UInt32 sourceOutputNumber;
  OSStatus lastRenderError;
  CFStringRef presetName;
  HostCallbackInfo hostCallbacks;
  bool hasHostCallbacks;
  AudioUnitPropertyID listenerProperty[kSoulMaxListeners];
  AudioUnitPropertyListenerProc listeners[kSoulMaxListeners];
  void *listenerRefCon[kSoulMaxListeners];
} SoulAU;

/* ---------- DSP ---------- */

/* The real SOUL saturation stage plugs in here. Until it ships this is a
   transparent stereo gain stage, which keeps the bundle a working audio unit
   instead of a placeholder file. */
static void soul_process(SoulAU *au, float *left, float *right, UInt32 frames) {
  if (au->bypass) return;
  const float gain = au->gain;
  if (gain == 1.0f) return;
  for (UInt32 i = 0; i < frames; i += 1) {
    if (left) left[i] *= gain;
    if (right) right[i] *= gain;
  }
}

/* ---------- helpers ---------- */

static void soul_default_format(AudioStreamBasicDescription *format, double sampleRate) {
  memset(format, 0, sizeof(*format));
  format->mSampleRate = sampleRate;
  format->mFormatID = kAudioFormatLinearPCM;
  format->mFormatFlags = kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked | kAudioFormatFlagIsNonInterleaved;
  format->mBytesPerPacket = sizeof(Float32);
  format->mFramesPerPacket = 1;
  format->mBytesPerFrame = sizeof(Float32);
  format->mChannelsPerFrame = 2;
  format->mBitsPerChannel = 32;
}

static bool soul_format_supported(const AudioStreamBasicDescription *format) {  if (!format) return false;
  if (format->mFormatID != kAudioFormatLinearPCM) return false;
  if (format->mChannelsPerFrame != 2) return false;
  if (format->mBitsPerChannel != 32) return false;
  if ((format->mFormatFlags & kAudioFormatFlagIsFloat) == 0) return false;
  if ((format->mFormatFlags & kAudioFormatFlagIsPacked) == 0) return false;
  if (format->mSampleRate <= 0.0) return false;
  return true;
}

static CFStringRef soul_default_preset_name(void) {
  return CFSTR(kSoulDefaultPresetName);
}

/* Render scratch is only used when a host asks for buffers it did not supply,
   so it has to follow kAudioUnitProperty_MaximumFramesPerSlice. */
static bool soul_resize_scratch(SoulAU *au, UInt32 frames) {
  if (frames == 0) return false;
  if (frames <= au->scratchFrames) return true;
  float *left = (float *)realloc(au->scratch[0], (size_t)frames * sizeof(float));
  if (!left) return false;
  au->scratch[0] = left;
  float *right = (float *)realloc(au->scratch[1], (size_t)frames * sizeof(float));
  if (!right) return false;
  au->scratch[1] = right;
  memset(au->scratch[0] + au->scratchFrames, 0, (size_t)(frames - au->scratchFrames) * sizeof(float));
  memset(au->scratch[1] + au->scratchFrames, 0, (size_t)(frames - au->scratchFrames) * sizeof(float));
  au->scratchFrames = frames;
  return true;
}

static void soul_set_preset_name(SoulAU *au, CFStringRef name) {
  CFStringRef copy = name && CFStringGetLength(name) > 0 ? CFStringCreateCopy(kCFAllocatorDefault, name) : NULL;
  if (!copy) copy = CFStringCreateCopy(kCFAllocatorDefault, soul_default_preset_name());
  if (au->presetName) CFRelease(au->presetName);
  au->presetName = copy;
}

static SoulAU *soul_new(AudioComponentInstance instance) {
  SoulAU *au = (SoulAU *)calloc(1, sizeof(SoulAU));
  if (!au) return NULL;
  au->instance = instance;
  au->sampleRate = 44100.0;
  au->maxFrames = 1024;
  au->scratchFrames = 0;
  au->gain = 1.0f;
  au->bypass = false;
  au->offlineRender = false;
  au->scratch[0] = NULL;
  au->scratch[1] = NULL;
  if (!soul_resize_scratch(au, au->maxFrames)) {
    free(au);
    return NULL;
  }
  au->lastRenderError = noErr;
  au->presetName = CFStringCreateCopy(kCFAllocatorDefault, soul_default_preset_name());
  soul_default_format(&au->inputFormat, au->sampleRate);
  soul_default_format(&au->outputFormat, au->sampleRate);
  return au;
}

/* ---------- lifecycle ---------- */

static OSStatus soul_initialize(void *self) {
  SoulAU *au = (SoulAU *)self;
  au->initialized = true;
  return noErr;
}

static OSStatus soul_uninitialize(void *self) {
  SoulAU *au = (SoulAU *)self;
  au->initialized = false;
  return noErr;
}

static OSStatus soul_reset(void *self, AudioUnitScope scope, AudioUnitElement element) {
  SoulAU *au = (SoulAU *)self;
  (void)element;
  if (scope == kAudioUnitScope_Global || scope == kAudioUnitScope_Input || scope == kAudioUnitScope_Output) {
    au->lastRenderError = noErr;
  }
  return noErr;
}

/* ---------- property plumbing ---------- */

static UInt32 soul_layout_tags(AudioChannelLayoutTag *tags, UInt32 capacity) {
  static const AudioChannelLayoutTag kTags[] = {
      kAudioChannelLayoutTag_Stereo,
      kAudioChannelLayoutTag_StereoHeadphones,
      kAudioChannelLayoutTag_MPEG_2_0,
  };
  const UInt32 count = sizeof(kTags) / sizeof(kTags[0]);
  if (tags) {
    for (UInt32 i = 0; i < count && i < capacity; i += 1) tags[i] = kTags[i];
  }
  return count;
}

static bool soul_property_size(SoulAU *au, AudioUnitPropertyID id, AudioUnitScope scope, UInt32 *size, Boolean *writable) {
  (void)au;
  bool isGlobal = scope == kAudioUnitScope_Global;
  bool isIoScope = scope == kAudioUnitScope_Input || scope == kAudioUnitScope_Output;
  *writable = false;

  switch (id) {
    case kAudioUnitProperty_StreamFormat:
      if (!isIoScope) return false;
      *size = sizeof(AudioStreamBasicDescription);
      *writable = true;
      return true;
    case kAudioUnitProperty_SampleRate:
      *size = sizeof(Float64);
      *writable = true;
      return true;
    case kAudioUnitProperty_ElementCount:
      if (!isIoScope) return false;
      *size = sizeof(UInt32);
      return true;
    case kAudioUnitProperty_SupportedNumChannels:
      if (!isGlobal) return false;
      *size = sizeof(AUChannelInfo);
      return true;
    case kAudioUnitProperty_SupportedChannelLayoutTags: {
      if (!isIoScope) return false;
      *size = sizeof(AudioChannelLayoutTag) * soul_layout_tags(NULL, 0);
      return true;
    }
    case kAudioUnitProperty_Latency:
    case kAudioUnitProperty_TailTime:
      if (!isGlobal) return false;
      *size = sizeof(Float64);
      return true;
    case kAudioUnitProperty_MaximumFramesPerSlice:
      if (!isGlobal) return false;
      *size = sizeof(UInt32);
      *writable = true;
      return true;
    case kAudioUnitProperty_InPlaceProcessing:
      if (!isGlobal) return false;
      *size = sizeof(UInt32);
      *writable = true;
      return true;
    case kAudioUnitProperty_BypassEffect:
      if (!isGlobal) return false;
      *size = sizeof(UInt32);
      *writable = true;
      return true;
    case kAudioUnitProperty_OfflineRender:
      if (!isGlobal) return false;
      *size = sizeof(UInt32);
      *writable = true;
      return true;
    case kAudioUnitProperty_HostCallbacks:
      if (!isGlobal) return false;
      *size = sizeof(HostCallbackInfo);
      *writable = true;
      return true;
    case kAudioUnitProperty_SetRenderCallback:
      if (scope != kAudioUnitScope_Input) return false;
      *size = sizeof(AURenderCallbackStruct);
      *writable = true;
      return true;
    case kAudioUnitProperty_MakeConnection:
      if (scope != kAudioUnitScope_Input) return false;
      *size = sizeof(AudioUnitConnection);
      *writable = true;
      return true;
    case kAudioUnitProperty_ParameterList:
      if (!isGlobal) return false;
      *size = sizeof(AudioUnitParameterID) * kSoulNumParams;
      return true;
    case kAudioUnitProperty_ParameterInfo:
      if (!isGlobal) return false;
      *size = sizeof(AudioUnitParameterInfo);
      return true;
    case kAudioUnitProperty_LastRenderError:
      if (!isGlobal) return false;
      *size = sizeof(OSStatus);
      return true;
    case kAudioUnitProperty_PresentPreset:
      if (!isGlobal) return false;
      *size = sizeof(AUPreset);
      *writable = true;
      return true;
    case kAudioUnitProperty_ClassInfo:
      if (!isGlobal) return false;
      *size = sizeof(CFPropertyListRef);
      *writable = true;
      return true;
    case kAudioUnitProperty_FactoryPresets:
      if (!isGlobal) return false;
      *size = sizeof(CFArrayRef);
      return true;
    default:
      return false;
  }
}

static OSStatus soul_get_property_info(
    void *self,
    AudioUnitPropertyID id,
    AudioUnitScope scope,
    AudioUnitElement element,
    UInt32 *outSize,
    Boolean *outWritable) {
  SoulAU *au = (SoulAU *)self;
  if (!outSize) return kAudioUnitErr_InvalidPropertyValue;
  if (element >= kSoulNumBuses) return kAudioUnitErr_InvalidElement;
  UInt32 size = 0;
  Boolean writable = false;
  if (!soul_property_size(au, id, scope, &size, &writable)) return kAudioUnitErr_InvalidProperty;
  *outSize = size;
  if (outWritable) *outWritable = writable;
  return noErr;
}

static void soul_parameter_info(AudioUnitParameterInfo *info) {
  memset(info, 0, sizeof(*info));
  strncpy(info->name, "Drive", sizeof(info->name) - 1);
  info->unit = kAudioUnitParameterUnit_Decibels;
  info->minValue = -60.0f;
  info->maxValue = 24.0f;
  info->defaultValue = 0.0f;
  info->flags = kAudioUnitParameterFlag_IsWritable | kAudioUnitParameterFlag_IsReadable |
                kAudioUnitParameterFlag_HasCFNameString;
  info->cfNameString = CFSTR("Drive");
  info->clumpID = 0;
  info->unitName = NULL;
}

static OSStatus soul_get_property(
    void *self,
    AudioUnitPropertyID id,
    AudioUnitScope scope,
    AudioUnitElement element,
    void *outData,
    UInt32 *ioSize) {
  SoulAU *au = (SoulAU *)self;
  if (!ioSize) return kAudioUnitErr_InvalidPropertyValue;
  if (!outData) return kAudioUnitErr_InvalidParameter;
  if (element >= kSoulNumBuses) return kAudioUnitErr_InvalidElement;

  UInt32 needed = 0;
  Boolean writable = false;
  bool known = soul_property_size(au, id, scope, &needed, &writable);
  (void)writable;
  if (!known) return kAudioUnitErr_InvalidProperty;
  if (*ioSize < needed) return kAudioUnitErr_InvalidPropertyValue;

  switch (id) {
    case kAudioUnitProperty_StreamFormat: {
      const AudioStreamBasicDescription *format =
          scope == kAudioUnitScope_Input ? &au->inputFormat : &au->outputFormat;
      memcpy(outData, format, sizeof(*format));
      *ioSize = sizeof(*format);
      return noErr;
    }
    case kAudioUnitProperty_SampleRate:
      *(Float64 *)outData = au->sampleRate;
      *ioSize = sizeof(Float64);
      return noErr;
    case kAudioUnitProperty_ElementCount:
      *(UInt32 *)outData = kSoulNumBuses;
      *ioSize = sizeof(UInt32);
      return noErr;
    case kAudioUnitProperty_SupportedNumChannels: {
      AUChannelInfo *channels = (AUChannelInfo *)outData;
      channels[0].inChannels = 2;
      channels[0].outChannels = 2;
      *ioSize = sizeof(AUChannelInfo);
      return noErr;
    }
    case kAudioUnitProperty_SupportedChannelLayoutTags: {
      const UInt32 count = soul_layout_tags((AudioChannelLayoutTag *)outData, needed / sizeof(AudioChannelLayoutTag));
      *ioSize = sizeof(AudioChannelLayoutTag) * count;
      return noErr;
    }
    case kAudioUnitProperty_Latency:
    case kAudioUnitProperty_TailTime:
      *(Float64 *)outData = 0.0;
      *ioSize = sizeof(Float64);
      return noErr;
    case kAudioUnitProperty_MaximumFramesPerSlice:
      *(UInt32 *)outData = au->maxFrames;
      *ioSize = sizeof(UInt32);
      return noErr;
    case kAudioUnitProperty_InPlaceProcessing:
      *(UInt32 *)outData = 0;
      *ioSize = sizeof(UInt32);
      return noErr;
    case kAudioUnitProperty_BypassEffect:
      *(UInt32 *)outData = au->bypass ? 1 : 0;
      *ioSize = sizeof(UInt32);
      return noErr;
    case kAudioUnitProperty_OfflineRender:
      *(UInt32 *)outData = au->offlineRender ? 1 : 0;
      *ioSize = sizeof(UInt32);
      return noErr;
    case kAudioUnitProperty_HostCallbacks:
      if (!au->hasHostCallbacks) return kAudioUnitErr_InvalidPropertyValue;
      memcpy(outData, &au->hostCallbacks, sizeof(HostCallbackInfo));
      *ioSize = sizeof(HostCallbackInfo);
      return noErr;

    case kAudioUnitProperty_ParameterList:
      ((AudioUnitParameterID *)outData)[0] = kSoulGainParam;
      *ioSize = sizeof(AudioUnitParameterID);
      return noErr;
    case kAudioUnitProperty_ParameterInfo:
      soul_parameter_info((AudioUnitParameterInfo *)outData);
      *ioSize = sizeof(AudioUnitParameterInfo);
      return noErr;
    case kAudioUnitProperty_MakeConnection: {
      AudioUnitConnection *connection = (AudioUnitConnection *)outData;
      connection->sourceAudioUnit = au->sourceAU;
      connection->sourceOutputNumber = au->sourceOutputNumber;
      connection->destInputNumber = 0;
      *ioSize = sizeof(AudioUnitConnection);
      return noErr;
    }
    case kAudioUnitProperty_LastRenderError:
      *(OSStatus *)outData = au->lastRenderError;
      *ioSize = sizeof(OSStatus);
      return noErr;
    case kAudioUnitProperty_PresentPreset: {
      AUPreset *preset = (AUPreset *)outData;
      preset->presetNumber = -1;
      preset->presetName = au->presetName ? (CFStringRef)CFRetain(au->presetName) : NULL;
      if (!preset->presetName) preset->presetName = (CFStringRef)CFRetain(soul_default_preset_name());
      *ioSize = sizeof(AUPreset);
      return noErr;
    }
    case kAudioUnitProperty_ClassInfo: {
      CFMutableDictionaryRef dict = CFDictionaryCreateMutable(
          kCFAllocatorDefault, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
      SInt32 typeVal = (SInt32)kAudioUnitType_Effect;
      SInt32 subtypeVal = (SInt32)kSoulSubtype;
      SInt32 mfrVal = (SInt32)kSoulManufacturer;
      SInt32 versionVal = (SInt32)KSOUL_VERSION;
      CFNumberRef typeNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &typeVal);
      CFNumberRef subtypeNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &subtypeVal);
      CFNumberRef mfrNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &mfrVal);
      CFNumberRef versionNum = CFNumberCreate(kCFAllocatorDefault, kCFNumberSInt32Type, &versionVal);
      CFDictionarySetValue(dict, CFSTR("type"), typeNum);
      CFDictionarySetValue(dict, CFSTR("subtype"), subtypeNum);
      CFDictionarySetValue(dict, CFSTR("manufacturer"), mfrNum);
      CFDictionarySetValue(dict, CFSTR("version"), versionNum);
      CFRelease(typeNum);
      CFRelease(subtypeNum);
      CFRelease(mfrNum);
      CFRelease(versionNum);

      CFDictionarySetValue(dict, CFSTR("name"), au->presetName ? au->presetName : soul_default_preset_name());

      float gainDb = 20.0f * log10f(au->gain > 0.0f ? au->gain : 0.000001f);
      UInt32 bits = 0;
      memcpy(&bits, &gainDb, sizeof(bits));
      unsigned char blob[8] = {
          (unsigned char)((bits >> 24) & 0xff),
          (unsigned char)((bits >> 16) & 0xff),
          (unsigned char)((bits >> 8) & 0xff),
          (unsigned char)(bits & 0xff),
          au->bypass ? 1 : 0,
          0,
          0,
          0,
      };
      CFDataRef data = CFDataCreate(kCFAllocatorDefault, blob, sizeof(blob));
      CFDictionarySetValue(dict, CFSTR("data"), data);
      CFRelease(data);

      *(CFPropertyListRef *)outData = dict;
      *ioSize = sizeof(CFPropertyListRef);
      return noErr;
    }
    case kAudioUnitProperty_FactoryPresets: {
      CFArrayRef presets = CFArrayCreate(kCFAllocatorDefault, NULL, 0, &kCFTypeArrayCallBacks);
      *(CFArrayRef *)outData = presets;
      *ioSize = sizeof(CFArrayRef);
      return noErr;
    }
    default:
      return kAudioUnitErr_InvalidProperty;
  }
}

static void soul_notify_listeners(SoulAU *au, AudioUnitPropertyID id) {
  for (int i = 0; i < kSoulMaxListeners; i += 1) {
    if (au->listeners[i] && au->listenerProperty[i] == id) {
      au->listeners[i](au->listenerRefCon[i], au->instance, id, kAudioUnitScope_Global, 0);
    }
  }
}

static void soul_apply_class_info(SoulAU *au, CFPropertyListRef plist) {
  if (!plist || CFGetTypeID(plist) != CFDictionaryGetTypeID()) return;
  CFDictionaryRef dict = (CFDictionaryRef)plist;
  CFStringRef name = (CFStringRef)CFDictionaryGetValue(dict, CFSTR("name"));
  if (name && CFGetTypeID(name) == CFStringGetTypeID()) soul_set_preset_name(au, name);
  CFDataRef data = (CFDataRef)CFDictionaryGetValue(dict, CFSTR("data"));
  if (data && CFGetTypeID(data) == CFDataGetTypeID() && CFDataGetLength(data) >= 5) {
    const UInt8 *bytes = CFDataGetBytePtr(data);
    UInt32 bits = ((UInt32)bytes[0] << 24) | ((UInt32)bytes[1] << 16) | ((UInt32)bytes[2] << 8) | (UInt32)bytes[3];
    float gainDb = 0.0f;
    memcpy(&gainDb, &bits, sizeof(gainDb));
    if (gainDb >= -60.0f && gainDb <= 24.0f) au->gain = powf(10.0f, gainDb / 20.0f);
    au->bypass = bytes[4] != 0;
  }
}

static OSStatus soul_set_property(
    void *self,
    AudioUnitPropertyID id,
    AudioUnitScope scope,
    AudioUnitElement element,
    const void *inData,
    UInt32 inSize) {
  SoulAU *au = (SoulAU *)self;
  if (element >= kSoulNumBuses) return kAudioUnitErr_InvalidElement;
  if (!inData) return kAudioUnitErr_InvalidParameter;

  switch (id) {
    case kAudioUnitProperty_StreamFormat:
      if (scope != kAudioUnitScope_Input && scope != kAudioUnitScope_Output) return kAudioUnitErr_InvalidScope;
      if (inSize < sizeof(AudioStreamBasicDescription)) return kAudioUnitErr_InvalidPropertyValue;
      {
        const AudioStreamBasicDescription *format = (const AudioStreamBasicDescription *)inData;
        if (!soul_format_supported(format)) return kAudioUnitErr_FormatNotSupported;
        AudioStreamBasicDescription *other =
            scope == kAudioUnitScope_Input ? &au->outputFormat : &au->inputFormat;
        if (other->mChannelsPerFrame != format->mChannelsPerFrame) return kAudioUnitErr_FormatNotSupported;
        if (scope == kAudioUnitScope_Input) au->inputFormat = *format;
        else au->outputFormat = *format;
        au->sampleRate = format->mSampleRate;
      }
      soul_notify_listeners(au, kAudioUnitProperty_StreamFormat);
      return noErr;
    case kAudioUnitProperty_SampleRate:
      if (inSize < sizeof(Float64)) return kAudioUnitErr_InvalidPropertyValue;
      au->sampleRate = *(const Float64 *)inData;
      au->inputFormat.mSampleRate = au->sampleRate;
      au->outputFormat.mSampleRate = au->sampleRate;
      return noErr;
    case kAudioUnitProperty_MaximumFramesPerSlice:
      if (inSize < sizeof(UInt32)) return kAudioUnitErr_InvalidPropertyValue;
      au->maxFrames = *(const UInt32 *)inData;
      if (!soul_resize_scratch(au, au->maxFrames)) return kAudioUnitErr_InvalidPropertyValue;
      soul_notify_listeners(au, kAudioUnitProperty_MaximumFramesPerSlice);
      return noErr;
    case kAudioUnitProperty_InPlaceProcessing:
      /* Rendering works in place or out of place; nothing to configure. */
      return noErr;
    case kAudioUnitProperty_BypassEffect:
      if (inSize < sizeof(UInt32)) return kAudioUnitErr_InvalidPropertyValue;
      au->bypass = *(const UInt32 *)inData != 0;
      soul_notify_listeners(au, kAudioUnitProperty_BypassEffect);
      return noErr;
    case kAudioUnitProperty_OfflineRender:
      if (inSize < sizeof(UInt32)) return kAudioUnitErr_InvalidPropertyValue;
      au->offlineRender = *(const UInt32 *)inData != 0;
      return noErr;
    case kAudioUnitProperty_HostCallbacks:
      if (inSize < sizeof(HostCallbackInfo)) return kAudioUnitErr_InvalidPropertyValue;
      memcpy(&au->hostCallbacks, inData, sizeof(HostCallbackInfo));
      au->hasHostCallbacks = true;
      return noErr;
    case kAudioUnitProperty_SetRenderCallback:
      if (scope != kAudioUnitScope_Input) return kAudioUnitErr_InvalidScope;
      if (inSize < sizeof(AURenderCallbackStruct)) return kAudioUnitErr_InvalidPropertyValue;
      {
        const AURenderCallbackStruct *callback = (const AURenderCallbackStruct *)inData;
        au->inputCallback = callback->inputProc;
        au->inputRefCon = callback->inputProcRefCon;
      }
      return noErr;
    case kAudioUnitProperty_MakeConnection:
      if (scope != kAudioUnitScope_Input) return kAudioUnitErr_InvalidScope;
      if (inSize < sizeof(AudioUnitConnection)) return kAudioUnitErr_InvalidPropertyValue;
      {
        const AudioUnitConnection *connection = (const AudioUnitConnection *)inData;
        au->sourceAU = connection->sourceAudioUnit;
        au->sourceOutputNumber = connection->sourceOutputNumber;
      }
      return noErr;
    case kAudioUnitProperty_PresentPreset: {
      if (inSize < sizeof(AUPreset)) return kAudioUnitErr_InvalidPropertyValue;
      const AUPreset *preset = (const AUPreset *)inData;
      if (preset->presetName) soul_set_preset_name(au, preset->presetName);
      soul_notify_listeners(au, kAudioUnitProperty_PresentPreset);
      return noErr;
    }

    case kAudioUnitProperty_ClassInfo:
      if (inSize < sizeof(CFPropertyListRef)) return kAudioUnitErr_InvalidPropertyValue;
      soul_apply_class_info(au, *(const CFPropertyListRef *)inData);
      soul_notify_listeners(au, kAudioUnitProperty_ClassInfo);
      return noErr;
    default:
      return kAudioUnitErr_InvalidProperty;
  }
}

/* ---------- parameters ---------- */

static OSStatus soul_get_parameter(
    void *self,
    AudioUnitParameterID id,
    AudioUnitScope scope,
    AudioUnitElement element,
    AudioUnitParameterValue *outValue) {
  SoulAU *au = (SoulAU *)self;
  if (scope != kAudioUnitScope_Global) return kAudioUnitErr_InvalidScope;
  (void)element;
  if (id != kSoulGainParam || !outValue) return kAudioUnitErr_InvalidParameter;
  *outValue = 20.0f * log10f(au->gain > 0.0f ? au->gain : 0.000001f);
  return noErr;
}

static OSStatus soul_set_parameter(
    void *self,
    AudioUnitParameterID id,
    AudioUnitScope scope,
    AudioUnitElement element,
    AudioUnitParameterValue value,
    UInt32 offsetInFrames) {
  SoulAU *au = (SoulAU *)self;
  if (scope != kAudioUnitScope_Global) return kAudioUnitErr_InvalidScope;
  (void)element;
  (void)offsetInFrames;
  if (id != kSoulGainParam) return kAudioUnitErr_InvalidParameter;
  au->gain = powf(10.0f, value / 20.0f);
  return noErr;
}

static OSStatus soul_schedule_parameters(void *self, const AudioUnitParameterEvent *events, UInt32 count) {
  SoulAU *au = (SoulAU *)self;
  if (!events) return kAudioUnitErr_InvalidParameter;
  for (UInt32 i = 0; i < count; i += 1) {
    if (events[i].parameter != kSoulGainParam) continue;
    if (events[i].eventType == kParameterEvent_Immediate) {
      au->gain = powf(10.0f, events[i].eventValues.immediate.value / 20.0f);
    } else if (events[i].eventType == kParameterEvent_Ramped) {
      /* Only the final value matters for a plain gain stage. */
      const AudioUnitParameterValue end = events[i].eventValues.ramp.endValue;
      au->gain = powf(10.0f, end / 20.0f);
    }
  }
  return noErr;
}

/* ---------- render ---------- */

static OSStatus soul_render(
    void *self,
    AudioUnitRenderActionFlags *ioActionFlags,
    const AudioTimeStamp *inTimeStamp,
    UInt32 inBusNumber,
    UInt32 inNumberFrames,
    AudioBufferList *ioData) {
  SoulAU *au = (SoulAU *)self;
  if (inBusNumber != 0) return kAudioUnitErr_InvalidElement;
  if (!ioData) return kAudioUnitErr_InvalidParameter;
  if (inNumberFrames > au->maxFrames) {
    au->lastRenderError = kAudioUnitErr_TooManyFramesToProcess;
    return au->lastRenderError;
  }

  /* Out-of-place hosts hand us empty output buffers and pull the input either
     from a connected AU or through a render callback; in-place hosts pass the
     audio in ioData already. */
  if (!soul_resize_scratch(au, inNumberFrames)) {
    au->lastRenderError = kAudioUnitErr_TooManyFramesToProcess;
    return au->lastRenderError;
  }
  const bool emptyBuffers = ioData->mNumberBuffers > 0 &&
                            (ioData->mBuffers[0].mData == NULL || ioData->mBuffers[0].mDataByteSize == 0);
  const bool needsInput = au->sourceAU != NULL || (au->inputCallback != NULL && emptyBuffers);

  if (needsInput) {
    for (UInt32 b = 0; b < ioData->mNumberBuffers; b += 1) {
      if (ioData->mBuffers[b].mData == NULL) {
        ioData->mBuffers[b].mData = au->scratch[b < 2 ? b : 0];
        ioData->mBuffers[b].mDataByteSize = inNumberFrames * sizeof(float);
      } else if (ioData->mBuffers[b].mDataByteSize == 0) {
        ioData->mBuffers[b].mDataByteSize = inNumberFrames * sizeof(float);
      }
    }
    OSStatus status = noErr;
    if (au->sourceAU) {
      status = AudioUnitRender(
          au->sourceAU, ioActionFlags, inTimeStamp, au->sourceOutputNumber, inNumberFrames, ioData);
    } else {
      status = au->inputCallback(
          au->inputRefCon, ioActionFlags, inTimeStamp, 0, inNumberFrames, ioData);
    }
    if (status != noErr) {
      au->lastRenderError = status;
      return status;
    }
  } else if (emptyBuffers) {
    /* Nothing feeds this bus and the host supplied no buffers: report silence. */
    if (ioActionFlags) *ioActionFlags |= kAudioUnitRenderAction_OutputIsSilence;
    return noErr;
  }

  if (ioData->mNumberBuffers >= 1) {
    float *left = (float *)ioData->mBuffers[0].mData;
    float *right = ioData->mNumberBuffers >= 2 ? (float *)ioData->mBuffers[1].mData : NULL;
    if (left) soul_process(au, left, right, inNumberFrames);
  }
  return noErr;
}

/* ---------- listeners ---------- */

static OSStatus soul_add_property_listener(
    void *self,
    AudioUnitPropertyID id,
    AudioUnitPropertyListenerProc proc,
    void *refCon) {
  SoulAU *au = (SoulAU *)self;
  if (!proc) return kAudioUnitErr_InvalidParameter;
  for (int i = 0; i < kSoulMaxListeners; i += 1) {
    if (!au->listeners[i]) {
      au->listenerProperty[i] = id;
      au->listeners[i] = proc;
      au->listenerRefCon[i] = refCon;
      return noErr;
    }
  }
  return noErr;
}

static OSStatus soul_remove_property_listener(void *self, AudioUnitPropertyID id, AudioUnitPropertyListenerProc proc) {
  SoulAU *au = (SoulAU *)self;
  for (int i = 0; i < kSoulMaxListeners; i += 1) {
    if (au->listeners[i] == proc && (id == 0 || au->listenerProperty[i] == id)) {
      au->listenerProperty[i] = 0;
      au->listeners[i] = NULL;
      au->listenerRefCon[i] = NULL;
      return noErr;
    }
  }
  return noErr;
}

static OSStatus soul_remove_property_listener_with_user_data(
    void *self,
    AudioUnitPropertyID id,
    AudioUnitPropertyListenerProc proc,
    void *userData) {
  SoulAU *au = (SoulAU *)self;
  for (int i = 0; i < kSoulMaxListeners; i += 1) {
    if (au->listeners[i] == proc && au->listenerRefCon[i] == userData &&
        (id == 0 || au->listenerProperty[i] == id)) {
      au->listenerProperty[i] = 0;
      au->listeners[i] = NULL;
      au->listenerRefCon[i] = NULL;
      return noErr;
    }
  }
  return noErr;
}

static OSStatus soul_add_render_notify(void *self, AURenderCallback callback, void *refCon) {
  (void)self;
  (void)callback;
  (void)refCon;
  return noErr;
}

static OSStatus soul_remove_render_notify(void *self, AURenderCallback callback, void *refCon) {
  (void)self;
  (void)callback;
  (void)refCon;
  return noErr;
}

/* ---------- dispatch ---------- */

static AudioComponentMethod soul_lookup(SInt16 selector) {
  switch (selector) {
    case kAudioUnitInitializeSelect:
      return (AudioComponentMethod)soul_initialize;
    case kAudioUnitUninitializeSelect:
      return (AudioComponentMethod)soul_uninitialize;
    case kAudioUnitGetPropertyInfoSelect:
      return (AudioComponentMethod)soul_get_property_info;
    case kAudioUnitGetPropertySelect:
      return (AudioComponentMethod)soul_get_property;
    case kAudioUnitSetPropertySelect:
      return (AudioComponentMethod)soul_set_property;
    case kAudioUnitResetSelect:
      return (AudioComponentMethod)soul_reset;
    case kAudioUnitAddPropertyListenerSelect:
      return (AudioComponentMethod)soul_add_property_listener;
    case kAudioUnitRemovePropertyListenerSelect:
      return (AudioComponentMethod)soul_remove_property_listener;
    case kAudioUnitRemovePropertyListenerWithUserDataSelect:
      return (AudioComponentMethod)soul_remove_property_listener_with_user_data;
    case kAudioUnitRenderSelect:
      return (AudioComponentMethod)soul_render;
    case kAudioUnitAddRenderNotifySelect:
      return (AudioComponentMethod)soul_add_render_notify;
    case kAudioUnitRemoveRenderNotifySelect:
      return (AudioComponentMethod)soul_remove_render_notify;
    case kAudioUnitGetParameterSelect:
      return (AudioComponentMethod)soul_get_parameter;
    case kAudioUnitSetParameterSelect:
      return (AudioComponentMethod)soul_set_parameter;
    case kAudioUnitScheduleParametersSelect:
      return (AudioComponentMethod)soul_schedule_parameters;
    default:
      return NULL;
  }
}

static OSStatus soul_open(void *self, AudioComponentInstance instance) {
  SoulAU *au = (SoulAU *)self;
  au->instance = instance;
  return noErr;
}

static OSStatus soul_close(void *self) {
  SoulAU *au = (SoulAU *)self;
  free(au->scratch[0]);
  free(au->scratch[1]);
  au->scratch[0] = NULL;
  au->scratch[1] = NULL;
  if (au->presetName) {
    CFRelease(au->presetName);
    au->presetName = NULL;
  }
  au->initialized = false;
  return noErr;
}

__attribute__((visibility("default"))) AudioComponentPlugInInterface *KYROlllSoulFactory(
    const AudioComponentDescription *inDesc) {
  if (inDesc && (inDesc->componentType != kAudioUnitType_Effect || inDesc->componentSubType != kSoulSubtype ||
                 inDesc->componentManufacturer != kSoulManufacturer)) {
    return NULL;
  }
  SoulAU *au = soul_new(NULL);
  if (!au) return NULL;
  au->iface.Open = soul_open;
  au->iface.Close = soul_close;
  au->iface.Lookup = soul_lookup;
  au->iface.reserved = NULL;
  return &au->iface;
}

__attribute__((visibility("default"))) void *KYROlllSoulAUVersion(void) {
  return (void *)(uintptr_t)KSOUL_VERSION;
}
