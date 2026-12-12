#include "SoulScope.h"

#include <cmath>

namespace kyro
{
namespace
{
constexpr float twoPi = juce::MathConstants<float>::twoPi;
constexpr int gridDivisions = 8;

juce::String percentText (float percent)
{
    return juce::String (juce::roundToInt (percent)) + "%";
}
} // namespace

//==============================================================================
SoulScope::SoulScope()
{
    setOpaque (false);
    setInterceptsMouseClicks (false, false);
}

void SoulScope::setSoul (float percent)
{
    soulTarget = juce::jlimit (0.0f, 100.0f, percent);
}

void SoulScope::setBypassed (bool shouldBeBypassed)
{
    bypassed = shouldBeBypassed;
}

void SoulScope::setAudioLevel (float level)
{
    audioLevelTarget = juce::jlimit (0.0f, 1.0f, level);
}

void SoulScope::advance (double deltaSeconds)
{
    const auto delta = float (juce::jlimit (0.0, 0.25, deltaSeconds));

    // The amount follows the knob quickly, but never steps: the trace swells
    // as the wheel turns instead of jumping to the new setting.
    const auto smoothing = 1.0f - std::exp (-delta / 0.075f);
    soulShown += (soulTarget - soulShown) * smoothing;

    if (std::abs (soulTarget - soulShown) < 0.05f)
        soulShown = soulTarget;

    // Incoming audio level follows the meter; no audio means no motion.
    const auto levelSmoothing = 1.0f - std::exp (-delta / 0.05f);
    audioLevelShown += (audioLevelTarget - audioLevelShown) * levelSmoothing;
    if (std::abs (audioLevelTarget - audioLevelShown) < 0.001f)
        audioLevelShown = audioLevelTarget;

    // Tuning the wheel also speeds the trace up: a dry take sits still, a hot
    // one moves. Motion only happens while audio is present.
    const auto unit = soulShown / 100.0f;
    if (audioLevelShown > 0.001f)
        phase += delta * (0.6f + 1.4f * unit) * twoPi * audioLevelShown;

    if (phase > twoPi)
        phase -= twoPi;
}

bool SoulScope::isAnimating() const noexcept
{
    if (bypassed)
        return false;

    return audioLevelShown > 0.001f;
}

//==============================================================================
void SoulScope::paint (juce::Graphics& graphics)
{
    auto bounds = getLocalBounds().toFloat();

    if (bounds.getWidth() < 24.0f || bounds.getHeight() < 24.0f)
        return;

    const auto field = bounds.reduced (1.0f);

    // The display field: pure matte black with a white hairline frame.
    graphics.setColour (juce::Colour (0xff050505));
    graphics.fillRoundedRectangle (field, 3.0f);

    const auto inset = field.reduced (10.0f, 16.0f);

    // Graph grid: eight cells, drawn in a faint grey so the white trace always
    // reads as the brightest thing in the panel.
    graphics.setColour (theme::gridLine.withAlpha (0.85f));

    for (int i = 1; i < gridDivisions; ++i)
    {
        const auto x = inset.getX() + inset.getWidth() * float (i) / float (gridDivisions);
        const auto y = inset.getY() + inset.getHeight() * float (i) / float (gridDivisions);

        graphics.drawVerticalLine (juce::roundToInt (x), inset.getY(), inset.getBottom());
        graphics.drawHorizontalLine (juce::roundToInt (y), inset.getX(), inset.getRight());
    }

    // Centre axis, a little brighter.
    graphics.setColour (theme::hairline);
    graphics.drawHorizontalLine (juce::roundToInt (inset.getCentreY()),
                                 inset.getX(), inset.getRight());
    graphics.drawVerticalLine (juce::roundToInt (inset.getCentreX()),
                               inset.getY(), inset.getBottom());

    //==========================================================================
    // The trace. A flat line at 0 % and a taller, sharper, more detailed wave
    // as SOUL rises. The shape is a sum of harmonics whose weight scales with
    // the macro, so the display mirrors what the chain does to the take.
    //
    // Bypass takes the effect out of the path, so the display shows the dry
    // take: a flat line, in grey.
    const auto unit = bypassed ? 0.0f : soulShown / 100.0f;
    const auto audio = bypassed ? 0.0f : audioLevelShown;
    const auto amp = std::pow (unit, 0.82f) * audio;
    const auto cycles = 1.25f + 2.6f * unit;
    const auto halfHeight = inset.getHeight() * 0.5f;

    tracePath.clear();

    const auto columns = juce::jmax (2, juce::roundToInt (inset.getWidth()));

    for (int i = 0; i < columns; ++i)
    {
        const auto t = float (i) / float (columns - 1);
        const auto angle = twoPi * cycles * t;

        const auto base = std::sin (angle + phase);
        const auto second = std::sin (angle * 2.0f - phase * 1.3f);
        const auto third = std::sin (angle * 3.0f + phase * 0.7f);

        // As the macro rises the wave gains body and leans soft-clipped, the
        // same asymmetric shape the saturator applies.
        const auto motion = base + amp * (0.42f * second + 0.20f * third)
                                 + amp * amp * 0.16f * (second * second - 0.5f);

        const auto shaped = motion / (1.0f + 0.30f * amp * std::abs (motion));
        const auto y = inset.getCentreY() - shaped * amp * halfHeight * 0.92f;

        if (i == 0)
            tracePath.startNewSubPath (inset.getX(), y);
        else
            tracePath.lineTo (inset.getX() + inset.getWidth() * t, y);
    }

    // A soft white halo behind the stroke keeps it alive on small screens
    // without any glow that would soften the line itself.
    graphics.setColour (theme::white.withAlpha (bypassed ? 0.03f : 0.10f));
    graphics.strokePath (tracePath, juce::PathStrokeType (5.0f, juce::PathStrokeType::curved,
                                                         juce::PathStrokeType::rounded));

    graphics.setColour (bypassed ? theme::dim : theme::white);
    graphics.strokePath (tracePath, juce::PathStrokeType (1.7f, juce::PathStrokeType::curved,
                                                         juce::PathStrokeType::rounded));

    //==========================================================================
    // Chrome: header row, centre dot and the amount at the foot.
    graphics.setColour (theme::hairline);
    graphics.drawRoundedRectangle (field, 3.0f, 1.0f);

    const auto header = bounds.removeFromTop (14.0f).reduced (8.0f, 2.0f);
    const auto footer = bounds.removeFromBottom (14.0f).reduced (8.0f, 2.0f);

    theme::drawTrackedText (graphics, bypassed ? "BYPASSED" : "RESPONSE",
                            header, 1.6f, juce::Justification::centredLeft,
                            theme::mono (7.0f, true),
                            bypassed ? theme::dim : theme::grey);

    theme::drawTrackedText (graphics, bypassed ? "DRY" : percentText (soulShown),
                            header, 1.2f, juce::Justification::centredRight,
                            theme::mono (7.0f, true),
                            bypassed ? theme::dim : theme::silver);

    theme::drawTrackedText (graphics, "0", footer, 0.0f, juce::Justification::centredLeft,
                            theme::mono (6.5f), theme::dim);
    theme::drawTrackedText (graphics, "EFFECT INTENSITY", footer, 1.2f,
                            juce::Justification::centred, theme::mono (6.5f), theme::dim);
    theme::drawTrackedText (graphics, "100", footer, 0.0f, juce::Justification::centredRight,
                            theme::mono (6.5f), theme::dim);
}
} // namespace kyro
