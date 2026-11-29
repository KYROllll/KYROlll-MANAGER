#pragma once

#include <juce_graphics/juce_graphics.h>

namespace kyro::brand
{
/**
    The official KYROlll flower emblem, compiled into the binary from
    `assets/brand/flower_mark.png`. Loaded once and cached.
*/
const juce::Image& flowerMark();

// Must match the BinaryData symbol generated for flower_mark.png.
constexpr char kFlowerMarkSymbol[] = "flower_mark";
} // namespace kyro::brand
