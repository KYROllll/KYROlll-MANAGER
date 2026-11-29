#pragma once

#include "KyroTheme.h"

#include <juce_gui_basics/juce_gui_basics.h>

namespace kyro
{
//==============================================================================
/**
    Hardware drawing for the plug-in's three controls: the big SOUL wheel, the
    OUTPUT rail and the BYPASS switch. Nothing here animates: the faceplate is
    a still photograph of an instrument, and the only moving part is the knob
    the user is actually turning.
*/
class SoulLookAndFeel final : public juce::LookAndFeel_V4
{
public:
    SoulLookAndFeel() = default;

    void drawRotarySlider (juce::Graphics&, int x, int y, int width, int height,
                           float sliderPos, float rotaryStartAngle, float rotaryEndAngle,
                           juce::Slider&) override;

    void drawLinearSlider (juce::Graphics&, int x, int y, int width, int height,
                           float sliderPos, float minSliderPos, float maxSliderPos,
                           juce::Slider::SliderStyle, juce::Slider&) override;

    void drawButtonBackground (juce::Graphics&, juce::Button&, const juce::Colour&,
                               bool shouldDrawButtonAsHighlighted,
                               bool shouldDrawButtonAsDown) override;

    void drawButtonText (juce::Graphics&, juce::TextButton&,
                         bool shouldDrawButtonAsHighlighted,
                         bool shouldDrawButtonAsDown) override;
};

//==============================================================================
/**
    The SOUL wheel: a physical, fluted bakelite knob with a domed worn top, a
    tarnished brass centre medallion and a painted cream pointer. It is a rotary
    slider with no text box: the value lives on the faceplate, set in large type
    beneath the knob.
*/
class SoulKnob final : public juce::Slider
{
public:
    SoulKnob();
    ~SoulKnob() override;

private:
    SoulLookAndFeel lookAndFeel;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (SoulKnob)
};
} // namespace kyro
