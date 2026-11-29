#pragma once

#include "SoulGlue.h"
#include "SoulToneStack.h"
#include "SoulTypes.h"
#include "TapeSaturator.h"
#include "WowFlutter.h"

#include <vector>

namespace kyro::soul
{
//==============================================================================
/**
    The whole SOUL chain, JUCE-free so it can be unit-tested on its own.

        in -> wow/flutter (variable transport) -> drive into ADAA tape
           saturation, blended against the transported signal -> tape glue
           (one-knob compressor) -> soul tone stack -> output trim -> bypass
           blend

    Every macro-derived value is smoothed per sample and the filter shapes are
    re-designed every 32 samples from that smoothed value, so turning the knob
    (by hand or from automation) can never step a coefficient hard enough to
    click. `process()` allocates nothing, locks nothing and never touches a
    shared pointer.
*/
class SoulEngine
{
public:
    void prepare (double sampleRate, int maxBlockSize, int numChannels);
    void reset();

    void setParameters (const Parameters& parameters) noexcept;

    void process (float* const* channels, int numChannels, int numSamples) noexcept;

    double getSampleRate() const noexcept { return fs; }

private:
    struct ChannelState
    {
        WowFlutter wow;
        TapeSaturator saturator;
        SoulToneStack tone;
        SoulGlue glue;

        SmoothedValue soul;
        SmoothedValue trimGain;
        SmoothedValue bypassMix;

        float driveGain = 1.0f;
        float makeupGain = 1.0f;
        float satAmount = 0.0f;

        int controlCounter = 0;
    };

    void updateDerived (ChannelState& channel, float unit) noexcept;

    std::vector<ChannelState> channels;
    double fs = 48000.0;

    float soulTargetPercent = kSoulDefault;
    float trimTargetDb = kTrimDbDefault;
    bool bypassTarget = false;
};
} // namespace kyro::soul
