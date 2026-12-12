#pragma once

#include "ui/FlowerEmblem.h"
#include "ui/SoulControls.h"
#include "ui/SoulScope.h"

#include <juce_audio_processors/juce_audio_processors.h>

class SoulAudioProcessor;

//==============================================================================
/**
    The faceplate: a black instrument panel with the flower and wordmark at the
    top, the SOUL wheel beside its live response display, and a small OUTPUT
    trim and BYPASS switch at the foot. The only moving part is the trace, and
    it stops when the panel is hidden or the effect is off.
*/
class SoulAudioProcessorEditor final : public juce::AudioProcessorEditor,
                                       private juce::Timer
{
public:
    explicit SoulAudioProcessorEditor (SoulAudioProcessor& processorToShow);
    ~SoulAudioProcessorEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void updateSoulReadout();
    void updateTrimReadout();
    void updateScopeState();

    SoulAudioProcessor& audioProcessor;

    kyro::SoulLookAndFeel lookAndFeel;
    kyro::FlowerEmblem emblem;
    kyro::SoulKnob soulKnob;
    kyro::SoulScope scope;
    juce::Slider trimSlider;
    juce::TextButton bypassButton { "BYPASS" };
    juce::Label soulValue;
    juce::Label trimValue;

    std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment> soulAttachment;
    std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment> trimAttachment;
    std::unique_ptr<juce::AudioProcessorValueTreeState::ButtonAttachment> bypassAttachment;

    double lastTickMs = 0.0;
    int lastStillKey = -2;

    juce::Rectangle<int> plateBounds;
    juce::Rectangle<int> headerBounds;
    juce::Rectangle<int> seamBounds;
    juce::Rectangle<int> knobCaptionBounds;
    juce::Rectangle<int> scopeCaptionBounds;
    juce::Rectangle<int> curveCaptionBounds;
    juce::Rectangle<int> readoutBounds;
    juce::Rectangle<int> footerBounds;
    juce::Rectangle<int> trimCaptionBounds;
    juce::Rectangle<int> trimScaleBounds;
    juce::Rectangle<int> bypassCaptionBounds;
    juce::Rectangle<int> serialBounds;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (SoulAudioProcessorEditor)
};
