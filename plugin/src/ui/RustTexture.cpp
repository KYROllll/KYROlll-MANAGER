#include "RustTexture.h"

#include <algorithm>
#include <cmath>
#include <cstdint>

namespace kyro::rust
{
namespace
{
constexpr int texWidth = 560;
constexpr int texHeight = 660;

//==============================================================================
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

inline float fbm (float x, float y, int octaves, std::uint32_t seed) noexcept
{
    auto sum = 0.0f;
    auto total = 0.0f;
    auto amplitude = 0.5f;

    for (int i = 0; i < octaves; ++i)
    {
        sum += amplitude * valueNoise (x, y, seed + std::uint32_t (i) * 1013u);
        total += amplitude;
        amplitude *= 0.5f;
        x *= 2.03f;
        y *= 2.03f;
    }

    return total > 0.0f ? sum / total : 0.0f;
}

inline float smoothstep (float edge0, float edge1, float value) noexcept
{
    const auto t = std::clamp ((value - edge0) / (edge1 - edge0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

inline juce::Colour mixColour (juce::Colour a, juce::Colour b, float t)
{
    return a.interpolatedWith (b, std::clamp (t, 0.0f, 1.0f));
}

/** The oxide ramp: cold dark rust, dry brick, hot orange, chalky bloom. */
juce::Colour oxideColour (float t) noexcept
{
    static const juce::Colour stops[] = {
        juce::Colour (0xff1a0d07),
        juce::Colour (0xff3d1c0c),
        juce::Colour (0xff743513),
        juce::Colour (0xffa3511c),
        juce::Colour (0xffc47732),
        juce::Colour (0xffd9a160)
    };

    const auto bounded = std::clamp (t, 0.0f, 1.0f) * 5.0f;
    const auto index = std::min (4, int (bounded));
    return mixColour (stops[index], stops[index + 1], bounded - float (index));
}

//==============================================================================
void paintOverlays (juce::Image& image)
{
    juce::Graphics g (image);

    juce::Random random (0x5eed1a3u);
    const auto width = float (image.getWidth());
    const auto height = float (image.getHeight());

    // Rust bleed: vertical stains that run down from the top edge and from the
    // screw positions, the way water carries oxide across real sheet metal.
    for (int i = 0; i < 46; ++i)
    {
        const auto x = 4.0f + random.nextFloat() * (width - 8.0f);
        const auto top = random.nextFloat() * height * 0.75f;
        const auto length = 30.0f + random.nextFloat() * 260.0f;
        const auto thickness = 1.0f + random.nextFloat() * 2.6f;
        const auto alpha = 0.05f + random.nextFloat() * 0.09f;

        juce::ColourGradient drip (juce::Colour (0xff7d3d18).withAlpha (alpha),
                                   x, top,
                                   juce::Colour (0xff5a2c12).withAlpha (0.0f),
                                   x, top + length, false);
        g.setGradientFill (drip);
        g.fillRect (x, top, thickness, length);
    }

    // Grime blooms: soft dark patches where fingers and dust collect.
    for (int i = 0; i < 18; ++i)
    {
        const auto x = random.nextFloat() * width;
        const auto y = random.nextFloat() * height;
        const auto radius = 24.0f + random.nextFloat() * 90.0f;

        juce::ColourGradient grime (juce::Colour (0xff090604).withAlpha (0.16f),
                                    x, y,
                                    juce::Colour (0xff090604).withAlpha (0.0f),
                                    x + radius, y, true);
        g.setGradientFill (grime);
        g.fillEllipse (x - radius, y - radius, radius * 2.0f, radius * 2.0f);
    }

    // Worn-through spots: bare steel where the paint is simply gone.
    for (int i = 0; i < 22; ++i)
    {
        const auto x = random.nextFloat() * width;
        const auto y = random.nextFloat() * height;
        const auto radius = 3.0f + random.nextFloat() * 16.0f;
        const auto alpha = 0.05f + random.nextFloat() * 0.10f;

        juce::ColourGradient spot (juce::Colour (0xffb9a488).withAlpha (alpha),
                                   x - radius * 0.3f, y - radius * 0.3f,
                                   juce::Colour (0xff4a3a2a).withAlpha (0.0f),
                                   x + radius, y + radius, true);
        g.setGradientFill (spot);
        g.fillEllipse (x - radius, y - radius, radius * 2.0f, radius * 2.0f);
    }

    // Scratches. A mix of bright exposed metal and deep dark gouges, all very
    // low contrast so they read as a surface, not as decoration.
    for (int i = 0; i < 130; ++i)
    {
        const auto x = random.nextFloat() * width;
        const auto y = random.nextFloat() * height;
        const auto length = 14.0f + random.nextFloat() * 170.0f;
        const auto angle = random.nextFloat() * juce::MathConstants<float>::pi;
        const auto dx = std::cos (angle) * length * 0.5f;
        const auto dy = std::sin (angle) * length * 0.5f;

        const auto bright = (i % 3) != 0;
        const auto colour = bright ? juce::Colour (0xffc6b198) : juce::Colour (0xff120b07);
        const auto alpha = bright ? 0.04f + random.nextFloat() * 0.10f
                                  : 0.05f + random.nextFloat() * 0.12f;

        g.setColour (colour.withAlpha (alpha));
        g.drawLine (x - dx, y - dy, x + dx, y + dy, 0.5f + random.nextFloat() * 1.1f);

        if (i % 17 == 0)
        {
            g.setColour (juce::Colour (0xff0a0604).withAlpha (0.22f));
            g.drawLine (x - dx, y - dy + 1.2f, x + dx, y + dy + 1.2f, 1.8f);
        }
    }

    // A few shallow dents: an oval shadow with a sliver of light on its lower
    // lip, which is what actually reads as dented metal at this scale.
    for (int i = 0; i < 12; ++i)
    {
        const auto x = random.nextFloat() * width;
        const auto y = random.nextFloat() * height;
        const auto rx = 5.0f + random.nextFloat() * 22.0f;
        const auto ry = rx * (0.35f + random.nextFloat() * 0.45f);

        g.setColour (juce::Colour (0xff0b0705).withAlpha (0.20f));
        g.fillEllipse (x - rx, y - ry, rx * 2.0f, ry * 2.0f);
        g.setColour (juce::Colour (0xffd3bda0).withAlpha (0.07f));
        g.drawEllipse (x - rx, y - ry + 1.4f, rx * 2.0f, ry * 2.0f, 0.9f);
    }

    // Chipped paint along the four edges, irregular enough to avoid a border.
    for (int i = 0; i < 60; ++i)
    {
        const auto along = random.nextFloat();
        const auto depth = 2.0f + random.nextFloat() * 12.0f;
        const auto size = 2.0f + random.nextFloat() * 7.0f;
        juce::Rectangle<float> chip;

        switch (i % 4)
        {
            case 0: chip = { along * width, 0.0f, size, depth }; break;
            case 1: chip = { along * width, height - depth, size, depth }; break;
            case 2: chip = { 0.0f, along * height, depth, size }; break;
            default: chip = { width - depth, along * height, depth, size }; break;
        }

        g.setColour ((i % 2 == 0 ? juce::Colour (0xff8c461c)
                                 : juce::Colour (0xff2a150b))
                         .withAlpha (0.16f + random.nextFloat() * 0.16f));
        g.fillEllipse (chip);
    }

    // A light top edge and a dark lip, so the plate catches the room light.
    {
        juce::ColourGradient topEdge (juce::Colour (0xffd6c3a5).withAlpha (0.10f),
                                      0.0f, 0.0f,
                                      juce::Colour (0xffd6c3a5).withAlpha (0.0f),
                                      0.0f, 6.0f, false);
        g.setGradientFill (topEdge);
        g.fillRect (0.0f, 0.0f, width, 6.0f);
    }

    for (const auto& edge : { juce::Rectangle<float> { 0.0f, 0.0f, width, 3.0f },
                              juce::Rectangle<float> { 0.0f, height - 3.0f, width, 3.0f },
                              juce::Rectangle<float> { 0.0f, 0.0f, 3.0f, height },
                              juce::Rectangle<float> { width - 3.0f, 0.0f, 3.0f, height } })
    {
        g.setColour (juce::Colour (0xff0a0603).withAlpha (0.35f));
        g.fillRect (edge);
    }
}

} // namespace

//==============================================================================
static juce::Image buildFaceplateTexture()
{
    juce::Image image (juce::Image::ARGB, texWidth, texHeight, true);

    {
        juce::Image::BitmapData data (image, juce::Image::BitmapData::writeOnly);

        for (int y = 0; y < texHeight; ++y)
        {
            auto* line = reinterpret_cast<juce::PixelARGB*> (data.getLinePointer (y));

            for (int x = 0; x < texWidth; ++x)
            {
                const auto u = (float (x) + 0.5f) / float (texWidth);
                const auto v = (float (y) + 0.5f) / float (texHeight);

                const auto big  = fbm (u * 3.0f, v * 3.0f, 4, 0x11u);
                const auto med  = fbm (u * 8.0f + 4.3f, v * 8.0f - 2.1f, 4, 0x29u);
                const auto fine = fbm (u * 30.0f - 3.7f, v * 30.0f + 5.9f, 3, 0x47u);
                const auto grain = fbm (u * 110.0f, v * 110.0f, 2, 0x71u);

                // Paint survival: large weather patterns decide where the
                // coating still holds, and a fine fracture field eats its edge.
                const auto field = big * 0.58f + med * 0.32f + grain * 0.10f;
                auto paint = smoothstep (0.40f, 0.50f, field);
                paint *= 1.0f - smoothstep (0.58f, 0.78f, fine) * 0.50f;

                const auto edge = std::min ({ u, 1.0f - u, v, 1.0f - v });
                paint *= 0.26f + 0.74f * smoothstep (0.0f, 0.06f, edge);

                auto rustTone = 0.45f * med + 0.33f * fine + 0.16f * grain + 0.06f * big;
                rustTone = std::clamp (rustTone * 1.22f - 0.06f, 0.0f, 1.0f);

                auto rust = oxideColour (rustTone);
                rust = rust.brighter (0.12f * smoothstep (0.70f, 0.98f, grain));

                auto paintTone = 0.5f + 0.55f * (med - 0.5f) + 0.22f * (grain - 0.5f);
                auto paintColour = mixColour (juce::Colour (0xff333324),
                                              juce::Colour (0xff6d6852),
                                              std::clamp (paintTone, 0.0f, 1.0f));
                paintColour = paintColour.darker (0.22f * smoothstep (0.46f, 0.82f, fine));

                // A darker lip where the paint breaks, as if the coat were thick.
                const auto flakeLip = smoothstep (0.30f, 0.46f, paint)
                                    * smoothstep (0.72f, 0.55f, paint);
                paintColour = paintColour.brighter (0.12f * flakeLip);

                auto colour = mixColour (rust, paintColour, paint);

                // Patina settles into the colder pockets of the oxide.
                if (fine < 0.26f && big > 0.58f && paint < 0.60f)
                {
                    colour = mixColour (colour, juce::Colour (0xff465c4c),
                                        0.28f * smoothstep (0.26f, 0.16f, fine));
                }

                // Grime: stronger toward the edges and in the large-scale dips.
                const auto edgeGrime = 1.0f - smoothstep (0.0f, 0.20f, edge);
                const auto grime = std::clamp (0.42f * big + 0.58f * edgeGrime, 0.0f, 1.0f);
                colour = colour.interpolatedWith (juce::Colour (0xff0b0805), grime * 0.44f);

                // Pits: shallow craters, scaled so they read as corrosion rather
                // than as digital speckle.
                const auto pit = fbm (u * 36.0f - 2.3f, v * 36.0f + 7.1f, 3, 0x93u);
                colour = colour.darker (0.38f * smoothstep (0.76f, 0.88f, pit));

                // The centre is handled more than the edges: a faint polish keeps
                // the emblem and the wheel sitting in a calmer field.
                const auto dx = u - 0.5f;
                const auto dy = v - 0.47f;
                const auto glow = 1.0f - smoothstep (0.18f, 0.72f, std::sqrt (dx * dx + dy * dy));

                // Room light from the top left corner, very gently.
                const auto light = 0.05f * glow + 0.05f * (1.0f - v) + 0.02f * (1.0f - u);
                colour = colour.brighter (light);

                line[x].setARGB (255,
                                 colour.getRed(),
                                 colour.getGreen(),
                                 colour.getBlue());
            }
        }
    }

    paintOverlays (image);

    return image;
}

const juce::Image& faceplateTexture()
{
    static const juce::Image texture = buildFaceplateTexture();
    return texture;
}
} // namespace kyro::rust
