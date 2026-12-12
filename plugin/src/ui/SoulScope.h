#pragma once

#include "KyroTheme.h"

#include <juce_gui_basics/juce_gui_basics.h>

namespace kyro
{
//==============================================================================
/**
    The square response display beside the SOUL wheel.

    It draws one live white trace on a black field: a flat centre line at 0 %
    SOUL (the dry take), and a wave that grows taller, richer in harmonics and
    quicker as the knob turns up. It is a visual echo of the macro only — it
    reads a parameter value and never touches the audio path.
*/
class SoulScope final : public juce::Component
{
public:
    SoulScope();
    ~SoulScope() override = default;

    /** Sets the effect amount the display should show, 0…100 %. */
    void setSoul (float percent);
    void setBypassed (bool shouldBeBypassed);

    /** Sets the incoming audio level (0…1) driving the display. */
    void setAudioLevel (float level);

    /** Advances the trace and eases the shown amount toward the knob value. */
    void advance (double deltaSeconds);

    /** True while the trace still moves, so the editor can idle at zero cost. */
    bool isAnimating() const noexcept;

    void paint (juce::Graphics& graphics) override;

private:
    juce::Path tracePath;

    float soulTarget = 0.0f;
    float soulShown = 0.0f;
    float audioLevelTarget = 0.0f;
    float audioLevelShown = 0.0f;
    float phase = 0.0f;
    bool bypassed = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (SoulScope)
};
} // namespace kyro
