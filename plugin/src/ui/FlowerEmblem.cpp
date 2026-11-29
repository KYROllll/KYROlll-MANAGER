#include "FlowerEmblem.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace kyro
{
namespace
{
constexpr int plateSize = 320;

inline float smoothstep (float edge0, float edge1, float value) noexcept
{
    const auto t = std::clamp ((value - edge0) / (edge1 - edge0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

inline float hash01 (int x, int y, std::uint32_t seed) noexcept
{
    auto h = std::uint32_t (x) * 0x8da6b343u
           ^ std::uint32_t (y) * 0xd8163841u
           ^ seed * 0xcb1ab31fu;

    h ^= h >> 13;
    h *= 0x9e3779b1u;
    h ^= h >> 16;

    return float (h >> 8) * (1.0f / 16777216.0f);
}

inline float valueNoise (float x, float y, std::uint32_t seed) noexcept
{
    const auto xi = int (std::floor (x));
    const auto yi = int (std::floor (y));
    const auto fx = x - float (xi);
    const auto fy = y - float (yi);

    const auto sx = fx * fx * (3.0f - 2.0f * fx);
    const auto sy = fy * fy * (3.0f - 2.0f * fy);

    const auto a = hash01 (xi, yi, seed);
    const auto b = hash01 (xi + 1, yi, seed);
    const auto c = hash01 (xi, yi + 1, seed);
    const auto d = hash01 (xi + 1, yi + 1, seed);

    const auto top = a + (b - a) * sx;
    const auto bottom = c + (d - c) * sx;

    return top + (bottom - top) * sy;
}

inline float wearField (float u, float v) noexcept
{
    return 0.52f * valueNoise (u * 9.0f - 1.3f, v * 9.0f + 2.1f, 0x51a7u)
         + 0.31f * valueNoise (u * 31.0f + 3.7f, v * 31.0f - 1.9f, 0xc2b9u)
         + 0.17f * valueNoise (u * 89.0f - 8.1f, v * 89.0f + 4.3f, 0x7f31u);
}
} // namespace

//==============================================================================
FlowerEmblem::FlowerEmblem()
    : mark (brand::flowerMark())
{
    setOpaque (false);
    setInterceptsMouseClicks (false, false);

    buildPlates();
}

void FlowerEmblem::buildPlates()
{
    if (mark.isNull())
        return;

    worn = juce::Image (juce::Image::ARGB, plateSize, plateSize, true);
    shadow = juce::Image (juce::Image::ARGB, plateSize, plateSize, true);
    highlight = juce::Image (juce::Image::ARGB, plateSize, plateSize, true);

    {
        juce::Graphics graphics (worn);
        graphics.setImageResamplingQuality (juce::Graphics::highResamplingQuality);
        graphics.drawImage (mark,
                            juce::Rectangle<float> (0.0f, 0.0f,
                                                    float (plateSize), float (plateSize)),
                            juce::RectanglePlacement::centred);
    }

    // Erode, tint and pit the artwork once, so the emblem reads as screened
    // metal that the weather has eaten rather than a clean logo pasted on.
    juce::Image::BitmapData wornData (worn, juce::Image::BitmapData::readWrite);
    juce::Image::BitmapData shadowData (shadow, juce::Image::BitmapData::writeOnly);
    juce::Image::BitmapData highlightData (highlight, juce::Image::BitmapData::writeOnly);

    for (int y = 0; y < plateSize; ++y)
    {
        const auto v = (float (y) + 0.5f) / float (plateSize);

        for (int x = 0; x < plateSize; ++x)
        {
            const auto u = (float (x) + 0.5f) / float (plateSize);
            const auto field = wearField (u, v);

            const auto source = wornData.getPixelColour (x, y);
            auto alpha = source.getFloatAlpha();

            if (alpha <= 0.001f)
                continue;

            // Corrosion pockets break the print apart; the fine field knocks
            // small flakes out of the edges.
            const auto eaten = smoothstep (0.34f, 0.18f, field);
            const auto flaked = 1.0f - 0.82f * eaten;
            const auto grain = 0.70f + 0.30f * valueNoise (u * 160.0f, v * 160.0f, 0x3d17u);

            alpha *= flaked * grain;
            alpha = std::clamp (alpha, 0.0f, 1.0f);

            // Aged silver: warm at the top, cooler and grimier at the base.
            auto tint = theme::steel.interpolatedWith (theme::creamSoft,
                                                      0.45f + 0.35f * valueNoise (u * 21.0f,
                                                                                  v * 21.0f, 0x91u));
            tint = tint.withMultipliedBrightness (0.78f + 0.26f * (1.0f - v)
                                                          + 0.06f * (1.0f - u));

            // Rust bleeds into the emblem from below and to the right.
            const auto bleed = smoothstep (0.58f, 0.92f, u * 0.55f + v * 0.45f)
                             * smoothstep (0.30f, 0.70f, field);
            tint = tint.interpolatedWith (theme::oxide, 0.42f * bleed);

            // A few hot oxide flakes hold the eye the way real pitting does.
            const auto spot = valueNoise (u * 44.0f + 7.4f, v * 44.0f - 3.2f, 0x6c1du);
            if (spot > 0.80f)
                tint = tint.interpolatedWith (theme::rustHot,
                                             0.55f * smoothstep (0.80f, 0.95f, spot));

            wornData.setPixelColour (x, y, tint.withAlpha (alpha));

            const auto stamped = alpha * (0.35f + 0.35f * field);
            shadowData.setPixelColour (x, y,
                                       theme::nearBlack.withAlpha (std::min (0.72f, stamped)));
            highlightData.setPixelColour (x, y,
                                          theme::cream.withAlpha (std::min (0.30f, alpha * 0.28f)));
        }
    }
}

void FlowerEmblem::paint (juce::Graphics& graphics)
{
    if (worn.isNull())
        return;

    const auto bounds = getLocalBounds().toFloat();
    const auto centre = bounds.getCentre();
    const auto radius = juce::jmin (bounds.getWidth(), bounds.getHeight()) * 0.5f;

    if (radius <= 6.0f)
        return;

    const auto imageArea = juce::Rectangle<float> (float (plateSize), float (plateSize))
                               .withCentre (centre)
                               .withSizeKeepingCentre (radius * 1.94f, radius * 1.94f);

    graphics.setImageResamplingQuality (juce::Graphics::highResamplingQuality);

    // A soft, edgeless seat: warmth and shade that fade into the plate, never
    // a badge or a disc behind the artwork.
    {
        juce::ColourGradient seat (theme::nearBlack.withAlpha (0.20f), centre.x, centre.y,
                                   theme::nearBlack.withAlpha (0.0f),
                                   centre.x, centre.y + radius * 1.02f, true);
        graphics.setGradientFill (seat);
        graphics.fillEllipse (centre.x - radius * 1.10f, centre.y - radius * 1.10f,
                              radius * 2.20f, radius * 2.20f);
    }

    // Stamped relief: the silhouette sits into the metal, with a lit upper lip.
    graphics.setOpacity (0.55f);
    graphics.drawImage (shadow, imageArea.translated (0.9f, 1.6f));
    graphics.setOpacity (0.26f);
    graphics.drawImage (shadow, imageArea.translated (-0.5f, -0.8f));
    graphics.setOpacity (0.20f);
    graphics.drawImage (highlight, imageArea.translated (-0.8f, -1.1f));

    graphics.setOpacity (1.0f);
    graphics.drawImage (worn, imageArea);

    // A last dusting of oxide and grime across the print.
    for (int i = 0; i < 26; ++i)
    {
        const auto angle = theme::hash01 (std::uint32_t (i * 37 + 11)) * juce::MathConstants<float>::twoPi;
        const auto distance = std::sqrt (theme::hash01 (std::uint32_t (i * 53 + 7))) * radius * 0.92f;
        const auto x = centre.x + std::cos (angle) * distance;
        const auto y = centre.y + std::sin (angle) * distance * 0.94f;
        const auto size = 0.6f + theme::hash01 (std::uint32_t (i * 71 + 3)) * 2.0f;

        graphics.setColour ((i % 3 == 0 ? theme::oxide : theme::rustDeep)
                                .withAlpha (i % 3 == 0 ? 0.16f : 0.12f));
        graphics.fillEllipse (x, y, size, size * 0.72f);
    }
}
} // namespace kyro
