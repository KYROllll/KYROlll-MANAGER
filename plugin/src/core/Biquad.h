#pragma once

#include "SoulTypes.h"

#include <cmath>

namespace kyro::soul
{
//==============================================================================
/**
    A single transposed-direct-form-II biquad with RBJ cookbook designs.

    Coefficient setters never touch the state, so a filter can be re-designed
    mid-stream (as the SOUL macro moves) without producing a discontinuity in
    the delay memory. Only reset() clears the state.
*/
class Biquad
{
public:
    void reset() noexcept
    {
        z1 = 0.0f;
        z2 = 0.0f;
    }

    void setLowpass (double sampleRate, double cutoffHz, double q) noexcept
    {
        const auto w0 = omega (sampleRate, cutoffHz);
        const auto cosW = std::cos (w0);
        const auto alpha = std::sin (w0) / (2.0 * q);

        assign ((1.0 - cosW) * 0.5,
                (1.0 - cosW),
                (1.0 - cosW) * 0.5,
                1.0 + alpha,
                -2.0 * cosW,
                1.0 - alpha);
    }

    void setHighpass (double sampleRate, double cutoffHz, double q) noexcept
    {
        const auto w0 = omega (sampleRate, cutoffHz);
        const auto cosW = std::cos (w0);
        const auto alpha = std::sin (w0) / (2.0 * q);

        assign ((1.0 + cosW) * 0.5,
                -(1.0 + cosW),
                (1.0 + cosW) * 0.5,
                1.0 + alpha,
                -2.0 * cosW,
                1.0 - alpha);
    }

    void setPeaking (double sampleRate, double cutoffHz, double gainDb, double q) noexcept
    {
        const auto w0 = omega (sampleRate, cutoffHz);
        const auto cosW = std::cos (w0);
        const auto alpha = std::sin (w0) / (2.0 * q);
        const auto a = std::pow (10.0, gainDb / 40.0);

        assign (1.0 + alpha * a,
                -2.0 * cosW,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cosW,
                1.0 - alpha / a);
    }

    void setLowShelf (double sampleRate, double cutoffHz, double gainDb, double slope) noexcept
    {
        const auto w0 = omega (sampleRate, cutoffHz);
        const auto cosW = std::cos (w0);
        const auto a = std::pow (10.0, gainDb / 40.0);
        const auto alpha = std::sin (w0) * 0.5 * std::sqrt ((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0);
        const auto twoSqrtAAlpha = 2.0 * std::sqrt (a) * alpha;

        assign (a * ((a + 1.0) - (a - 1.0) * cosW + twoSqrtAAlpha),
                2.0 * a * ((a - 1.0) - (a + 1.0) * cosW),
                a * ((a + 1.0) - (a - 1.0) * cosW - twoSqrtAAlpha),
                (a + 1.0) + (a - 1.0) * cosW + twoSqrtAAlpha,
                -2.0 * ((a - 1.0) + (a + 1.0) * cosW),
                (a + 1.0) + (a - 1.0) * cosW - twoSqrtAAlpha);
    }

    void setHighShelf (double sampleRate, double cutoffHz, double gainDb, double slope) noexcept
    {
        const auto w0 = omega (sampleRate, cutoffHz);
        const auto cosW = std::cos (w0);
        const auto a = std::pow (10.0, gainDb / 40.0);
        const auto alpha = std::sin (w0) * 0.5 * std::sqrt ((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0);
        const auto twoSqrtAAlpha = 2.0 * std::sqrt (a) * alpha;

        assign (a * ((a + 1.0) + (a - 1.0) * cosW + twoSqrtAAlpha),
                -2.0 * a * ((a - 1.0) + (a + 1.0) * cosW),
                a * ((a + 1.0) + (a - 1.0) * cosW - twoSqrtAAlpha),
                (a + 1.0) - (a - 1.0) * cosW + twoSqrtAAlpha,
                2.0 * ((a - 1.0) - (a + 1.0) * cosW),
                (a + 1.0) - (a - 1.0) * cosW - twoSqrtAAlpha);
    }

    inline float process (float input) noexcept
    {
        const auto output = b0 * input + z1;
        z1 = b1 * input - a1 * output + z2;
        z2 = b2 * input - a2 * output;

        z1 = flushDenormal (z1);
        z2 = flushDenormal (z2);

        return output;
    }

private:
    static double omega (double sampleRate, double cutoffHz) noexcept
    {
        const auto nyquist = sampleRate * 0.5;
        const auto bounded = cutoffHz < 10.0 ? 10.0 : (cutoffHz > nyquist * 0.98 ? nyquist * 0.98 : cutoffHz);
        return 2.0 * 3.14159265358979323846 * bounded / sampleRate;
    }

    void assign (double nb0, double nb1, double nb2,
                 double na0, double na1, double na2) noexcept
    {
        b0 = float (nb0 / na0);
        b1 = float (nb1 / na0);
        b2 = float (nb2 / na0);
        a1 = float (na1 / na0);
        a2 = float (na2 / na0);
    }

    float b0 = 1.0f, b1 = 0.0f, b2 = 0.0f, a1 = 0.0f, a2 = 0.0f;
    float z1 = 0.0f, z2 = 0.0f;
};
} // namespace kyro::soul
