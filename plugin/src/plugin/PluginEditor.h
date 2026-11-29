#pragma once

#include "ui/FlowerEmblem.h"
#include "ui/SoulControls.h"

#include <juce_audio_processors/juce_audio_processors.h>

class SoulAudioProcessor;

//==============================================================================
/**
    The faceplate: a single SOUL wheel under the flower badge, with a small
    OUTPUT trim and a BYPASS switch. No meters, no menus, no decoration that
    is not part of the instrument.
*/
class SoulAudioProcessorEditor final : public juce::AudioProcessorEditor
{
public:
    explicit SoulAudioProcessorEditor (SoulAudioProcessor& processorToShow);
    ~SoulAudioProcessorEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void updateSoulReadout();
    void updateTrimReadout();

    SoulAudioProcessor& audioProcessor;

    kyro::SoulLookAndFeel lookAndFeel;
    kyro::FlowerEmblem emblem;
    kyro::SoulKnob soulKnob;
    juce::Slider trimSlider;
    juce::TextButton bypassButton { "BYPASS" };
    juce::Label soulValue;
    juce::Label trimValue;

    std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment> soulAttachment;
    std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment> trimAttachment;
    std::unique_ptr<juce::AudioProcessorValueTreeState::ButtonAttachment> bypassAttachment;

    juce::Rectangle<int> plateBounds;
    juce::Rectangle<int> headerBounds;
    juce::Rectangle<int> knobCaptionBounds;
    juce::Rectangle<int> readoutBounds;
    juce::Rectangle<int> footerBounds;
    juce::Rectangle<int> trimCaptionBounds;
    juce::Rectangle<int> serialBounds;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (SoulAudioProcessorEditor)
};
