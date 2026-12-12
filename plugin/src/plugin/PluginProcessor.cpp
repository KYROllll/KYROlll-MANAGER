#include "PluginProcessor.h"
#include "PluginEditor.h"

#include <algorithm>
#include <cmath>

//==============================================================================
SoulAudioProcessor::SoulAudioProcessor()
    : juce::AudioProcessor (BusesProperties()
                                .withInput ("Input", juce::AudioChannelSet::stereo(), true)
                                .withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      apvts (*this, nullptr, "SOUL", createParameterLayout())
{
    soulParameter = apvts.getRawParameterValue ("soul");
    trimParameter = apvts.getRawParameterValue ("output");
    bypassParameter = apvts.getRawParameterValue ("bypass");
}

//==============================================================================
juce::AudioProcessorValueTreeState::ParameterLayout SoulAudioProcessor::createParameterLayout()
{
    juce::AudioProcessorValueTreeState::ParameterLayout layout;

    layout.add (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "soul", 1 },
        "SOUL",
        juce::NormalisableRange<float> (0.0f, 100.0f, 0.1f),
        0.0f,
        juce::AudioParameterFloatAttributes()
            .withLabel ("%")
            .withStringFromValueFunction ([] (float value, int)
                                          { return juce::String (juce::roundToInt (value)) + "%"; })));

    layout.add (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "output", 1 },
        "OUTPUT",
        juce::NormalisableRange<float> (-12.0f, 12.0f, 0.1f),
        0.0f,
        juce::AudioParameterFloatAttributes()
            .withLabel ("dB")
            .withStringFromValueFunction ([] (float value, int)
                                          {
                                              const auto rounded = std::abs (value) < 0.05f ? 0.0f : value;
                                              return juce::String::formatted ("%+.1f dB", double (rounded));
                                          })));

    layout.add (std::make_unique<juce::AudioParameterBool> (
        juce::ParameterID { "bypass", 1 },
        "BYPASS",
        false));

    return layout;
}

//==============================================================================
void SoulAudioProcessor::prepareToPlay (double sampleRate, int maximumExpectedSamplesPerBlock)
{
    const auto channels = std::max (1, getTotalNumOutputChannels());
    engine.prepare (sampleRate, maximumExpectedSamplesPerBlock, channels);

    kyro::soul::Parameters parameters;
    parameters.soulPercent = soulParameter->load (std::memory_order_relaxed);
    parameters.outputTrimDb = trimParameter->load (std::memory_order_relaxed);
    parameters.bypassed = bypassParameter->load (std::memory_order_relaxed) > 0.5f;
    engine.setParameters (parameters);
}

void SoulAudioProcessor::releaseResources()
{
    engine.reset();
}

bool SoulAudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto& mainInput = layouts.getMainInputChannelSet();
    const auto& mainOutput = layouts.getMainOutputChannelSet();

    if (mainInput != mainOutput)
        return false;

    return mainOutput == juce::AudioChannelSet::mono()
        || mainOutput == juce::AudioChannelSet::stereo();
}

void SoulAudioProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi)
{
    juce::ignoreUnused (midi);
    juce::ScopedNoDenormals noDenormals;

    const auto totalOutputs = getTotalNumOutputChannels();
    const auto numSamples = buffer.getNumSamples();

    for (int channel = getTotalNumInputChannels(); channel < totalOutputs; ++channel)
        buffer.clear (channel, 0, numSamples);

    if (numSamples <= 0 || totalOutputs <= 0)
        return;

    // Incoming level, smoothed, for the editor's response display.
    if (numSamples > 0 && totalOutputs > 0)
    {
        const auto* src = buffer.getReadPointer (0);
        double sum = 0.0;
        for (int i = 0; i < numSamples; ++i)
        {
            const auto v = double (src[i]);
            sum += v * v;
        }
        const auto rms = std::sqrt (sum / double (numSamples));
        const auto current = inputLevel.load (std::memory_order_relaxed);
        const auto smoothed = current * 0.85f + float (rms) * 0.15f;
        inputLevel.store (smoothed, std::memory_order_relaxed);
    }

    kyro::soul::Parameters parameters;
    parameters.soulPercent = soulParameter->load (std::memory_order_relaxed);
    parameters.outputTrimDb = trimParameter->load (std::memory_order_relaxed);
    parameters.bypassed = bypassParameter->load (std::memory_order_relaxed) > 0.5f;

    engine.setParameters (parameters);
    engine.process (buffer.getArrayOfWritePointers(), totalOutputs, numSamples);
}

//==============================================================================
juce::AudioProcessorEditor* SoulAudioProcessor::createEditor()
{
    return new SoulAudioProcessorEditor (*this);
}

//==============================================================================
void SoulAudioProcessor::getStateInformation (juce::MemoryBlock& destinationData)
{
    if (auto state = apvts.copyState().createXml())
        copyXmlToBinary (*state, destinationData);
}

void SoulAudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    if (auto state = getXmlFromBinary (data, sizeInBytes))
        if (state->hasTagName (apvts.state.getType()))
            apvts.replaceState (juce::ValueTree::fromXml (*state));
}

//==============================================================================
// The factory every JUCE wrapper looks for in the shared code.
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new SoulAudioProcessor();
}
