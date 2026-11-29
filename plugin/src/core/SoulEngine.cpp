#include "SoulEngine.h"

#include <algorithm>
#include <cmath>

namespace kyro::soul
{
//==============================================================================
namespace
{
constexpr int controlIntervalSamples = 32;
}

void SoulEngine::prepare (double sampleRate, int /*maxBlockSize*/, int numChannels)
{
    fs = sampleRate > 1000.0 ? sampleRate : 48000.0;

    const auto count = std::max (1, numChannels);
    channels.assign (size_t (count), ChannelState {});

    for (int index = 0; index < count; ++index)
    {
        auto& channel = channels[size_t (index)];

        channel.wow.prepare (fs);
        channel.saturator.prepare (fs);
        channel.tone.prepare (fs);
        channel.glue.prepare (fs);

        channel.soul.prepare (fs, 0.020);
        channel.trimGain.prepare (fs, 0.015);
        channel.bypassMix.prepare (fs, 0.006);

        channel.soul.reset (soulUnit (soulTargetPercent));
        channel.trimGain.reset (dbToGain (trimTargetDb));
        channel.bypassMix.reset (bypassTarget ? 1.0f : 0.0f);

        // The targets must survive a prepare() that runs after setParameters().
        channel.soul.setTarget (soulUnit (soulTargetPercent));
        channel.trimGain.setTarget (dbToGain (trimTargetDb));
        channel.bypassMix.setTarget (bypassTarget ? 1.0f : 0.0f);

        channel.controlCounter = 0;
        updateDerived (channel, channel.soul.getCurrent());
        channel.wow.snap();
    }
}

//==============================================================================
void SoulEngine::reset()
{
    for (auto& channel : channels)
    {
        channel.wow.reset();
        channel.saturator.reset();
        channel.tone.reset();
        channel.glue.reset();

        channel.soul.reset (soulUnit (soulTargetPercent));
        channel.trimGain.reset (dbToGain (trimTargetDb));
        channel.bypassMix.reset (bypassTarget ? 1.0f : 0.0f);

        channel.soul.setTarget (soulUnit (soulTargetPercent));
        channel.trimGain.setTarget (dbToGain (trimTargetDb));
        channel.bypassMix.setTarget (bypassTarget ? 1.0f : 0.0f);

        channel.controlCounter = 0;
        updateDerived (channel, channel.soul.getCurrent());
        channel.wow.snap();
    }
}

//==============================================================================
void SoulEngine::setParameters (const Parameters& parameters) noexcept
{
    soulTargetPercent = parameters.soulPercent;
    trimTargetDb = parameters.outputTrimDb;
    bypassTarget = parameters.bypassed;

    const auto unit = soulUnit (parameters.soulPercent);
    const auto trim = dbToGain (parameters.outputTrimDb);
    const auto bypass = parameters.bypassed ? 1.0f : 0.0f;

    for (auto& channel : channels)
    {
        channel.soul.setTarget (unit);
        channel.trimGain.setTarget (trim);
        channel.bypassMix.setTarget (bypass);
    }
}

//==============================================================================
void SoulEngine::updateDerived (ChannelState& channel, float unit) noexcept
{
    const auto u = clamp01 (unit);

    // The drive reaches far into saturation: a quarter turn already thickens
    // the sample, and the top of the knob is an unmistakable transformation.
    channel.driveGain = dbToGain (21.0f * std::pow (u, 1.10f));

    // Undo the drive inside the shaper's own normalisation, then shave the
    // gain the tone stack and glue stage add: a 220 Hz tone stays near unity
    // even though the body is much fuller.
    channel.makeupGain = (1.0f / channel.driveGain) * (1.0f - 0.10f * u);

    // How much of the shaped signal replaces the clean one. The exponent puts
    // the saturation clearly into the middle of the knob, while zero still
    // means zero. The blend happens on the same (already delayed) signal, so
    // there is no comb filter here.
    channel.satAmount = std::pow (u, 0.72f);

    // Transport drift: a real tape machine's pitch wander, not a chorus. It is
    // audible as movement by half travel and unmistakable (never seasick) at
    // the top.
    channel.wow.setAmount (std::pow (u, 0.80f));

    // Even-order colour grows with the macro; at the top the saturator has a
    // clear tape asymmetry, which is where the warm second harmonic comes from.
    channel.saturator.setAsymmetry (0.16f * std::pow (u, 1.05f));

    // The glue compressor binds the harmonics into one performance.
    channel.glue.setAmount (u);

    channel.tone.configure (u);
}

//==============================================================================
void SoulEngine::process (float* const* outputChannels, int numChannels, int numSamples) noexcept
{
    const auto count = std::min (numChannels, int (channels.size()));

    if (count <= 0 || numSamples <= 0)
        return;

    for (int index = 0; index < count; ++index)
    {
        auto& channel = channels[size_t (index)];
        auto* samples = outputChannels[index];

        if (samples == nullptr)
            continue;

        for (int sample = 0; sample < numSamples; ++sample)
        {
            const auto unit = channel.soul.next();
            const auto trim = channel.trimGain.next();
            const auto bypass = channel.bypassMix.next();

            if (channel.controlCounter == 0)
                updateDerived (channel, unit);

            if (++channel.controlCounter >= controlIntervalSamples)
                channel.controlCounter = 0;

            const auto dry = samples[sample];

            // The transport delay collapses to zero at 0 %, so `pre` is the
            // input sample itself there. The saturator is blended against
            // `pre` (never against an undelayed copy), which is why the chain
            // is free of dry/wet combing at every setting.
            const auto pre = channel.wow.process (dry);
            const auto shaped = channel.saturator.process (pre * channel.driveGain)
                                * channel.makeupGain;

            auto wet = pre + (shaped - pre) * channel.satAmount;
            wet = channel.glue.process (wet);
            wet = channel.tone.process (wet);

            auto out = wet * trim;

            // Safety ceiling, faded in with the macro so 0 % stays bit-exact.
            const auto limited = softLimit (out);
            out += (limited - out) * unit;

            // Weighted sum, so bypass is the exact input sample, not a delta.
            out = out * (1.0f - bypass) + dry * bypass;

            samples[sample] = std::isfinite (out) ? out : 0.0f;
        }
    }
}
} // namespace kyro::soul
