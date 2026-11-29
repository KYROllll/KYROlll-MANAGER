#pragma once

#include "SoulTypes.h"

#include <cmath>

namespace kyro::soul
{
//==============================================================================
/**
    Tape-style asymmetric saturation with first-order antiderivative
    antialiasing (ADAA1).

    The shaper is

        g(x) = tanh(x) + asymmetry * x^2

    whose antiderivative is available in closed form, so ADAA1 can average the
    curve across the sample interval exactly. That keeps the added harmonics
    from folding back as digital grit without any oversampling latency, which
    is what a zero-latency insert needs. The x^2 term is what gives the stage
    its even-order tape colour; the DC blocker after it removes the offset that
    asymmetry produces.
*/
class TapeSaturator
{
public:
    void prepare (double sampleRate) noexcept
    {
        // ~8 Hz DC blocker: below the musical band, above any transport drift.
        dcCoefficient = float (1.0 - 2.0 * 3.14159265358979323846 * 8.0 / sampleRate);
        reset();
    }

    void reset() noexcept
    {
        previousInput = 0.0f;
        dcPreviousInput = 0.0f;
        dcPreviousOutput = 0.0f;
    }

    void setAsymmetry (float amount) noexcept
    {
        asymmetry = amount < 0.0f ? 0.0f : (amount > 0.5f ? 0.5f : amount);
    }

    /** `input` is already driven; the stage only shapes. */
    inline float process (float input) noexcept
    {
        const auto delta = input - previousInput;

        float shaped;

        if (std::fabs (delta) > 1.0e-6f)
            shaped = (antiderivative (input) - antiderivative (previousInput)) / delta;
        else
            shaped = std::tanh (0.5f * (input + previousInput))
                     + asymmetry * 0.25f * (input + previousInput) * (input + previousInput);

        previousInput = input;

        // One-pole DC blocker, so asymmetry never leaves an offset on the bus.
        const auto blocked = shaped - dcPreviousInput + dcCoefficient * dcPreviousOutput;
        dcPreviousInput = shaped;
        dcPreviousOutput = flushDenormal (blocked);

        return blocked;
    }

private:
    inline float antiderivative (float x) const noexcept
    {
        const auto a = std::fabs (x);
        // log(cosh(x)) written so it cannot overflow for large driven samples.
        const auto logCosh = a + std::log1p (std::exp (-2.0f * a)) - 0.69314718055994530942f;
        return logCosh + asymmetry * x * x * x * (1.0f / 3.0f);
    }

    float asymmetry = 0.0f;
    float previousInput = 0.0f;
    float dcCoefficient = 0.999f;
    float dcPreviousInput = 0.0f;
    float dcPreviousOutput = 0.0f;
};
} // namespace kyro::soul
