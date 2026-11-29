//==============================================================================
// KYROlll SOUL — dependency-free DSP tests.
//
// Build: clang++ -std=c++17 -O2 -Isrc tests/soul_engine_test.cpp \
//                   src/core/SoulEngine.cpp -o soul_engine_test
//==============================================================================

#include "core/SoulEngine.h"

#include <algorithm>
#include <cmath>
#include <iostream>
#include <string>
#include <vector>

namespace
{
constexpr double fs = 48000.0;
constexpr double twoPi = 6.28318530717958647692;

int checks = 0;
int failures = 0;

void check (bool condition, const std::string& message)
{
    ++checks;

    if (! condition)
    {
        ++failures;
        std::cerr << "FAIL: " << message << '\n';
    }
}

std::vector<float> sine (double frequency, int samples, float amplitude)
{
    std::vector<float> out (static_cast<std::size_t> (samples));

    for (int i = 0; i < samples; ++i)
        out[size_t (i)] = amplitude * float (std::sin (twoPi * frequency * double (i) / fs));

    return out;
}

std::vector<float> deterministicNoise (int samples, float amplitude, std::uint32_t seed)
{
    kyro::soul::Random random (seed);
    std::vector<float> out (static_cast<std::size_t> (samples));

    for (auto& value : out)
        value = amplitude * random.nextBipolar();

    return out;
}

double rms (const std::vector<float>& buffer, int start = 0, int count = -1)
{
    if (count < 0)
        count = int (buffer.size()) - start;

    double sum = 0.0;

    for (int i = 0; i < count; ++i)
    {
        const auto value = double (buffer[size_t (start + i)]);
        sum += value * value;
    }

    return count > 0 ? std::sqrt (sum / double (count)) : 0.0;
}

double mean (const std::vector<float>& buffer, int start = 0, int count = -1)
{
    if (count < 0)
        count = int (buffer.size()) - start;

    double sum = 0.0;

    for (int i = 0; i < count; ++i)
        sum += double (buffer[size_t (start + i)]);

    return count > 0 ? sum / double (count) : 0.0;
}

double magnitudeAt (const std::vector<float>& buffer, double frequency)
{
    const auto count = int (buffer.size());
    double real = 0.0;
    double imaginary = 0.0;

    for (int i = 0; i < count; ++i)
    {
        const auto window = 0.5 - 0.5 * std::cos (twoPi * double (i) / double (count - 1));
        const auto phase = twoPi * frequency * double (i) / fs;
        const auto value = double (buffer[size_t (i)]) * window;

        real += value * std::cos (phase);
        imaginary -= value * std::sin (phase);
    }

    return 2.0 * std::sqrt (real * real + imaginary * imaginary) / double (count);
}

/** Energy in a narrow band, so transport modulation cannot smear a single
    bin and disguise a harmonic that is really there. */
double bandMagnitude (const std::vector<float>& buffer, double centre, double halfWidth = 40.0)
{
    double sum = 0.0;

    for (double frequency = centre - halfWidth; frequency <= centre + halfWidth; frequency += 4.0)
        sum += magnitudeAt (buffer, frequency);

    return sum;
}

kyro::soul::SoulEngine makeEngine (const kyro::soul::Parameters& parameters,
                                   int channels = 2)
{
    kyro::soul::SoulEngine engine;
    engine.setParameters (parameters);
    engine.prepare (fs, 512, channels);
    return engine;
}

void runEngine (kyro::soul::SoulEngine& engine,
                std::vector<float>& left,
                std::vector<float>& right,
                int blockSize = 512)
{
    float* pointers[2] { left.data(), right.data() };
    const auto total = int (left.size());

    for (int offset = 0; offset < total; offset += blockSize)
    {
        const auto remaining = std::min (blockSize, total - offset);
        engine.process (pointers, 2, remaining);
        pointers[0] += remaining;
        pointers[1] += remaining;
    }
}

//==============================================================================
void testDryAtZero()
{
    auto inputLeft = deterministicNoise (8192, 0.4f, 12345u);
    auto inputRight = deterministicNoise (8192, 0.4f, 54321u);

    auto engine = makeEngine ({ 0.0f, 0.0f, false });

    auto left = inputLeft;
    auto right = inputRight;
    runEngine (engine, left, right);

    bool identical = true;

    for (size_t i = 0; i < left.size(); ++i)
        identical = identical && left[i] == inputLeft[i] && right[i] == inputRight[i];

    check (identical, "0% SOUL is bit-identical dry signal");
}

void testBypassIsExactlyDry()
{
    auto inputLeft = deterministicNoise (4096, 0.4f, 777u);
    auto inputRight = deterministicNoise (4096, 0.4f, 778u);

    auto engine = makeEngine ({ 100.0f, 0.0f, true });

    auto left = inputLeft;
    auto right = inputRight;
    runEngine (engine, left, right);

    bool identical = true;

    for (size_t i = 0; i < left.size(); ++i)
        identical = identical && left[i] == inputLeft[i] && right[i] == inputRight[i];

    check (identical, "bypass passes the untouched input");
}

void testOutputTrim()
{
    auto inputLeft = sine (220.0, 4096, 0.25f);
    auto inputRight = inputLeft;

    auto engine = makeEngine ({ 0.0f, 6.0f, false });
    auto left = inputLeft;
    auto right = inputRight;
    runEngine (engine, left, right);

    auto worst = 0.0;

    for (size_t i = 0; i < left.size(); ++i)
        worst = std::max (worst, std::abs (double (left[i]) - double (inputLeft[i]) * 1.9952623));

    check (worst < 1.0e-5, "output trim scales the dry signal");
}

void testHarmonics()
{
    const auto inputLeft = sine (1000.0, 8192, 0.35f);
    const auto inputRight = inputLeft;

    auto dry = inputLeft;
    auto dryRight = inputRight;
    auto dryEngine = makeEngine ({ 0.0f, 0.0f, false });
    runEngine (dryEngine, dry, dryRight);

    auto wet = inputLeft;
    auto wetRight = inputRight;
    auto soulEngine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (soulEngine, wet, wetRight);

    const auto drySecond = bandMagnitude (dry, 2000.0);
    const auto dryThird  = bandMagnitude (dry, 3000.0);
    const auto wetSecond = bandMagnitude (wet, 2000.0);
    const auto wetThird  = bandMagnitude (wet, 3000.0);

    check (drySecond < 1.0e-4 && dryThird < 1.0e-4, "clean signal has no harmonics");
    check (wetSecond > 0.010, "asymmetric tape stage adds strong even harmonics");
    check (wetThird > 0.010, "tape stage adds strong odd harmonics");
}

void testSweepGrowsMonotonically()
{
    // The knob must read as one continuous gesture: each step adds a little
    // more harmonic content, with no dead zone and no sudden jump.
    const auto input = sine (1000.0, 8192, 0.35f);
    double previous = 0.0;
    bool increasing = true;

    for (float percent : { 25.0f, 50.0f, 75.0f, 100.0f })
    {
        auto left = input;
        auto right = input;
        auto engine = makeEngine ({ percent, 0.0f, false });
        runEngine (engine, left, right);

        const auto third = bandMagnitude (left, 3000.0);
        increasing = increasing && third > previous;
        previous = third;
    }

    check (increasing, "harmonic character grows across the whole SOUL sweep");
}

void testSilenceIsExactlySilent()
{
    // There is no noise generator left anywhere in the chain: silence in is
    // silence out, at every knob position. Anything else is a hiss bed.
    for (float percent : { 0.0f, 50.0f, 100.0f })
    {
        std::vector<float> silentLeft (24000, 0.0f);
        std::vector<float> silentRight (24000, 0.0f);

        auto engine = makeEngine ({ percent, 0.0f, false });
        runEngine (engine, silentLeft, silentRight);

        auto loudest = 0.0f;

        for (auto value : silentLeft)
            loudest = std::max (loudest, std::abs (value));

        for (auto value : silentRight)
            loudest = std::max (loudest, std::abs (value));

        check (loudest == 0.0f, "silence in is exactly silence out, no noise floor");
    }
}

void testMidSettingIsTransformative()
{
    // The middle of the knob must already be a real character change, not a
    // subtle sheen: the whole point of SOUL is that 50% is worth hearing.
    const auto input = sine (1000.0, 8192, 0.35f);

    auto left = input;
    auto right = input;
    auto engine = makeEngine ({ 50.0f, 0.0f, false });
    runEngine (engine, left, right);

    check (bandMagnitude (left, 2000.0) > 0.0015, "50% carries even-order body");
    check (bandMagnitude (left, 3000.0) > 0.0030, "50% carries clear harmonic colour");
    check (bandMagnitude (left, 5000.0) < 0.0020, "50% harmonics stay musical, not fizzy");
}

void testHalfSettingIsNotHollow()
{
    // The old parallel blend combed against the transport delay; a mid setting
    // must keep its level and body instead of notching out.
    const auto input = sine (250.0, 8192, 0.25f);

    auto wet = input;
    auto wetRight = input;
    auto engine = makeEngine ({ 50.0f, 0.0f, false });
    runEngine (engine, wet, wetRight);

    const auto dryLevel = rms (input, 2000);
    const auto wetLevel = rms (wet, 2000);

    // Half travel is deliberately fuller than the dry take (the tone stack is
    // a real character change, not a sheen), but it must stay a lift, not a
    // different take's level.
    check (wetLevel > dryLevel * 1.05 && wetLevel < dryLevel * 2.3,
           "50% keeps its body, with no dry/wet comb");
}

void testToneRollOff()
{
    const auto inputLeft = sine (10000.0, 8192, 0.2f);
    const auto inputRight = inputLeft;

    auto dry = inputLeft;
    auto dryRight = inputRight;
    auto dryEngine = makeEngine ({ 0.0f, 0.0f, false });
    runEngine (dryEngine, dry, dryRight);

    auto wet = inputLeft;
    auto wetRight = inputRight;
    auto soulEngine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (soulEngine, wet, wetRight);

    const auto dryRms = rms (dry, 2000);
    const auto wetRms = rms (wet, 2000);

    check (wetRms < dryRms * 0.45, "100% SOUL rolls the top end off");
    check (wetRms > dryRms * 0.06, "roll-off stays smooth, not a brick wall");
}

void testLevelIsSane()
{
    const auto inputLeft = sine (220.0, 8192, 0.25f);
    const auto inputRight = inputLeft;

    auto wet = inputLeft;
    auto wetRight = inputRight;
    auto soulEngine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (soulEngine, wet, wetRight);

    const auto dryLevel = rms (inputLeft, 2000);
    const auto wetLevel = rms (wet, 2000);

    // The processed take is fuller in the low mids by design; it must not run
    // away, and it must not collapse.
    check (wetLevel > dryLevel * 0.7 && wetLevel < dryLevel * 2.0,
           "makeup keeps the processed level in the same room");
}

void testDcOffsetIsBlocked()
{
    // 100 Hz over exactly one second is a whole number of cycles, so the mean
    // of the input is zero and any residual really is DC.
    auto inputLeft = sine (100.0, int (fs), 0.45f);
    auto inputRight = inputLeft;

    auto wet = inputLeft;
    auto wetRight = inputRight;
    auto soulEngine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (soulEngine, wet, wetRight);

    check (std::abs (mean (wet, 4800)) < 2.0e-4, "asymmetric saturation leaves no DC offset");
}

void testNoClicksOnAutomation()
{
    const auto inputLeft = sine (220.0, int (fs * 4.0), 0.4f);
    const auto inputRight = inputLeft;

    auto left = inputLeft;
    auto right = inputRight;

    auto engine = makeEngine ({ 0.0f, 0.0f, false });

    float* pointers[2] { left.data(), right.data() };
    const int total = int (left.size());
    const int sweepStart = int (fs * 1.0);
    const int sweepEnd = int (fs * 3.0);

    for (int offset = 0; offset < total; offset += 64)
    {
        const auto count = std::min (64, total - offset);

        const auto progress = std::min (1.0, std::max (0.0, double (offset - sweepStart) / double (sweepEnd - sweepStart)));
        engine.setParameters ({ float (100.0 * progress), 0.0f, false });
        engine.process (pointers, 2, count);
    }

    double maxStep = 0.0;

    for (int i = sweepStart; i < sweepEnd; ++i)
        maxStep = std::max (maxStep, std::abs (double (left[size_t (i)]) - double (left[size_t (i - 1)])));

    // A 220 Hz sine at 0.4 already steps by ~0.0115 per sample; a zipper or a
    // coefficient pop shows up as a step many times that.
    check (maxStep < 0.05, "knob automation introduces no clicks");

    double maxStepRight = 0.0;

    for (int i = sweepStart; i < sweepEnd; ++i)
        maxStepRight = std::max (maxStepRight, std::abs (double (right[size_t (i)]) - double (right[size_t (i - 1)])));

    check (maxStepRight == maxStep, "both channels track the same automation");
}

void testStepChangeIsSmooth()
{
    const auto inputLeft = sine (330.0, int (fs * 2.0), 0.4f);
    const auto inputRight = inputLeft;

    auto left = inputLeft;
    auto right = inputRight;

    auto engine = makeEngine ({ 0.0f, 0.0f, false });

    float* pointers[2] { left.data(), right.data() };
    const int total = int (left.size());
    const int stepAt = int (fs);

    for (int offset = 0; offset < total; offset += 64)
    {
        const auto count = std::min (64, total - offset);
        engine.setParameters ({ offset >= stepAt ? 100.0f : 0.0f, 0.0f, false });
        engine.process (pointers, 2, count);
    }

    double maxStep = 0.0;

    for (int i = stepAt - 256; i < std::min (total, stepAt + 48000); ++i)
        maxStep = std::max (maxStep, std::abs (double (left[size_t (i)]) - double (left[size_t (i - 1)])));

    check (maxStep < 0.06, "a hard automation step is ramped, not switched");
}

void testBlockSizeIndependence()
{
    auto input = deterministicNoise (8192, 0.3f, 4242u);

    auto smallLeft = input;
    auto smallRight = input;
    auto largeLeft = input;
    auto largeRight = input;

    auto smallEngine = makeEngine ({ 74.0f, 0.0f, false });
    auto largeEngine = makeEngine ({ 74.0f, 0.0f, false });

    runEngine (smallEngine, smallLeft, smallRight, 1);
    runEngine (largeEngine, largeLeft, largeRight, 512);

    auto worst = 0.0;

    for (size_t i = 0; i < input.size(); ++i)
    {
        worst = std::max (worst, std::abs (double (smallLeft[i]) - double (largeLeft[i])));
        worst = std::max (worst, std::abs (double (smallRight[i]) - double (largeRight[i])));
    }

    check (worst < 1.0e-6, "output does not depend on host block size");
}

void testChannelsDoNotLeak()
{
    auto leftInput = sine (440.0, 4096, 0.3f);
    std::vector<float> rightInput (4096, 0.0f);

    auto left = leftInput;
    auto right = rightInput;
    auto engine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (engine, left, right);

    // The silent channel has nothing to carry: the left channel's audio never
    // leaks into it and no generator fills the gap.
    check (magnitudeAt (right, 440.0) < 1.0e-6, "no channel crosstalk at 100% SOUL");
    check (rms (right, 1024) == 0.0, "silent channel stays exactly silent");
}

void testSilenceStaysFinite()
{
    auto input = deterministicNoise (2048, 0.7f, 99u);
    auto left = input;
    auto right = input;

    auto engine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (engine, left, right);

    std::vector<float> silentLeft (48000, 0.0f);
    std::vector<float> silentRight (48000, 0.0f);
    runEngine (engine, silentLeft, silentRight);

    bool finite = true;

    for (auto value : silentLeft)
        finite = finite && std::isfinite (value);

    for (auto value : silentRight)
        finite = finite && std::isfinite (value);

    check (finite, "silence after a hot block stays finite");
    check (rms (silentLeft, 24000) < 1.0e-7, "engine decays to an inaudible tail");
}

void testImpulseTiming()
{
    std::vector<float> left (1024, 0.0f);
    std::vector<float> right (1024, 0.0f);
    left[0] = 1.0f;
    right[0] = 1.0f;

    auto engine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (engine, left, right);

    int peakIndex = 0;

    for (int i = 1; i < 1024; ++i)
        if (std::abs (left[size_t (i)]) > std::abs (left[size_t (peakIndex)]))
            peakIndex = i;

    check (peakIndex > 8 && peakIndex < int (fs * 0.005),
           "impulse arrives inside the transport delay, with no large latency");
}

void testAllSettingsFinite()
{
    bool allFinite = true;

    for (float soulPercent = 0.0f; soulPercent <= 100.0f; soulPercent += 12.5f)
    {
        auto input = deterministicNoise (2048, 0.9f, 1234u);
        auto left = input;
        auto right = input;

        auto engine = makeEngine ({ soulPercent, 6.0f, false });
        runEngine (engine, left, right);

        for (auto value : left)
            allFinite = allFinite && std::isfinite (value);

        for (auto value : right)
            allFinite = allFinite && std::isfinite (value);
    }

    check (allFinite, "every knob position stays finite");
}

void testWowChangesWithSoul()
{
    // A steady sine through the transport should lose a little of its exact
    // periodicity at 100% (wow/flutter) and keep it exactly at 0%.
    const auto inputLeft = sine (1000.0, 16384, 0.3f);
    const auto inputRight = inputLeft;

    auto clean = inputLeft;
    auto cleanRight = inputRight;
    auto cleanEngine = makeEngine ({ 0.0f, 0.0f, false });
    runEngine (cleanEngine, clean, cleanRight);

    auto warmed = inputLeft;
    auto warmedRight = inputRight;
    auto soulEngine = makeEngine ({ 100.0f, 0.0f, false });
    runEngine (soulEngine, warmed, warmedRight);

    auto cleanWorst = 0.0;
    auto warmedWorst = 0.0;

    for (size_t i = 2000; i < clean.size(); ++i)
    {
        cleanWorst = std::max (cleanWorst, std::abs (double (clean[i]) - double (inputLeft[i])));
        warmedWorst = std::max (warmedWorst, std::abs (double (warmed[i]) - double (inputLeft[i])));
    }

    check (cleanWorst < 1.0e-6, "0% leaves the waveform untouched");
    check (warmedWorst > 0.02, "100% has audible transport movement");
}
} // namespace

//==============================================================================
int main()
{
    testDryAtZero();
    testBypassIsExactlyDry();
    testOutputTrim();
    testHarmonics();
    testSweepGrowsMonotonically();
    testSilenceIsExactlySilent();
    testMidSettingIsTransformative();
    testHalfSettingIsNotHollow();
    testToneRollOff();
    testLevelIsSane();
    testDcOffsetIsBlocked();
    testNoClicksOnAutomation();
    testStepChangeIsSmooth();
    testBlockSizeIndependence();
    testChannelsDoNotLeak();
    testSilenceStaysFinite();
    testImpulseTiming();
    testAllSettingsFinite();
    testWowChangesWithSoul();

    std::cout << (failures == 0 ? "PASS" : "FAIL")
              << " — " << checks - failures << '/' << checks << " checks\n";

    return failures == 0 ? 0 : 1;
}
