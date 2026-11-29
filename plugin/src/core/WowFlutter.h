#pragma once

#include "SoulTypes.h"

#include <algorithm>
#include <cmath>
#include <vector>

namespace kyro::soul
{
//==============================================================================
/**
    A short, slowly modulated transport delay that reads as tape wow and
    flutter rather than as a chorus.

    The output is the delayed signal only (a variable-speed transport, not a
    dry/delay blend), so it can never comb against the input. Both the base
    delay and the modulation depth scale with `amount`, which means:

      - at amount 0 the read head sits exactly on the write head, so the stage
        is a bit-exact pass-through and the plug-in keeps its 0 % promise;
      - as SOUL rises the transport settles to ~1.55 ms and drifts around it,
        which is what gives the take its pitch warmth.

    Cubic Hermite interpolation keeps the moving read clean, and both channels
    start on the same LFO phase so the stereo image stays locked.
*/
class WowFlutter
{
public:
    void prepare (double sampleRate) noexcept
    {
        fs = sampleRate;

        const auto wanted = int (sampleRate * 0.020) + 8;
        size = 1;
        while (size < wanted)
            size <<= 1;

        mask = size - 1;
        ring.assign (size_t (size), 0.0f);

        baseDelaySamples = float (sampleRate * 0.00155);
        maxDepthSamples = float (sampleRate * 0.00034);

        amountCoefficient = float (1.0 - std::exp (-1.0 / (sampleRate * 0.02)));

        wowIncrement     = float (2.0 * 3.14159265358979323846 * 0.48 / sampleRate);
        flutterIncrement = float (2.0 * 3.14159265358979323846 * 5.60 / sampleRate);
        driftIncrement   = float (2.0 * 3.14159265358979323846 * 0.10 / sampleRate);

        reset();
    }

    void reset() noexcept
    {
        std::fill (ring.begin(), ring.end(), 0.0f);
        writePosition = 0;
        wowPhase = 0.0f;
        flutterPhase = 1.7f;
        driftPhase = 3.1f;
        amountCurrent = amount;
    }

    void setAmount (float amount01) noexcept
    {
        amount = clamp01 (amount01);
    }

    /** Jumps the smoothed depth to the current target (used after prepare/reset). */
    void snap() noexcept { amountCurrent = amount; }

    inline float process (float input) noexcept
    {
        ring[size_t (writePosition)] = input;

        amountCurrent += (amount - amountCurrent) * amountCoefficient;

        const auto warp = 0.70f * std::sin (wowPhase)
                        + 0.18f * std::sin (driftPhase)
                        + 0.12f * std::sin (flutterPhase);

        // Both the base and the drift scale with the macro: at 0 the read head
        // is exactly where the sample was just written.
        auto delay = (baseDelaySamples + maxDepthSamples * warp) * amountCurrent;

        if (delay < 0.0f)
            delay = 0.0f;

        auto readPosition = float (writePosition) - delay;
        while (readPosition < 0.0f)
            readPosition += float (size);
        while (readPosition >= float (size))
            readPosition -= float (size);

        const auto index = int (readPosition);
        const auto fraction = readPosition - float (index);

        const auto p0 = ring[size_t ((index - 1) & mask)];
        const auto p1 = ring[size_t (index & mask)];
        const auto p2 = ring[size_t ((index + 1) & mask)];
        const auto p3 = ring[size_t ((index + 2) & mask)];

        const auto t = fraction;
        const auto t2 = t * t;
        const auto t3 = t2 * t;

        const auto output = 0.5f * ((2.0f * p1)
                                    + (-p0 + p2) * t
                                    + (2.0f * p0 - 5.0f * p1 + 4.0f * p2 - p3) * t2
                                    + (-p0 + 3.0f * p1 - 3.0f * p2 + p3) * t3);

        writePosition = (writePosition + 1) & mask;

        advance (wowPhase, wowIncrement);
        advance (flutterPhase, flutterIncrement);
        advance (driftPhase, driftIncrement);

        return output;
    }

private:
    static inline void advance (float& phase, float increment) noexcept
    {
        phase += increment;

        if (phase > 2.0f * 3.14159265358979323846f)
            phase -= 2.0f * 3.14159265358979323846f;
    }

    std::vector<float> ring;
    int size = 1;
    int mask = 0;
    int writePosition = 0;

    double fs = 48000.0;
    float baseDelaySamples = 67.0f;
    float maxDepthSamples = 29.0f;

    float amount = 0.0f;
    float amountCurrent = 0.0f;
    float amountCoefficient = 0.001f;

    float wowPhase = 0.0f;
    float flutterPhase = 1.7f;
    float driftPhase = 3.1f;
    float wowIncrement = 0.0f;
    float flutterIncrement = 0.0f;
    float driftIncrement = 0.0f;
};
} // namespace kyro::soul
