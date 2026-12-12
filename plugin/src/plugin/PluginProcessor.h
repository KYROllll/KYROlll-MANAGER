#pragma once

#include "core/SoulEngine.h"

#include <juce_audio_processors/juce_audio_processors.h>

//==============================================================================
/**
    KYROlll SOUL — one knob of vintage sample character.

    The processor owns nothing but the parameter tree and the JUCE-free engine;
    every decision about the sound lives in `src/core/`.
*/
class SoulAudioProcessor final : public juce::AudioProcessor
{
public:
    SoulAudioProcessor();
    ~SoulAudioProcessor() override = default;

    //==========================================================================
    void prepareToPlay (double sampleRate, int maximumExpectedSamplesPerBlock) override;
    void releaseResources() override;
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    //==========================================================================
    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "KYROlll SOUL"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 0.06; }

    /** Incoming audio level (0…1), smoothed, for the editor's response display. */
    float getInputLevel() const { return inputLevel.load (std::memory_order_relaxed); }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return "SOUL"; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock& destinationData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    //==========================================================================
    static juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout();

    juce::AudioProcessorValueTreeState apvts;

private:
    kyro::soul::SoulEngine engine;

    std::atomic<float>* soulParameter = nullptr;
    std::atomic<float>* trimParameter = nullptr;
    std::atomic<float>* bypassParameter = nullptr;

    std::atomic<float> inputLevel { 0.0f };

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (SoulAudioProcessor)
};
