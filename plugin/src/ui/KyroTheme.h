#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

#include <cmath>
#include <cstdint>

namespace kyro::theme
{
//==============================================================================
// KYROlll SOUL wears one surface: deep matte black, pure white line work and a
// cool silver hierarchy. Every colour is an equal-channel grey, so the panel
// reads as one machined instrument. The plug-in has its own palette and is
// deliberately not part of the storefront's rules.
inline const juce::Colour background { 0xff080808 };
inline const juce::Colour surface    { 0xff0b0b0b };
inline const juce::Colour panel      { 0xff111111 };
inline const juce::Colour panelLift  { 0xff171717 };
inline const juce::Colour hairline   { 0xff262626 };
inline const juce::Colour gridLine   { 0xff1a1a1a };
inline const juce::Colour white      { 0xffffffff };
inline const juce::Colour silver     { 0xffb4b4b4 };
inline const juce::Colour grey       { 0xff888888 };
inline const juce::Colour dim        { 0xff5a5a5a };
inline const juce::Colour shadow     { 0xff000000 };

//==============================================================================
inline juce::Font display (float height, bool bold = false)
{
    return juce::Font (juce::FontOptions ("Helvetica Neue", height,
                                          bold ? juce::Font::bold : juce::Font::plain));
}

/**
    The wordmark face. The identity is a heavy geometric grotesque, so the
    system's Avenir Next Heavy is the closest available match to the KYROlll
    logotype; if the machine lacks it, a bold sans keeps the mark solid.
*/
inline juce::Font wordmark (float height)
{
    static const bool hasHeavy = juce::Font::findAllTypefaceStyles ("Avenir Next")
                                     .contains ("Heavy", true);

    if (hasHeavy)
        return juce::Font (juce::FontOptions ("Avenir Next", "Heavy", height));

    return juce::Font (juce::FontOptions (juce::Font::getDefaultSansSerifFontName(),
                                          height, juce::Font::bold));
}

inline juce::Font label (float height)
{
    return juce::Font (juce::FontOptions ("Helvetica Neue", height, juce::Font::plain));
}

/** The panel's technical voice: every caption, unit and serial line. */
inline juce::Font mono (float height, bool bold = false)
{
    return juce::Font (juce::FontOptions ("Menlo", height,
                                          bold ? juce::Font::bold : juce::Font::plain));
}

//==============================================================================
/**
    ALL-CAPS technical type with explicit tracking, laid out in one pass
    (tracking is an extra kerning factor), so a repaint never shapes the string
    glyph by glyph.
*/
inline void drawTrackedText (juce::Graphics& graphics,
                             const juce::String& text,
                             juce::Rectangle<float> area,
                             float tracking,
                             juce::Justification justification,
                             const juce::Font& font,
                             juce::Colour colour)
{
    if (text.isEmpty() || area.isEmpty())
        return;

    juce::AttributedString attributed;
    attributed.append (text);
    attributed.setFont (font.withExtraKerningFactor (tracking / juce::jmax (1.0f, font.getHeight())));
    attributed.setColour (colour);
    attributed.setJustification (justification);

    juce::TextLayout layout;
    layout.createLayout (attributed, 1.0e4f);
    layout.draw (graphics, area);
}

/** Deterministic 0…1 value: panel detail is identical on every repaint. */
inline float hash01 (std::uint32_t value) noexcept
{
    value ^= value >> 16;
    value *= 0x7feb352du;
    value ^= value >> 15;
    value *= 0x846ca68bu;
    value ^= value >> 16;
    return float (value & 0x00ffffffu) / float (0x01000000u);
}

//==============================================================================
/** The registration ticks that frame every panel on the plate. */
inline void paintCornerTicks (juce::Graphics& graphics,
                              juce::Rectangle<float> bounds,
                              float length,
                              juce::Colour colour)
{
    if (bounds.getWidth() < length * 2.0f || bounds.getHeight() < length * 2.0f)
        return;

    graphics.setColour (colour);

    const auto x0 = bounds.getX();
    const auto x1 = bounds.getRight();
    const auto y0 = bounds.getY();
    const auto y1 = bounds.getBottom();

    graphics.drawLine (x0, y0, x0 + length, y0, 1.0f);
    graphics.drawLine (x0, y0, x0, y0 + length, 1.0f);
    graphics.drawLine (x1, y0, x1 - length, y0, 1.0f);
    graphics.drawLine (x1, y0, x1, y0 + length, 1.0f);
    graphics.drawLine (x0, y1, x0 + length, y1, 1.0f);
    graphics.drawLine (x0, y1, x0, y1 - length, 1.0f);
    graphics.drawLine (x1, y1, x1 - length, y1, 1.0f);
    graphics.drawLine (x1, y1, x1, y1 - length, 1.0f);
}

//==============================================================================
/**
    A matte black panel: one crisp hairline frame, a faint catch of light along
    the top edge and registration ticks just inside the corners. Nothing is
    bevelled and nothing is textured — the plate is a machined surface, not a
    painted one.
*/
inline void paintPanel (juce::Graphics& graphics,
                        juce::Rectangle<float> bounds,
                        juce::Colour fill = panel)
{
    if (bounds.isEmpty())
        return;

    const auto corner = 6.0f;

    graphics.setColour (fill);
    graphics.fillRoundedRectangle (bounds, corner);

    // A very slight lift from the top of the panel, so it reads as a raised
    // surface against the deeper chassis.
    {
        juce::ColourGradient lift (panelLift.withAlpha (0.55f), bounds.getCentreX(), bounds.getY(),
                                   fill.withAlpha (0.0f), bounds.getCentreX(),
                                   bounds.getY() + bounds.getHeight() * 0.45f, false);
        graphics.setGradientFill (lift);
        graphics.fillRoundedRectangle (bounds.reduced (1.0f), corner - 1.0f);
    }

    graphics.setColour (white.withAlpha (0.045f));
    graphics.fillRect (bounds.getX() + 12.0f, bounds.getY() + 1.0f,
                       bounds.getWidth() - 24.0f, 1.0f);

    graphics.setColour (hairline);
    graphics.drawRoundedRectangle (bounds.reduced (0.5f), corner, 1.0f);

    paintCornerTicks (graphics, bounds.reduced (8.0f), 9.0f, white.withAlpha (0.45f));
}

/** One crisp horizontal rule; the panel's only divider. */
inline void paintHairline (juce::Graphics& graphics,
                           juce::Rectangle<float> area,
                           float alpha = 0.16f)
{
    if (area.getWidth() < 2.0f)
        return;

    graphics.setColour (white.withAlpha (alpha));
    graphics.fillRect (area.getX(), area.getCentreY() - 0.5f, area.getWidth(), 1.0f);

    graphics.setColour (white.withAlpha (alpha * 0.35f));
    graphics.fillRect (area.getX(), area.getCentreY() + 0.5f, area.getWidth(), 1.0f);
}

//==============================================================================
/** A small square status lamp: lit is pure white, dark is a flat grey cell. */
inline void paintLamp (juce::Graphics& graphics, juce::Point<float> centre,
                       float radius, bool lit)
{
    const juce::Rectangle<float> cell (centre.x - radius, centre.y - radius,
                                       radius * 2.0f, radius * 2.0f);

    if (lit)
    {
        graphics.setColour (white.withAlpha (0.10f));
        graphics.fillRect (cell.expanded (radius * 0.9f));
    }

    graphics.setColour (lit ? white : gridLine);
    graphics.fillRect (cell);

    graphics.setColour (lit ? white : hairline);
    graphics.drawRect (cell, 1.0f);
}

/** A dot-matrix tick row, used as a small level scale beside the footer. */
inline void paintTickRow (juce::Graphics& graphics,
                          juce::Rectangle<float> area,
                          int count,
                          float litProportion,
                          juce::Colour lit,
                          juce::Colour unlit)
{
    if (count <= 0 || area.getWidth() < 4.0f)
        return;

    const auto gap = 3.0f;
    const auto width = (area.getWidth() - gap * float (count - 1)) / float (count);
    const auto litCount = juce::roundToInt (juce::jlimit (0.0f, 1.0f, litProportion) * float (count));

    for (int i = 0; i < count; ++i)
    {
        graphics.setColour (i < litCount ? lit : unlit);
        graphics.fillRect (area.getX() + float (i) * (width + gap), area.getY(),
                           width, area.getHeight());
    }
}
} // namespace kyro::theme
