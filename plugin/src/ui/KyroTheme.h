#pragma once

#include "RustTexture.h"

#include <juce_gui_basics/juce_gui_basics.h>

#include <cmath>
#include <cstdint>

namespace kyro::theme
{
//==============================================================================
// KYROlll SOUL is a piece of recovered hardware: flaking paint over oxidised
// steel, tarnished brass, faded silkscreen and rust bleeding out of every seam.
// The plug-in has its own palette and is deliberately not part of the
// storefront's equal-channel rules.
inline const juce::Colour nearBlack   { 0xff0b0806 };
inline const juce::Colour background  { 0xff100b08 };
inline const juce::Colour plateTop    { 0xff4a3a26 };
inline const juce::Colour plateMid    { 0xff2a2016 };
inline const juce::Colour plateBottom { 0xff14100b };
inline const juce::Colour plateEdge   { 0xff070503 };
inline const juce::Colour engraved    { 0xff0c0805 };
inline const juce::Colour cream       { 0xffe9dcc4 };
inline const juce::Colour creamSoft   { 0xffc6b398 };
inline const juce::Colour creamDim    { 0xff93826c };
inline const juce::Colour brass       { 0xff9a7a45 };
inline const juce::Colour brassBright { 0xffc9a469 };
inline const juce::Colour brassDark   { 0xff4a3720 };
inline const juce::Colour amber       { 0xffd08a3f };
inline const juce::Colour walnut      { 0xff241811 };
inline const juce::Colour rustDeep    { 0xff2a150b };
inline const juce::Colour rustHot     { 0xffa4551f };
inline const juce::Colour oxide       { 0xffbf7333 };
inline const juce::Colour patina      { 0xff4a6153 };
inline const juce::Colour steel       { 0xff8f8375 };

//==============================================================================
inline juce::Font display (float height, bool bold = true)
{
    return juce::Font (juce::FontOptions ("Georgia", height,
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

inline juce::Font mono (float height, bool bold = false)
{
    return juce::Font (juce::FontOptions ("Menlo", height,
                                          bold ? juce::Font::bold : juce::Font::plain));
}

//==============================================================================
/**
    ALL-CAPS silkscreen with explicit tracking, printed with the faint shadow a
    screen print leaves on a rusted panel.

    Laid out with a single TextLayout pass (tracking is expressed as an extra
    kerning factor), so a repaint never shapes the string glyph by glyph.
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

    // A dark pass under the ink, so cream type still reads over bright oxide.
    auto shadow = attributed;
    shadow.setColour (nearBlack.withAlpha (colour.getFloatAlpha() * 0.55f));
    juce::TextLayout shadowLayout;
    shadowLayout.createLayout (shadow, 1.0e4f);
    shadowLayout.draw (graphics, area.translated (0.7f, 1.0f));

    layout.draw (graphics, area);
}

/** Deterministic 0…1 value: the patina is identical on every repaint. */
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
/**
    One slotted panel screw, seized into the plate: a rust bloom under a dull
    steel head, the slots filled with grime, and a chip of bright metal where a
    driver slipped.
*/
inline void paintScrew (juce::Graphics& graphics, juce::Point<float> centre, float radius)
{
    // Oxide creeping out from under the head.
    {
        juce::ColourGradient bloom (rustHot.withAlpha (0.30f), centre.x, centre.y,
                                    rustHot.withAlpha (0.0f),
                                    centre.x + radius * 2.6f, centre.y, true);
        graphics.setGradientFill (bloom);
        graphics.fillEllipse (centre.x - radius * 2.6f, centre.y - radius * 2.6f,
                              radius * 5.2f, radius * 5.2f);
    }

    // Deep seat.
    graphics.setColour (nearBlack.withAlpha (0.85f));
    graphics.fillEllipse (centre.x - radius * 1.18f, centre.y - radius * 1.18f,
                          radius * 2.36f, radius * 2.36f);

    juce::ColourGradient head (juce::Colour (0xff6d5b45),
                               centre.x - radius * 0.45f, centre.y - radius * 0.55f,
                               juce::Colour (0xff191209),
                               centre.x + radius * 0.35f, centre.y + radius * 0.75f, false);
    graphics.setGradientFill (head);
    graphics.fillEllipse (centre.x - radius, centre.y - radius,
                          radius * 2.0f, radius * 2.0f);

    graphics.setColour (cream.withAlpha (0.14f));
    graphics.drawEllipse (centre.x - radius, centre.y - radius,
                          radius * 2.0f, radius * 2.0f, 0.8f);

    // Slot: a dark cut with one lit lip.
    graphics.setColour (juce::Colour (0xff0a0603).withAlpha (0.92f));
    graphics.fillRect (centre.x - radius * 0.66f, centre.y - radius * 0.14f,
                       radius * 1.32f, radius * 0.28f);
    graphics.setColour (steel.withAlpha (0.22f));
    graphics.fillRect (centre.x - radius * 0.66f, centre.y + radius * 0.14f,
                       radius * 1.32f, radius * 0.10f);

    // A crust of rust on one side and a bright scrape on the other.
    graphics.setColour (oxide.withAlpha (0.38f));
    graphics.fillEllipse (centre.x + radius * 0.30f, centre.y - radius * 0.62f,
                          radius * 0.52f, radius * 0.36f);
    graphics.setColour (cream.withAlpha (0.10f));
    graphics.drawLine (centre.x - radius * 0.30f, centre.y - radius * 0.72f,
                       centre.x + radius * 0.10f, centre.y - radius * 0.80f, 0.7f);
}

/**
    An aged hardware seam: a shallow groove pressed into the plate, with the
    occlusion above it, a broken lit lip below it, uneven depth along its run
    and the grime, oxide and patina that collect in a real joint.

    Nothing here is a flat line: the channel is built from irregular segments
    and eaten in places, so it reads as worn metal rather than a UI rule.
*/
inline void paintWornSeam (juce::Graphics& graphics,
                           juce::Rectangle<float> area,
                           std::uint32_t seed = 7u)
{
    const auto width = area.getWidth();

    if (width < 2.0f || area.getHeight() < 4.0f)
        return;

    const auto x0 = area.getX();
    const auto y = area.getCentreY();

    // The plate is pressed inward: shade gathers above the groove.
    {
        juce::ColourGradient shade (nearBlack.withAlpha (0.0f), x0, y - 7.0f,
                                    nearBlack.withAlpha (0.15f), x0, y - 1.2f, false);
        graphics.setGradientFill (shade);
        graphics.fillRect (x0, y - 7.0f, width, 5.8f);

        juce::ColourGradient lift (steel.withAlpha (0.0f), x0, y + 2.0f,
                                   steel.withAlpha (0.07f), x0, y + 7.0f, false);
        graphics.setGradientFill (lift);
        graphics.fillRect (x0, y + 2.0f, width, 5.0f);
    }

    const auto segments = juce::jmax (1, juce::roundToInt (width / 5.0f));
    const auto segmentWidth = width / float (segments);

    for (int i = 0; i < segments; ++i)
    {
        const auto n = hash01 (seed + std::uint32_t (i) * 2654435761u);

        // A few runs are so worn the groove has filled in with oxide: the seam
        // is continuous metal, but its shadow is not.
        if (n < 0.05f)
            continue;

        const auto sx = x0 + segmentWidth * float (i);
        const auto depth = 0.34f + 0.15f * n;
        const auto offset = (n - 0.5f) * 0.30f;

        graphics.setColour (juce::Colour (0xff1a120a).withAlpha (depth));
        graphics.fillRect (sx, y - 1.0f + offset, segmentWidth + 0.7f, 2.0f);
    }

    // The lower lip catches light, but it has been rubbed and nicked away in
    // places, so it never resolves into a continuous bright line.
    for (int i = 0; i < segments; ++i)
    {
        const auto n = hash01 (seed + 977u + std::uint32_t (i) * 2246822519u);

        if (n < 0.16f)
            continue;

        graphics.setColour (steel.withAlpha (0.04f + 0.09f * n));
        graphics.fillRect (x0 + segmentWidth * float (i), y + 1.0f,
                           segmentWidth + 0.7f, 0.8f);
    }

    // Grime and a little oxide settle along the joint.
    for (int i = 0; i < 22; ++i)
    {
        const auto n = hash01 (seed + 31u + std::uint32_t (i) * 40503u);
        const auto m = hash01 (seed + 71u + std::uint32_t (i) * 1103515245u);
        const auto spotX = x0 + width * n;
        const auto spotWidth = 1.5f + 6.0f * m;
        const auto spotY = y - 1.0f + (m - 0.5f) * 2.6f;
        const auto patinaSpot = (i % 7) == 0;

        graphics.setColour ((patinaSpot ? patina : oxide).withAlpha (patinaSpot ? 0.08f : 0.06f));
        graphics.fillEllipse (spotX, spotY, spotWidth, 1.1f + 1.2f * m);
    }
}

/**
    The brand wordmark, printed on the plate and then aged: the silk screen is
    chipped inside its own outline and bloomed with patina, so it reads as old
    paint rather than crisp UI type.

    The mark is drawn as a real glyph path (no text-as-image round trip), which
    keeps it exactly the size and weight of the identity at any render scale and
    gives the wear a precise mask to live inside.
*/
inline void paintWornWordmark (juce::Graphics& graphics,
                              const juce::String& text,
                              juce::Rectangle<float> area,
                              float fontHeight,
                              float trackingEm,
                              juce::Colour ink)
{
    if (text.isEmpty() || area.getWidth() < 8.0f || area.getHeight() < 8.0f)
        return;

    const auto font = wordmark (fontHeight).withExtraKerningFactor (trackingEm);

    // Lay the mark out once, measure it, then move it so its optical centre
    // sits in the masthead. The whole wordmark is a single path, so the wear
    // below can be clipped straight to the letterforms.
    juce::GlyphArrangement glyphs;
    glyphs.addLineOfText (font, text, 0.0f, 0.0f);

    const auto bounds = glyphs.getBoundingBox (0, glyphs.getNumGlyphs(), true);

    juce::Path inkPath;
    glyphs.createPath (inkPath);
    inkPath.applyTransform (juce::AffineTransform::translation (area.getCentreX() - bounds.getCentreX(),
                                                               area.getCentreY() - bounds.getCentreY()));

    // Erode the print itself: small blobs punched out of the glyph path with
    // the even-odd rule. Some sit inside the strokes (pinholes through the
    // paint), the rest straddle the outline, which nibbles the silhouette the
    // way a real screen print fails. The mark is only a few millimetres tall on
    // screen, so the chips stay small and few enough to keep it legible.
    juce::Path wornPath (inkPath);
    const auto markBounds = inkPath.getBounds();
    int chips = 0;

    for (int attempt = 0; attempt < 2600 && chips < 20; ++attempt)
    {
        const auto n = hash01 (std::uint32_t (attempt * 7919 + 13));
        const auto m = hash01 (std::uint32_t (attempt * 104729 + 7));

        const auto x = markBounds.getX() + markBounds.getWidth() * n;
        const auto y = markBounds.getY() + markBounds.getHeight() * m;
        const auto inside = inkPath.contains (x, y);
        const auto nearEdge = ! inside
            && (inkPath.contains (x + 1.0f, y) || inkPath.contains (x - 1.0f, y)
                || inkPath.contains (x, y + 1.0f) || inkPath.contains (x, y - 1.0f));

        if (! inside && ! nearEdge)
            continue;

        if (inside && hash01 (std::uint32_t (attempt * 31 + 3)) > 0.30f)
            continue;

        const auto radius = nearEdge ? 0.5f + 1.0f * hash01 (std::uint32_t (attempt * 17 + 5))
                                     : 0.30f + 0.55f * hash01 (std::uint32_t (attempt * 53 + 9));

        wornPath.addEllipse (x - radius, y - radius, radius * 2.0f, radius * 2.0f);
        ++chips;
    }

    wornPath.setUsingNonZeroWinding (false);

    // The screen print sits under the surface: a soft dark relief first, then
    // the cream ink itself, very slightly warm at the top.
    graphics.setColour (nearBlack.withAlpha (0.52f));
    graphics.fillPath (wornPath, juce::AffineTransform::translation (0.9f, 1.4f));

    juce::ColourGradient inkGradient (ink.brighter (0.04f), area.getCentreX(), area.getY(),
                                      ink.darker (0.10f), area.getCentreX(), area.getBottom(), false);
    graphics.setGradientFill (inkGradient);
    graphics.fillPath (wornPath);

    // Patina and grime settle into what is left of the print.
    {
        juce::Graphics::ScopedSaveState state (graphics);
        graphics.reduceClipRegion (wornPath);

        for (int i = 0; i < 26; ++i)
        {
            const auto n = hash01 (std::uint32_t (i * 47 + 19));
            const auto m = hash01 (std::uint32_t (i * 83 + 7));

            graphics.setColour ((i % 3 == 0 ? patina : oxide)
                                    .withAlpha (i % 3 == 0 ? 0.14f : 0.10f));

            graphics.fillEllipse (markBounds.getX() + markBounds.getWidth() * n,
                                  markBounds.getY() + markBounds.getHeight() * m,
                                  1.0f + 4.0f * hash01 (std::uint32_t (i * 29 + 5)),
                                  0.8f + 1.8f * hash01 (std::uint32_t (i * 61 + 11)));
        }

        // Grime gathers along the bottom of the print, where a panel is wiped
        // least often.
        juce::ColourGradient grime (nearBlack.withAlpha (0.0f),
                                    area.getCentreX(), area.getCentreY(),
                                    nearBlack.withAlpha (0.22f),
                                    area.getCentreX(), area.getBottom() + 1.0f, false);
        graphics.setGradientFill (grime);
        graphics.fillRect (area);
    }

    // A single rubbed highlight on the upper edge of the print.
    graphics.setColour (cream.withAlpha (0.09f));
    graphics.strokePath (wornPath, juce::PathStrokeType (0.6f,
                                                        juce::PathStrokeType::curved,
                                                        juce::PathStrokeType::rounded));
}

//==============================================================================
/**
    The faceplate: a cached rusted-steel photograph, framed by a worn machined
    edge and four seized screws. Everything deterministic, nothing animated.
*/
inline void paintFaceplate (juce::Graphics& graphics, juce::Rectangle<float> bounds)
{
    if (bounds.isEmpty())
        return;

    const auto corner = 9.0f;

    // Deep shadow under the unit.
    graphics.setColour (nearBlack.withAlpha (0.75f));
    graphics.fillRoundedRectangle (bounds.translated (0.0f, 3.0f).expanded (2.0f),
                                  corner + 2.0f);

    juce::Path plate;
    plate.addRoundedRectangle (bounds, corner);

    {
        juce::Graphics::ScopedSaveState state (graphics);
        graphics.reduceClipRegion (plate);
        graphics.setImageResamplingQuality (juce::Graphics::highResamplingQuality);

        const auto& texture = rust::faceplateTexture();
        graphics.drawImage (texture, bounds, juce::RectanglePlacement::stretchToFit);

        // A soft shadow just inside the frame, as if the plate sits proud of
        // the chassis and light cannot get behind it.
        for (int i = 0; i < 9; ++i)
        {
            graphics.setColour (nearBlack.withAlpha (0.055f));
            graphics.drawRoundedRectangle (bounds.reduced (float (i)), corner, 1.2f);
        }

        // Worn-through metal along the top and left edges.
        graphics.setColour (steel.withAlpha (0.10f));
        graphics.fillRect (bounds.getX() + corner, bounds.getY() + 1.0f,
                           bounds.getWidth() - corner * 2.0f, 1.0f);
        graphics.setColour (steel.withAlpha (0.055f));
        graphics.fillRect (bounds.getX() + 1.0f, bounds.getY() + corner,
                           1.0f, bounds.getHeight() - corner * 2.0f);
    }

    // Outer lip: dark iron with a rusted highlight.
    graphics.setColour (plateEdge);
    graphics.drawRoundedRectangle (bounds, corner, 1.6f);
    graphics.setColour (rustHot.withAlpha (0.22f));
    graphics.drawRoundedRectangle (bounds.reduced (2.0f), corner - 2.0f, 0.9f);
    graphics.setColour (cream.withAlpha (0.035f));
    graphics.drawRoundedRectangle (bounds.reduced (6.0f), corner - 4.0f, 0.7f);

    const auto inset = 12.0f;
    const auto radius = 3.1f;
    paintScrew (graphics, { bounds.getX() + inset, bounds.getY() + inset }, radius);
    paintScrew (graphics, { bounds.getRight() - inset, bounds.getY() + inset }, radius);
    paintScrew (graphics, { bounds.getX() + inset, bounds.getBottom() - inset }, radius);
    paintScrew (graphics, { bounds.getRight() - inset, bounds.getBottom() - inset }, radius);
}

//==============================================================================
/** A grimy panel lamp with a warm bloom when lit. */
inline void paintLamp (juce::Graphics& graphics, juce::Point<float> centre, float radius, bool lit)
{
    const auto colour = lit ? amber : juce::Colour (0xff3a2c1c);

    // Tarnished bezel.
    graphics.setColour (nearBlack.withAlpha (0.8f));
    graphics.fillEllipse (centre.x - radius * 1.45f, centre.y - radius * 1.45f,
                          radius * 2.9f, radius * 2.9f);
    graphics.setColour (brass.withAlpha (0.35f));
    graphics.drawEllipse (centre.x - radius * 1.45f, centre.y - radius * 1.45f,
                          radius * 2.9f, radius * 2.9f, 0.8f);

    if (lit)
    {
        graphics.setColour (amber.withAlpha (0.14f));
        graphics.fillEllipse (centre.x - radius * 3.0f, centre.y - radius * 3.0f,
                              radius * 6.0f, radius * 6.0f);
        graphics.setColour (amber.withAlpha (0.24f));
        graphics.fillEllipse (centre.x - radius * 1.8f, centre.y - radius * 1.8f,
                              radius * 3.6f, radius * 3.6f);
    }

    graphics.setColour (colour);
    graphics.fillEllipse (centre.x - radius, centre.y - radius, radius * 2.0f, radius * 2.0f);

    graphics.setColour (cream.withAlpha (lit ? 0.55f : 0.12f));
    graphics.fillEllipse (centre.x - radius * 0.42f, centre.y - radius * 0.52f,
                          radius * 0.70f, radius * 0.70f);
}
} // namespace kyro::theme
