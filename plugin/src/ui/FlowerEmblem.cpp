#include "FlowerEmblem.h"

#include <algorithm>

namespace kyro
{
namespace
{
constexpr int plateSize = 256;
} // namespace

//==============================================================================
FlowerEmblem::FlowerEmblem()
    : mark (brand::flowerMark())
{
    setOpaque (false);
    setInterceptsMouseClicks (false, false);

    buildPlate();
}

void FlowerEmblem::buildPlate()
{
    if (mark.isNull())
        return;

    // Flatten the artwork onto a square canvas once, then recolour it to pure
    // white and keep only its alpha. One cached image, no per-frame work.
    juce::Image square (juce::Image::ARGB, plateSize, plateSize, true);

    {
        juce::Graphics graphics (square);
        graphics.setImageResamplingQuality (juce::Graphics::highResamplingQuality);
        graphics.drawImage (mark,
                            juce::Rectangle<float> (0.0f, 0.0f,
                                                    float (plateSize), float (plateSize)),
                            juce::RectanglePlacement::centred);
    }

    plate = juce::Image (juce::Image::ARGB, plateSize, plateSize, true);

    juce::Image::BitmapData source (square, juce::Image::BitmapData::readOnly);
    juce::Image::BitmapData destination (plate, juce::Image::BitmapData::writeOnly);

    for (int y = 0; y < plateSize; ++y)
    {
        for (int x = 0; x < plateSize; ++x)
        {
            const auto alpha = source.getPixelColour (x, y).getFloatAlpha();

            if (alpha <= 0.001f)
                continue;

            destination.setPixelColour (x, y, theme::white.withAlpha (alpha));
        }
    }
}

void FlowerEmblem::paint (juce::Graphics& graphics)
{
    const auto bounds = getLocalBounds().toFloat().reduced (1.0f);

    if (bounds.getWidth() < 8.0f || bounds.getHeight() < 8.0f)
        return;

    // A technical mount: one hairline square and its registration ticks.
    graphics.setColour (theme::hairline);
    graphics.drawRect (bounds, 1.0f);
    theme::paintCornerTicks (graphics, bounds.reduced (4.0f), 5.0f,
                             theme::white.withAlpha (0.40f));

    if (plate.isNull())
        return;

    const auto markArea = bounds.reduced (bounds.getWidth() * 0.17f);

    graphics.setImageResamplingQuality (juce::Graphics::highResamplingQuality);
    graphics.drawImage (plate, markArea);
}
} // namespace kyro
