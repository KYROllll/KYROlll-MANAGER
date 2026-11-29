#pragma once

#include "Biquad.h"
#include "SoulTypes.h"

#include <cmath>

namespace kyro::soul
{
//==============================================================================
/**
    The "soul presence" curve that sits after the saturator:

      - a low shelf that adds chest and weight to the sample,
      - a 120 Hz weight lift plus a broad 330 Hz body shelf for the warm
        low-mid heft a soul record has,
      - a 1.1 kHz presence push that carries the sample forward without
        shout,
      - three stacked high shelves that roll the top down smoothly, so a
        bright loop turns dark and creamy instead of filtered.

    Every band is scaled by the SOUL macro, and an RBJ band with 0 dB gain is
    exactly unity, so at 0 % the whole stack is a bit-exact pass-through.
    Shelves were chosen over a low-pass for the top end on purpose: they are
    monotonic, never resonant, and they thicken the midrange instead of
    hollowing it out, which is what makes the setting read as "warm" rather
    than "dull".
*/
class SoulToneStack
{
public:
    void prepare (double sampleRate) noexcept
    {
        fs = sampleRate;
        reset();
        configure (0.0f);
    }

    void reset() noexcept
    {
        weight.reset();
        lowShelf.reset();
        body.reset();
        mid.reset();
        top.reset();
        air.reset();
        haze.reset();
    }

    /** True once SOUL is off zero, i.e. when the bands actually do something. */
    bool isActive() const noexcept { return active; }

    /** `unit` is 0…1 (the normalised SOUL knob). */
    void configure (float unit) noexcept
    {
        const auto u = clamp01 (unit);
        const auto nowActive = u > 0.0f;

        // A 0 dB RBJ band is unity in real arithmetic, but fused multiply-adds
        // can still land a coefficient pair one ULP apart and colour the last
        // bit. At exactly 0 % the stack is therefore skipped outright, which is
        // what keeps the "bit-identical dry" promise true on every compiler.
        if (nowActive != active)
        {
            reset();
            active = nowActive;
        }

        weight.setLowShelf (fs, 120.0, 5.6 * u, 0.72);
        lowShelf.setLowShelf (fs, 70.0, 3.2 * u, 0.80);
        body.setPeaking (fs, 330.0, 6.0 * u, 0.90);
        mid.setPeaking (fs, 1100.0, 3.4 * u, 0.72);
        top.setHighShelf (fs, 3600.0, -8.5 * u, 0.74);
        air.setHighShelf (fs, 8000.0, -6.0 * u, 0.70);
        haze.setHighShelf (fs, 14000.0, -4.0 * u, 0.66);
    }

    inline float process (float input) noexcept
    {
        if (! active)
            return input;

        auto sample = weight.process (input);
        sample = lowShelf.process (sample);
        sample = body.process (sample);
        sample = mid.process (sample);
        sample = top.process (sample);
        sample = air.process (sample);
        return haze.process (sample);
    }

private:
    double fs = 48000.0;
    Biquad weight;
    Biquad lowShelf;
    Biquad body;
    Biquad mid;
    Biquad top;
    Biquad air;
    Biquad haze;
    bool active = false;
};
} // namespace kyro::soul
