#include "SoulControls.h"

#include <algorithm>
#include <cmath>

namespace kyro
{
namespace
{
constexpr float tickCount = 40.0f;

float angleFor (float proportion, float startAngle, float endAngle)
{
    return startAngle + proportion * (endAngle - startAngle);
}

/** A deterministic scatter of oxide and bare-metal flecks on a metal part. */
void paintMetalWear (juce::Graphics& graphics, juce::Rectangle<float> area,
                     juce::Point<float> centre, float radius, int seed)
{
    for (int i = 0; i < 26; ++i)
    {
        const auto angle = theme::hash01 (std::uint32_t (seed + i * 7)) * 6.2831853f;
        const auto distance = std::sqrt (theme::hash01 (std::uint32_t (seed + i * 13 + 3))) * radius;
        const auto x = centre.x + std::cos (angle) * distance;
        const auto y = centre.y + std::sin (angle) * distance * 0.9f;

        if (! area.contains (x, y))
            continue;

        const auto bright = i % 3 == 0;
        graphics.setColour ((bright ? theme::oxide : theme::nearBlack)
                                .withAlpha (bright ? 0.16f : 0.20f));
        const auto size = 0.7f + theme::hash01 (std::uint32_t (seed + i * 31 + 11)) * 2.0f;
        graphics.fillEllipse (x, y, size, size * 0.7f);
    }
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

    const auto knobRadius = radius * 0.615f;
    const auto valueAngle = angleFor (sliderPos, rotaryStartAngle, rotaryEndAngle);

    // The scale is worn silkscreen printed on the rust, not an illuminated UI
    // ring: no lit travel arc, no fill, just ink that is half rubbed away.
    for (int i = 0; i <= int (tickCount); ++i)
    {
        const auto proportion = float (i) / tickCount;
        const auto angle = angleFor (proportion, rotaryStartAngle, rotaryEndAngle);
        const auto major = (i % 4 == 0);
        const auto inner = radius * (major ? 0.790f : 0.804f);
        const auto outer = radius * (major ? 0.888f : 0.862f);
        const auto sin = std::sin (angle);
        const auto cos = std::cos (angle);

        // Uneven print, as if the panel had been wiped by years of handling.
        const auto wear = 0.58f + 0.42f * theme::hash01 (std::uint32_t (i) * 2654435761u);
        const auto ink = (major ? theme::creamSoft : theme::creamDim)
                             .withAlpha ((major ? 0.80f : 0.40f) * wear);

        graphics.setColour (ink);
        graphics.drawLine (centre.x + sin * inner, centre.y - cos * inner,
                           centre.x + sin * outer, centre.y - cos * outer,
                           major ? 1.6f : 1.0f);
    }

    // Contact shadow, sunk into the panel.
    graphics.setColour (theme::nearBlack.withAlpha (0.66f));
    graphics.fillEllipse (centre.x - knobRadius * 1.14f + 2.0f,
                          centre.y - knobRadius * 1.10f + 4.0f,
                          knobRadius * 2.28f, knobRadius * 2.20f);

    // Tarnished brass mounting flange, visible only as a sliver under the
    // skirt — the part a real knob's shaft nut would clamp down. It is dull,
    // patinated and eaten by oxide rather than polished.
    {
        juce::ColourGradient flange (theme::brass.withAlpha (0.50f),
                                     centre.x - knobRadius * 0.55f, centre.y - knobRadius,
                                     theme::walnut, centre.x + knobRadius * 0.6f,
                                     centre.y + knobRadius, false);
        flange.addColour (0.48, theme::brassDark);
        flange.addColour (0.74, theme::brass.withAlpha (0.62f));
        graphics.setGradientFill (flange);
        graphics.fillEllipse (centre.x - knobRadius * 1.115f, centre.y - knobRadius * 1.115f,
                              knobRadius * 2.23f, knobRadius * 2.23f);

        // Corrosion blooms and grime settle unevenly around the flange.
        for (int i = 0; i < 15; ++i)
        {
            const auto angle = theme::hash01 (std::uint32_t (i * 47 + 5)) * juce::MathConstants<float>::twoPi;
            const auto flangeRadius = knobRadius * (1.055f + 0.045f * theme::hash01 (std::uint32_t (i * 29 + 3)));
            const auto size = knobRadius * (0.020f + 0.055f * theme::hash01 (std::uint32_t (i * 83 + 13)));
            const auto spotX = centre.x + std::cos (angle) * flangeRadius;
            const auto spotY = centre.y + std::sin (angle) * flangeRadius;
            const auto patinaSpot = (i % 3) == 0;

            graphics.setColour ((patinaSpot ? theme::patina : theme::oxide)
                                    .withAlpha (patinaSpot ? 0.30f : 0.22f));
            graphics.fillEllipse (spotX - size, spotY - size * 0.7f, size * 2.0f, size * 1.4f);
        }

        juce::ColourGradient patinaZone (theme::patina.withAlpha (0.28f),
                                         centre.x + knobRadius * 0.25f, centre.y + knobRadius * 0.22f,
                                         theme::patina.withAlpha (0.0f),
                                         centre.x + knobRadius * 1.05f, centre.y + knobRadius * 1.05f, true);
        graphics.setGradientFill (patinaZone);
        graphics.fillEllipse (centre.x - knobRadius * 1.11f, centre.y - knobRadius * 1.11f,
                              knobRadius * 2.22f, knobRadius * 2.22f);

        graphics.setColour (theme::nearBlack.withAlpha (0.42f));
        graphics.drawEllipse (centre.x - knobRadius * 1.112f, centre.y - knobRadius * 1.112f,
                              knobRadius * 2.224f, knobRadius * 2.224f, 1.2f);
        graphics.setColour (theme::cream.withAlpha (0.07f));
        graphics.drawEllipse (centre.x - knobRadius * 1.09f, centre.y - knobRadius * 1.09f,
                              knobRadius * 2.18f, knobRadius * 2.18f, 0.7f);
    }

    // The skirt: heavy, aged bakelite with a physical fluted grip.
    {
        juce::ColourGradient body (juce::Colour (0xff513e2b),
                                   centre.x - knobRadius * 0.5f, centre.y - knobRadius * 0.82f,
                                   juce::Colour (0xff0d0906), centre.x + knobRadius * 0.42f,
                                   centre.y + knobRadius * 0.94f, false);
        body.addColour (0.52, juce::Colour (0xff241a10));
        graphics.setGradientFill (body);
        graphics.fillEllipse (centre.x - knobRadius * 1.045f, centre.y - knobRadius * 1.045f,
                              knobRadius * 2.09f, knobRadius * 2.09f);
    }

    // Flutes: alternating lit ridges and deep grooves, denser than a UI tick
    // ring and cut right into the skirt edge.
    constexpr int fluteCount = 72;
    constexpr float lightAngle = -0.82f;

    for (int i = 0; i < fluteCount; ++i)
    {
        const auto angle = juce::MathConstants<float>::twoPi * float (i) / float (fluteCount);
        const auto lit = std::cos (angle - lightAngle);
        const auto sin = std::sin (angle);
        const auto cos = std::cos (angle);
        const auto inner = knobRadius * 0.912f;
        const auto outer = knobRadius * (i % 2 == 0 ? 1.038f : 1.020f);

        graphics.setColour (lit > 0.0f ? theme::cream.withAlpha (0.10f + 0.13f * lit)
                                      : theme::nearBlack.withAlpha (0.46f));
        graphics.drawLine (centre.x + sin * inner, centre.y - cos * inner,
                           centre.x + sin * outer, centre.y - cos * outer,
                           i % 2 == 0 ? 2.0f : 1.3f);
    }

    paintMetalWear (graphics,
                    { centre.x - knobRadius, centre.y - knobRadius,
                      knobRadius * 2.0f, knobRadius * 2.0f },
                    centre, knobRadius * 0.90f, 4177);

    // Skirt rim: a worn bright edge at the top left, grime at the bottom right.
    juce::Path litRim;
    litRim.addCentredArc (centre.x, centre.y, knobRadius * 1.035f, knobRadius * 1.035f,
                          0.0f, -2.55f, 0.35f, true);
    graphics.setColour (theme::cream.withAlpha (0.30f));
    graphics.strokePath (litRim, juce::PathStrokeType (1.5f, juce::PathStrokeType::curved,
                                                       juce::PathStrokeType::rounded));

    juce::Path grimyRim;
    grimyRim.addCentredArc (centre.x, centre.y, knobRadius * 1.035f, knobRadius * 1.035f,
                            0.0f, 0.55f, 2.35f, true);
    graphics.setColour (theme::nearBlack.withAlpha (0.42f));
    graphics.strokePath (grimyRim, juce::PathStrokeType (1.7f, juce::PathStrokeType::curved,
                                                         juce::PathStrokeType::rounded));

    // Domed top face, lit from the top left like the rest of the hardware. It
    // is matte, uneven bakelite: muted highlight, lathe rings, dust in the low
    // side and wear that has been polished through in patches.
    {
        const auto domeCentre = centre.translated (0.0f, -knobRadius * 0.035f);
        juce::ColourGradient dome (juce::Colour (0xff5f4932),
                                   domeCentre.x - knobRadius * 0.42f,
                                   domeCentre.y - knobRadius * 0.50f,
                                   juce::Colour (0xff0a0604),
                                   domeCentre.x + knobRadius * 0.34f,
                                   domeCentre.y + knobRadius * 0.72f, false);
        dome.addColour (0.46, juce::Colour (0xff2b1d11));
        graphics.setGradientFill (dome);
        graphics.fillEllipse (domeCentre.x - knobRadius * 0.855f,
                              domeCentre.y - knobRadius * 0.855f,
                              knobRadius * 1.71f, knobRadius * 1.71f);

        // Faint concentric turning marks from the lathe.
        for (int i = 0; i < 6; ++i)
        {
            const auto ring = knobRadius * (0.80f - float (i) * 0.105f);
            graphics.setColour (i % 2 == 0 ? theme::nearBlack.withAlpha (0.16f)
                                           : theme::cream.withAlpha (0.035f));
            graphics.drawEllipse (domeCentre.x - ring, domeCentre.y - ring,
                                  ring * 2.0f, ring * 2.0f, 0.7f);
        }

        // The shallow turning groove left by the lathe, dulled by grime.
        graphics.setColour (theme::nearBlack.withAlpha (0.44f));
        graphics.drawEllipse (domeCentre.x - knobRadius * 0.795f,
                              domeCentre.y - knobRadius * 0.795f,
                              knobRadius * 1.59f, knobRadius * 1.59f, 1.3f);
        graphics.setColour (theme::cream.withAlpha (0.075f));
        graphics.drawEllipse (domeCentre.x - knobRadius * 0.758f,
                              domeCentre.y - knobRadius * 0.758f,
                              knobRadius * 1.516f, knobRadius * 1.516f, 0.7f);

        // Dull, mottled handling wear across the face.
        for (int i = 0; i < 44; ++i)
        {
            const auto angle = theme::hash01 (std::uint32_t (i * 61 + 19)) * juce::MathConstants<float>::twoPi;
            const auto distance = std::sqrt (theme::hash01 (std::uint32_t (i * 37 + 7))) * knobRadius * 0.82f;
            const auto wearX = domeCentre.x + std::cos (angle) * distance;
            const auto wearY = domeCentre.y + std::sin (angle) * distance;
            const auto size = knobRadius * (0.010f + 0.055f * theme::hash01 (std::uint32_t (i * 97 + 23)));
            const auto bright = (i % 4) == 0;

            graphics.setColour ((bright ? theme::cream : theme::rustDeep)
                                    .withAlpha (bright ? 0.065f : 0.075f));
            graphics.fillEllipse (wearX - size, wearY - size * 0.6f, size * 2.0f, size * 1.2f);
        }
    }

    // Pits and oxide flecks across the whole face, including the dome edge.
    paintMetalWear (graphics,
                    { centre.x - knobRadius * 0.86f, centre.y - knobRadius * 0.86f,
                      knobRadius * 1.72f, knobRadius * 1.72f },
                    centre, knobRadius * 0.80f, 8231);

    // Years of handling: fine scratches, dull patches and grime in the low side.
    for (int i = 0; i < 9; ++i)
    {
        const auto angle = theme::hash01 (std::uint32_t (i * 91 + 17)) * juce::MathConstants<float>::twoPi;
        const auto reach = knobRadius * (0.30f + 0.52f * theme::hash01 (std::uint32_t (i * 71 + 5)));
        const auto scratchX = centre.x + std::cos (angle) * reach * 0.55f;
        const auto scratchY = centre.y + std::sin (angle) * reach * 0.45f;
        const auto length = knobRadius * (0.10f + 0.18f * theme::hash01 (std::uint32_t (i * 33 + 9)));
        const auto tilt = angle + 1.2f;

        graphics.setColour ((i % 2 == 0 ? theme::cream : theme::rustDeep)
                                .withAlpha (i % 2 == 0 ? 0.09f : 0.16f));
        graphics.drawLine (scratchX, scratchY,
                           scratchX + std::cos (tilt) * length,
                           scratchY + std::sin (tilt) * length, 0.7f);
    }

    {
        juce::ColourGradient grime (theme::nearBlack.withAlpha (0.0f),
                                    centre.x, centre.y,
                                    theme::nearBlack.withAlpha (0.34f),
                                    centre.x + knobRadius * 0.75f,
                                    centre.y + knobRadius * 0.95f, true);
        graphics.setGradientFill (grime);
        graphics.fillEllipse (centre.x - knobRadius * 1.02f, centre.y - knobRadius * 1.02f,
                              knobRadius * 2.04f, knobRadius * 2.04f);
    }

    // Tarnished brass centre medallion, pressed into the bakelite: a dull
    // slotted cap, not a clean polished disc.
    {
        const auto capRadius = knobRadius * 0.235f;
        juce::ColourGradient cap (theme::brass,
                                  centre.x - capRadius * 0.45f, centre.y - capRadius * 0.55f,
                                  theme::brassDark,
                                  centre.x + capRadius * 0.5f, centre.y + capRadius * 0.6f, false);
        cap.addColour (0.55, theme::walnut);
        graphics.setGradientFill (cap);
        graphics.fillEllipse (centre.x - capRadius, centre.y - capRadius,
                              capRadius * 2.0f, capRadius * 2.0f);

        graphics.setColour (theme::patina.withAlpha (0.34f));
        graphics.fillEllipse (centre.x + capRadius * 0.10f, centre.y - capRadius * 0.58f,
                              capRadius * 0.85f, capRadius * 0.42f);

        graphics.setColour (theme::nearBlack.withAlpha (0.60f));
        graphics.drawEllipse (centre.x - capRadius, centre.y - capRadius,
                              capRadius * 2.0f, capRadius * 2.0f, 1.2f);
        graphics.setColour (theme::cream.withAlpha (0.12f));
        graphics.drawEllipse (centre.x - capRadius * 0.82f, centre.y - capRadius * 0.82f,
                              capRadius * 1.64f, capRadius * 1.64f, 0.6f);

        // A stamped slot, badly chewed at one end by a worn driver.
        const auto slotAngle = -0.48f;
        const auto sx = std::cos (slotAngle) * capRadius * 0.62f;
        const auto sy = std::sin (slotAngle) * capRadius * 0.62f;
        graphics.setColour (theme::nearBlack.withAlpha (0.80f));
        graphics.drawLine (centre.x - sx, centre.y - sy, centre.x + sx, centre.y + sy, 1.8f);
        graphics.setColour (theme::steel.withAlpha (0.20f));
        graphics.drawLine (centre.x - sx * 0.85f, centre.y - sy * 0.85f + 0.9f,
                           centre.x + sx * 0.85f, centre.y + sy * 0.85f + 0.9f, 0.7f);
        graphics.setColour (theme::rustDeep.withAlpha (0.45f));
        graphics.fillEllipse (centre.x - sx - 1.0f, centre.y - sy - 1.0f, 2.4f, 1.8f);
    }

    // Painted pointer: thick cream print with a shadow, chipped halfway out.
    {
        const auto sin = std::sin (valueAngle);
        const auto cos = std::cos (valueAngle);
        const juce::Point<float> from { centre.x + sin * knobRadius * 0.17f,
                                        centre.y - cos * knobRadius * 0.17f };
        const juce::Point<float> to { centre.x + sin * knobRadius * 0.955f,
                                      centre.y - cos * knobRadius * 0.955f };

        graphics.setColour (theme::nearBlack.withAlpha (0.88f));
        graphics.drawLine (from.x + 1.1f, from.y + 1.6f, to.x + 1.1f, to.y + 1.6f, 4.8f);
        graphics.setColour (theme::cream.withAlpha (0.94f));
        graphics.drawLine (from.x, from.y, to.x, to.y, 4.2f);

        // Wear cuts two notches out of the print, and the tip is chipped.
        for (const auto position : { 0.52f, 0.78f })
        {
            const auto px = from.x + (to.x - from.x) * position;
            const auto py = from.y + (to.y - from.y) * position;
            graphics.setColour (theme::rustDeep.withAlpha (0.55f));
            graphics.fillEllipse (px - 1.6f, py - 1.3f, 3.2f, 2.6f);
        }

        graphics.setColour (theme::rustDeep.withAlpha (0.35f));
        graphics.drawLine (to.x - sin * 5.0f, to.y + cos * 5.0f, to.x, to.y, 1.1f);
    }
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
    const auto thumbRadius = 7.0f;
    const auto trackLeft = bounds.getX() + thumbRadius;
    const auto trackRight = bounds.getRight() - thumbRadius;

    // A groove cut into the plate: shaded at its upper wall, lit at the lower
    // lip and gathering oxide along its floor, so it reads as machined metal
    // rather than a painted bar.
    graphics.setColour (theme::engraved.withAlpha (0.58f));
    graphics.fillRoundedRectangle (trackLeft, trackY - 2.4f,
                                   trackRight - trackLeft, 4.8f, 2.4f);

    graphics.setColour (theme::nearBlack.withAlpha (0.40f));
    graphics.fillRoundedRectangle (trackLeft, trackY - 2.4f,
                                   trackRight - trackLeft, 1.1f, 0.55f);

    graphics.setColour (theme::steel.withAlpha (0.13f));
    graphics.fillRoundedRectangle (trackLeft, trackY + 1.9f,
                                   trackRight - trackLeft, 0.9f, 0.45f);

    for (int i = 0; i < 30; ++i)
    {
        const auto n = theme::hash01 (std::uint32_t (i * 83 + 29));
        const auto m = theme::hash01 (std::uint32_t (i * 47 + 11));
        const auto smearX = trackLeft + (trackRight - trackLeft) * n;

        graphics.setColour ((i % 5 == 0 ? theme::patina : theme::oxide)
                                .withAlpha (i % 5 == 0 ? 0.09f : 0.07f));
        graphics.fillEllipse (smearX, trackY - 0.8f + m * 2.2f,
                              2.0f + 7.0f * m, 0.9f + m * 0.8f);
    }

    // 0 dB detent: the rail is a trim, so its rest point is marked.
    const auto zeroProportion = float (slider.valueToProportionOfLength (0.0));
    const auto zeroX = trackLeft + zeroProportion * (trackRight - trackLeft);

    graphics.setColour (theme::brass.withAlpha (0.40f));
    graphics.drawVerticalLine (juce::roundToInt (zeroX), trackY - 7.0f, trackY - 2.5f);

    graphics.setColour (theme::brassBright.withAlpha (0.22f));
    graphics.fillRoundedRectangle (std::min (zeroX, sliderPos), trackY - 1.4f,
                                   std::abs (sliderPos - zeroX), 2.8f, 1.4f);

    // Tarnished brass thumb with a grimy index.
    juce::ColourGradient thumb (theme::brassBright, sliderPos - 2.0f, trackY - thumbRadius,
                                theme::brassDark, sliderPos + 3.0f, trackY + thumbRadius, false);
    graphics.setGradientFill (thumb);
    graphics.fillRoundedRectangle (sliderPos - thumbRadius * 0.62f,
                                   trackY - thumbRadius * 1.35f,
                                   thumbRadius * 1.24f, thumbRadius * 2.7f, 2.6f);

    graphics.setColour (theme::nearBlack.withAlpha (0.35f));
    graphics.drawRoundedRectangle (sliderPos - thumbRadius * 0.62f,
                                   trackY - thumbRadius * 1.35f,
                                   thumbRadius * 1.24f, thumbRadius * 2.7f, 2.6f, 0.8f);

    graphics.setColour (theme::cream.withAlpha (0.78f));
    graphics.drawVerticalLine (juce::roundToInt (sliderPos),
                               trackY - thumbRadius * 0.85f,
                               trackY + thumbRadius * 0.85f);
}

//==============================================================================
void SoulLookAndFeel::drawButtonBackground (juce::Graphics& graphics,
                                            juce::Button& button,
                                            const juce::Colour&,
                                            bool highlighted, bool down)
{
    const auto bounds = button.getLocalBounds().toFloat().reduced (1.0f);
    const auto active = button.getToggleState();

    // A pressed steel plate, corroded at the rim.
    juce::ColourGradient recess (juce::Colour (0xff1a120c).withAlpha (0.95f),
                                 bounds.getCentreX(), bounds.getY(),
                                 juce::Colour (0xff3a2a1b), bounds.getCentreX(), bounds.getBottom(), false);
    graphics.setGradientFill (recess);
    graphics.fillRoundedRectangle (bounds, 5.0f);

    paintMetalWear (graphics, bounds, bounds.getCentre(),
                    std::min (bounds.getWidth(), bounds.getHeight()) * 0.55f, 9091);

    graphics.setColour (active ? theme::brassBright.withAlpha (0.45f)
                               : theme::rustHot.withAlpha (highlighted ? 0.28f : 0.16f));
    graphics.drawRoundedRectangle (bounds, 5.0f, 1.0f);

    graphics.setColour (theme::cream.withAlpha (0.035f));
    graphics.drawRoundedRectangle (bounds.reduced (2.0f), 4.0f, 0.7f);

    if (down)
    {
        graphics.setColour (theme::nearBlack.withAlpha (0.30f));
        graphics.fillRoundedRectangle (bounds, 5.0f);
    }

    theme::paintLamp (graphics,
                      { bounds.getX() + 15.0f, bounds.getCentreY() },
                      3.2f, active);
}

void SoulLookAndFeel::drawButtonText (juce::Graphics& graphics, juce::TextButton& button,
                                      bool highlighted, bool)
{
    const auto bounds = button.getLocalBounds().toFloat();
    const auto textArea = bounds.withTrimmedLeft (18.0f);

    theme::drawTrackedText (graphics,
                            button.getButtonText(),
                            textArea,
                            1.8f,
                            juce::Justification::centred,
                            theme::mono (10.5f, true),
                            button.getToggleState() ? theme::cream
                                                    : (highlighted ? theme::creamSoft
                                                                   : theme::creamDim));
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
