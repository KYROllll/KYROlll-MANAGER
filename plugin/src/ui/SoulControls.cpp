#include "SoulControls.h"

#include <algorithm>
#include <cmath>

namespace kyro
{
namespace
{
constexpr int tickCount = 48;

float angleFor (float proportion, float startAngle, float endAngle)
{
    return startAngle + proportion * (endAngle - startAngle);
}

void paintArc (juce::Graphics& graphics, juce::Point<float> centre, float radius,
               float from, float to, float thickness, juce::Colour colour)
{
    if (std::abs (to - from) < 0.001f)
        return;

    juce::Path arc;
    arc.addCentredArc (centre.x, centre.y, radius, radius, 0.0f,
                       juce::jmin (from, to), juce::jmax (from, to), true);

    graphics.setColour (colour);

    juce::PathStrokeType stroke (thickness, juce::PathStrokeType::curved,
                                 juce::PathStrokeType::rounded);
    graphics.strokePath (arc, stroke);
}
} // namespace

//==============================================================================
void SoulLookAndFeel::drawRotarySlider (juce::Graphics& graphics,
                                        int x, int y, int width, int height,
                                        float sliderPos,
                                        float rotaryStartAngle, float rotaryEndAngle,
                                        juce::Slider&)
{
    const auto bounds = juce::Rectangle<float> (float (x), float (y),
                                                float (width), float (height));
    const auto centre = bounds.getCentre();
    const auto radius = juce::jmin (bounds.getWidth(), bounds.getHeight()) * 0.5f;

    if (radius <= 12.0f)
        return;

    const auto valueAngle = angleFor (sliderPos, rotaryStartAngle, rotaryEndAngle);
    const auto ringRadius = radius * 0.905f;
    const auto knobRadius = radius * 0.635f;

    // The travel is marked once in flat grey, then drawn over in white up to
    // the current value: a clean instrument scale, no glow.
    paintArc (graphics, centre, ringRadius, rotaryStartAngle, rotaryEndAngle,
              1.2f, theme::hairline);
    paintArc (graphics, centre, ringRadius, rotaryStartAngle, valueAngle,
              2.4f, theme::white);

    // Scale ticks hang inward from the travel mark. Each is drawn in full and
    // in a shortened form, so the scale stays legible without a second ring.
    for (int i = 0; i <= tickCount; ++i)
    {
        const auto proportion = float (i) / float (tickCount);
        const auto angle = angleFor (proportion, rotaryStartAngle, rotaryEndAngle);
        const auto major = (i % 8 == 0);
        const auto passed = proportion <= sliderPos + 0.0001f;
        const auto inner = radius * (major ? 0.800f : 0.828f);
        const auto outer = radius * 0.862f;
        const auto sin = std::sin (angle);
        const auto cos = std::cos (angle);

        graphics.setColour (passed ? theme::white.withAlpha (major ? 0.85f : 0.42f)
                                   : theme::grey.withAlpha (major ? 0.55f : 0.28f));
        graphics.drawLine (centre.x + sin * inner, centre.y - cos * inner,
                           centre.x + sin * outer, centre.y - cos * outer,
                           major ? 1.4f : 1.0f);
    }

    // Contact shadow, so the wheel sits on the plate.
    graphics.setColour (theme::shadow.withAlpha (0.55f));
    graphics.fillEllipse (centre.x - knobRadius * 1.09f,
                          centre.y - knobRadius * 1.03f + 4.0f,
                          knobRadius * 2.18f, knobRadius * 2.10f);

    // Outer collar: a thin bright rim around a black body.
    juce::ColourGradient collar (theme::silver, centre.x - knobRadius * 0.7f,
                                 centre.y - knobRadius * 0.9f,
                                 juce::Colour (0xff202020), centre.x + knobRadius * 0.7f,
                                 centre.y + knobRadius * 0.9f, false);
    graphics.setGradientFill (collar);
    graphics.fillEllipse (centre.x - knobRadius * 1.055f, centre.y - knobRadius * 1.055f,
                          knobRadius * 2.11f, knobRadius * 2.11f);

    // The wheel itself: matte black, with a soft top-left fall of light.
    {
        juce::ColourGradient body (juce::Colour (0xff232323),
                                   centre.x - knobRadius * 0.45f,
                                   centre.y - knobRadius * 0.60f,
                                   juce::Colour (0xff060606),
                                   centre.x + knobRadius * 0.40f,
                                   centre.y + knobRadius * 0.75f, false);
        graphics.setGradientFill (body);
        graphics.fillEllipse (centre.x - knobRadius, centre.y - knobRadius,
                              knobRadius * 2.0f, knobRadius * 2.0f);

        graphics.setColour (theme::white.withAlpha (0.10f));
        graphics.drawEllipse (centre.x - knobRadius, centre.y - knobRadius,
                              knobRadius * 2.0f, knobRadius * 2.0f, 1.0f);
    }

    // Knurled grip: even, machined flutes around the skirt.
    constexpr int fluteCount = 84;
    for (int i = 0; i < fluteCount; ++i)
    {
        const auto angle = juce::MathConstants<float>::twoPi * float (i) / float (fluteCount);
        const auto lit = std::cos (angle + 0.82f);
        const auto sin = std::sin (angle);
        const auto cos = std::cos (angle);

        graphics.setColour (lit > 0.0f ? theme::white.withAlpha (0.05f + 0.16f * lit)
                                       : theme::shadow.withAlpha (0.45f));
        graphics.drawLine (centre.x + sin * knobRadius * 0.855f,
                           centre.y - cos * knobRadius * 0.855f,
                           centre.x + sin * knobRadius * 0.995f,
                           centre.y - cos * knobRadius * 0.995f,
                           i % 2 == 0 ? 1.6f : 1.1f);
    }

    // Inner face plate: one crisp circle, then a fine cross-hair marking the
    // centre of the wheel.
    graphics.setColour (theme::white.withAlpha (0.08f));
    graphics.drawEllipse (centre.x - knobRadius * 0.86f, centre.y - knobRadius * 0.86f,
                          knobRadius * 1.72f, knobRadius * 1.72f, 1.0f);

    // Pointer: a white bar with a square tip, and a shadow under it.
    {
        const auto sin = std::sin (valueAngle);
        const auto cos = std::cos (valueAngle);
        const juce::Point<float> from { centre.x + sin * knobRadius * 0.30f,
                                        centre.y - cos * knobRadius * 0.30f };
        const juce::Point<float> to { centre.x + sin * knobRadius * 0.845f,
                                      centre.y - cos * knobRadius * 0.845f };

        graphics.setColour (theme::shadow.withAlpha (0.55f));
        graphics.drawLine (from.x + 0.8f, from.y + 1.2f, to.x + 0.8f, to.y + 1.2f, 3.4f);
        graphics.setColour (theme::white);
        graphics.drawLine (from.x, from.y, to.x, to.y, 2.6f);

        const juce::Rectangle<float> tip (to.x - 3.2f, to.y - 3.2f, 6.4f, 6.4f);
        graphics.setColour (theme::white);
        graphics.fillRect (tip);
        graphics.setColour (theme::shadow.withAlpha (0.65f));
        graphics.drawRect (tip, 1.0f);
    }

    // Centre hub: a small black disc with a white hairline ring.
    graphics.setColour (juce::Colour (0xff0a0a0a));
    graphics.fillEllipse (centre.x - knobRadius * 0.155f, centre.y - knobRadius * 0.155f,
                          knobRadius * 0.31f, knobRadius * 0.31f);
    graphics.setColour (theme::white.withAlpha (0.55f));
    graphics.drawEllipse (centre.x - knobRadius * 0.155f, centre.y - knobRadius * 0.155f,
                          knobRadius * 0.31f, knobRadius * 0.31f, 1.0f);
}

//==============================================================================
void SoulLookAndFeel::drawLinearSlider (juce::Graphics& graphics,
                                        int x, int y, int width, int height,
                                        float sliderPos,
                                        float minSliderPos, float maxSliderPos,
                                        juce::Slider::SliderStyle,
                                        juce::Slider& slider)
{
    juce::ignoreUnused (minSliderPos, maxSliderPos);

    const auto bounds = juce::Rectangle<float> (float (x), float (y),
                                                float (width), float (height));
    const auto trackY = bounds.getCentreY();
    const auto trackLeft = bounds.getX() + 6.0f;
    const auto trackRight = bounds.getRight() - 6.0f;

    // A recessed slot: grey hairline with a black core.
    graphics.setColour (theme::hairline);
    graphics.fillRect (trackLeft, trackY - 1.5f, trackRight - trackLeft, 3.0f);
    graphics.setColour (juce::Colour (0xff050505));
    graphics.fillRect (trackLeft + 1.0f, trackY - 0.5f, trackRight - trackLeft - 2.0f, 1.0f);

    // 0 dB detent.
    const auto zeroProportion = float (slider.valueToProportionOfLength (0.0));
    const auto zeroX = trackLeft + zeroProportion * (trackRight - trackLeft);

    graphics.setColour (theme::grey.withAlpha (0.7f));
    graphics.drawVerticalLine (juce::roundToInt (zeroX), trackY - 7.0f, trackY - 3.0f);

    // The travelled span, plus a bright cap at the thumb.
    graphics.setColour (theme::white);
    graphics.fillRect (std::min (zeroX, sliderPos), trackY - 1.5f,
                       std::abs (sliderPos - zeroX), 3.0f);

    const juce::Rectangle<float> thumb (sliderPos - 2.5f, trackY - 9.0f, 5.0f, 18.0f);
    graphics.setColour (theme::shadow.withAlpha (0.6f));
    graphics.fillRect (thumb.translated (0.0f, 1.0f));
    graphics.setColour (theme::white);
    graphics.fillRect (thumb);
}

//==============================================================================
void SoulLookAndFeel::drawButtonBackground (juce::Graphics& graphics,
                                            juce::Button& button,
                                            const juce::Colour&,
                                            bool highlighted, bool down)
{
    const auto bounds = button.getLocalBounds().toFloat().reduced (1.0f);
    const auto active = button.getToggleState();
    const auto corner = 4.0f;

    // Black well when idle, solid white when engaged: the switch is a state
    // light, not a lamp with a glow around it.
    graphics.setColour (active ? theme::white : juce::Colour (0xff0e0e0e));
    graphics.fillRoundedRectangle (bounds, corner);

    graphics.setColour (active ? theme::white
                               : (highlighted ? theme::white.withAlpha (0.55f)
                                              : theme::hairline));
    graphics.drawRoundedRectangle (bounds, corner, 1.0f);

    if (down && ! active)
    {
        graphics.setColour (theme::white.withAlpha (0.07f));
        graphics.fillRoundedRectangle (bounds, corner);
    }

    // When engaged the whole plate is the light, so the lamp is only drawn in
    // the idle state.
    if (! active)
        theme::paintLamp (graphics,
                          { bounds.getX() + 15.0f, bounds.getCentreY() },
                          3.0f, false);
}

void SoulLookAndFeel::drawButtonText (juce::Graphics& graphics, juce::TextButton& button,
                                      bool highlighted, bool)
{
    const auto bounds = button.getLocalBounds().toFloat();
    const auto textArea = bounds.withTrimmedLeft (18.0f);
    const auto active = button.getToggleState();

    theme::drawTrackedText (graphics,
                            button.getButtonText(),
                            textArea,
                            1.8f,
                            juce::Justification::centred,
                            theme::mono (10.5f, true),
                            active ? theme::background
                                   : (highlighted ? theme::white : theme::silver));
}

//==============================================================================
SoulKnob::SoulKnob()
{
    setSliderStyle (juce::Slider::RotaryHorizontalVerticalDrag);
    setTextBoxStyle (juce::Slider::NoTextBox, false, 0, 0);
    setRotaryParameters (juce::MathConstants<float>::pi * 1.20f,
                         juce::MathConstants<float>::pi * 2.80f,
                         true);
    setWantsKeyboardFocus (true);
    setMouseDragSensitivity (220);
    setDoubleClickReturnValue (true, 0.0);
    setLookAndFeel (&lookAndFeel);
    setTitle ("SOUL");
    setDescription ("0% is the untouched take; 100% is the fully saturated, filtered, drifting soul version.");
}

SoulKnob::~SoulKnob()
{
    setLookAndFeel (nullptr);
}
} // namespace kyro
