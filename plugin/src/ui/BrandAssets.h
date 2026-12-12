#pragma once

#include <juce_graphics/juce_graphics.h>

namespace kyro::brand
{
/**
    The official KYROlll flower emblem, compiled into the binary from
    `assets/brand/flower_mark.png`. Loaded once and cached.
*/
const juce::Image& flowerMark();

/** The official KYROlll wordmark, loaded from the bundled TIFF. */
const juce::Image& wordmarkLogo();

// Must match the BinaryData symbol generated for flower_mark.png.
constexpr char kFlowerMarkSymbol[] = "flower_mark";

// Must match the BinaryData symbol generated for kyrolll-0001.tiff.
constexpr char kWordmarkSymbol[] = "kyrolll0001_tiff";
} // namespace kyro::brand
