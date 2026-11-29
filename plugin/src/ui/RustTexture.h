#pragma once

#include <juce_graphics/juce_graphics.h>

namespace kyro::rust
{
//==============================================================================
/**
    A deterministic, cached photograph of a rusted steel faceplate.

    The image is generated once per process from value noise: flaking paint over
    oxidised metal, vertical rust bleed, grime that settles into the edges,
    scratches and pitting. Nothing is loaded from disk and nothing is random
    from run to run, so the plug-in looks identical in every host and on every
    launch.

    The returned image is 560 × 660; draw it into the plate rectangle and JUCE
    resamples it for the 478 × 566 editor and for Retina displays. The grain is
    large enough to survive the resample, and keeping one bitmap is what keeps
    editor opening cheap.
*/
const juce::Image& faceplateTexture();
} // namespace kyro::rust
