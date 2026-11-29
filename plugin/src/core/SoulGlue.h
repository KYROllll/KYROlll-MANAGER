#pragma once

#include "SoulTypes.h"

#include <cmath>

namespace kyro::soul
{
//==============================================================================
/**
    The "glue" stage that sits between the saturator and the tone stack.

    A one-knob peak compressor with a soft ratio, slow attack and slow release:
    it is what makes a loop feel like one performance instead of a stack of
    samples. It adds no noise and no sidechain, only gain, so a silent input
    stays exactly silent.

    `setAmount()` scales ratio, threshold and auto-makeup together from the SOUL
    macro; at 0 the stage is unity (ratio 1, no makeup) and the engine still
    skips it, so the 0 % pass-through stays bit-exact.
*/
class SoulGlue
{
public:
    void prepare (double sampleRate) noexcept
    {
        const auto attackSamples = sampleRate * 0.010;
        const auto releaseSamples = sampleRate * 0.220;

        attackCoefficient = float (attackSamples > 1.0 ? std::exp (-1.0 / attackSamples) : 0.0);
        releaseCoefficient = float (releaseSamples > 1.0 ? std::exp (-1.0 / releaseSamples) : 0.0);

        reset();
    }

    void reset() noexcept
    {
        envelope = 0.0f;
        gainReductionDb = 0.0f;
    }

    /** `unit` is the normalised SOUL knob (0…1). */
    void setAmount (float unit) noexcept
    {
        const auto u = clamp01 (unit);

        ratio = 1.0f + 2.6f * u;
        thresholdDb = -9.0f - 6.0f * u;
        makeupDb = 5.2f * u;
    }

    inline float process (float input) noexcept
    {
        const auto magnitude = std::fabs (input);

        const auto coefficient = magnitude > envelope ? attackCoefficient : releaseCoefficient;
        envelope = magnitude + (envelope - magnitude) * coefficient;
        envelope = flushDenormal (envelope);

        const auto levelDb = 20.0f * std::log10 (envelope + 1.0e-9f);
        const auto over = levelDb - thresholdDb;

        const auto targetReduction = over > 0.0f ? over * (1.0f - 1.0f / ratio) : 0.0f;

        // Gain falls with the attack and recovers with the release.
        const auto gainCoefficient = targetReduction > gainReductionDb
                                       ? attackCoefficient
                                       : releaseCoefficient;

        gainReductionDb += (targetReduction - gainReductionDb) * (1.0f - gainCoefficient);
        gainReductionDb = flushDenormal (gainReductionDb);

        return input * dbToGain (makeupDb - gainReductionDb);
    }

private:
    float attackCoefficient = 0.0f;
    float releaseCoefficient = 0.0f;
    float envelope = 0.0f;
    float gainReductionDb = 0.0f;

    float ratio = 1.0f;
    float thresholdDb = -9.0f;
    float makeupDb = 0.0f;
};
} // namespace kyro::soul
