#pragma once

#include "BrandAssets.h"
#include "KyroTheme.h"

#include <juce_gui_basics/juce_gui_basics.h>

namespace kyro
{
/**
    The KYROlll flower, printed clean in white on the black panel: no badge, no
    disc and no weathering. The embedded mark is tinted to pure white once, and
    a hairline frame with registration ticks gives it a technical mount.
*/
class FlowerEmblem final : public juce::Component
{
public:
    FlowerEmblem();
    ~FlowerEmblem() override = default;

    void paint (juce::Graphics& graphics) override;

private:
    void buildPlate();

    juce::Image mark;
    juce::Image plate; // the mark, flattened to pure white

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (FlowerEmblem)
};
} // namespace kyro
