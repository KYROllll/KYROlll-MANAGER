#include "BrandAssets.h"

#include <BinaryData.h>

#include <juce_core/juce_core.h>
#include <juce_graphics/juce_graphics.h>

namespace juce { Image juce_loadWithCoreImage (InputStream&); }

#if JUCE_MAC
#include <CoreGraphics/CoreGraphics.h>
#include <ImageIO/ImageIO.h>
#endif

namespace kyro::brand
{
const juce::Image& flowerMark()
{
    static const juce::Image image = []
    {
        auto loaded = juce::ImageFileFormat::loadFrom (KyroSoulBrandData::flower_mark_png,
                                                       KyroSoulBrandData::flower_mark_pngSize);

        if (loaded.isNull())
            DBG ("KYROlll flower emblem failed to load");

        return loaded;
    }();

    return image;
}

const juce::Image& wordmarkLogo()
{
    static const juce::Image image = []
    {
        juce::Image raw;

#if JUCE_MAC
        const void* data = KyroSoulBrandData::kyrolll0001_tiff;
        const size_t size = static_cast<size_t> (KyroSoulBrandData::kyrolll0001_tiffSize);

        if (data == nullptr || size == 0)
            return juce::Image();

        juce::MemoryInputStream stream (data, size, false);
        raw = juce::juce_loadWithCoreImage (stream);
#endif

        if (raw.isNull())
            return juce::Image();

        // The source plate is near-black; treat those pixels as transparent so
        // only the crisp white KYROlll letters remain (luminance -> alpha).
        juce::Image out (juce::Image::ARGB, raw.getWidth(), raw.getHeight(), true);
        for (int y = 0; y < raw.getHeight(); ++y)
            for (int x = 0; x < raw.getWidth(); ++x)
            {
                const auto c = raw.getPixelAt (x, y);
                const int lum = (c.getRed() + c.getGreen() + c.getBlue()) / 3;
                if (lum < 8)
                    out.setPixelAt (x, y, juce::Colours::transparentBlack);
                else
                    out.setPixelAt (x, y, juce::Colour::fromRGBA (255, 255, 255,
                                                                  (juce::uint8) lum));
            }

        return out;
    }();

    return image;
}
} // namespace kyro::brand