#pragma once

#include "BrandAssets.h"
#include "KyroTheme.h"

#include <juce_gui_basics/juce_gui_basics.h>

namespace kyro
{
/** The KYROlll flower, weathered straight into the faceplate like old
    silkscreen: no badge, no disc, no clean mount. The mark is eroded by its own
    deterministic wear field, tinted to aged silver and stamped onto the rust,
    so the surface shows through it the way a real screened emblem flakes away.
*/
class FlowerEmblem final : public juce::Component
{
public:
    FlowerEmblem();
    ~FlowerEmblem() override = default;

    void paint (juce::Graphics& graphics) override;

private:
    void buildPlates();

    juce::Image mark;
    juce::Image worn;       // the silver artwork, eroded and tinted
    juce::Image shadow;     // a dark stamped silhouette, offset under it
    juce::Image highlight;  // a thin lit lip, offset up-left

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (FlowerEmblem)
};
} // namespace kyro
