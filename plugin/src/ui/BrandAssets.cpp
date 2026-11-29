#include "BrandAssets.h"

#include <BinaryData.h>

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
} // namespace kyro::brand
