#include "PluginEditor.h"
#include "PluginProcessor.h"
#include "ui/BrandAssets.h"

#include <cmath>

namespace
{
constexpr int editorWidth = 478;
constexpr int editorHeight = 566;

juce::String soulText (double value)
{
    return juce::String (juce::roundToInt (value)) + "%";
}

juce::String trimText (double value)
{
    const auto shown = std::abs (value) < 0.05 ? 0.0 : value;
    return juce::String::formatted ("%+.1f dB", shown);
}
} // namespace

//==============================================================================
SoulAudioProcessorEditor::SoulAudioProcessorEditor (SoulAudioProcessor& processorToShow)
    : juce::AudioProcessorEditor (&processorToShow),
      audioProcessor (processorToShow)
{
    setOpaque (true);
    setResizable (false, false);
    setSize (editorWidth, editorHeight);

    addAndMakeVisible (emblem);

    soulKnob.setTitle ("SOUL");
    addAndMakeVisible (soulKnob);

    addAndMakeVisible (scope);

    soulValue.setJustificationType (juce::Justification::centred);
    soulValue.setFont (kyro::theme::mono (38.0f, true));
    soulValue.setColour (juce::Label::textColourId, kyro::theme::white);
    soulValue.setInterceptsMouseClicks (false, false);
    addAndMakeVisible (soulValue);

    trimSlider.setSliderStyle (juce::Slider::LinearHorizontal);
    trimSlider.setTextBoxStyle (juce::Slider::NoTextBox, false, 0, 0);
    trimSlider.setDoubleClickReturnValue (true, 0.0);
    trimSlider.setLookAndFeel (&lookAndFeel);
    trimSlider.setTitle ("OUTPUT");
    trimSlider.setDescription ("Output trim, in decibels.");
    addAndMakeVisible (trimSlider);

    trimValue.setJustificationType (juce::Justification::centredLeft);
    trimValue.setFont (kyro::theme::mono (10.0f));
    trimValue.setColour (juce::Label::textColourId, kyro::theme::silver);
    trimValue.setInterceptsMouseClicks (false, false);
    addAndMakeVisible (trimValue);

    bypassButton.setClickingTogglesState (true);
    bypassButton.setLookAndFeel (&lookAndFeel);
    bypassButton.setTitle ("BYPASS");
    bypassButton.setDescription ("Passes the input through untouched.");
    addAndMakeVisible (bypassButton);

    soulAttachment = std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment> (
        audioProcessor.apvts, "soul", soulKnob);
    trimAttachment = std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment> (
        audioProcessor.apvts, "output", trimSlider);
    bypassAttachment = std::make_unique<juce::AudioProcessorValueTreeState::ButtonAttachment> (
        audioProcessor.apvts, "bypass", bypassButton);

    soulKnob.onValueChange = [this] { updateSoulReadout(); };
    trimSlider.onValueChange = [this] { updateTrimReadout(); };
    bypassButton.onStateChange = [this] { updateScopeState(); };

    updateSoulReadout();
    updateTrimReadout();

    startTimerHz (30);
}

SoulAudioProcessorEditor::~SoulAudioProcessorEditor()
{
    stopTimer();
    trimSlider.setLookAndFeel (nullptr);
    bypassButton.setLookAndFeel (nullptr);
}

//==============================================================================
void SoulAudioProcessorEditor::updateSoulReadout()
{
    soulValue.setText (soulText (soulKnob.getValue()), juce::dontSendNotification);
    updateScopeState();
}

void SoulAudioProcessorEditor::updateTrimReadout()
{
    trimValue.setText (trimText (trimSlider.getValue()), juce::dontSendNotification);
}

void SoulAudioProcessorEditor::updateScopeState()
{
    scope.setSoul (float (soulKnob.getValue()));
    scope.setBypassed (bypassButton.getToggleState());
}

//==============================================================================
void SoulAudioProcessorEditor::timerCallback()
{
    const auto now = juce::Time::getMillisecondCounterHiRes();
    const auto delta = lastTickMs > 0.0 ? (now - lastTickMs) / 1000.0 : 0.0;
    lastTickMs = now;

    // A hidden editor costs nothing: no trace, no repaint.
    if (! isShowing())
        return;

    scope.setSoul (float (soulKnob.getValue()));
    scope.setBypassed (bypassButton.getToggleState());
    scope.setAudioLevel (audioProcessor.getInputLevel());
    scope.advance (delta);

    if (scope.isAnimating())
    {
        scope.repaint();
        return;
    }

    // A still trace (dry or bypassed) only needs a repaint when its state
    // actually changes, so an idle panel draws nothing.
    const auto key = bypassButton.getToggleState() ? -1
                                                   : juce::roundToInt (soulKnob.getValue());

    if (key != lastStillKey)
    {
        lastStillKey = key;
        scope.repaint();
    }
}

//==============================================================================
void SoulAudioProcessorEditor::paint (juce::Graphics& graphics)
{
    graphics.fillAll (kyro::theme::background);

    {
        // The chassis around the plate: deep black, lifted a little at the top.
        juce::ColourGradient backdrop (juce::Colour (0xff121212),
                                       (float) getWidth() * 0.5f, 0.0f,
                                       kyro::theme::background,
                                       (float) getWidth() * 0.5f,
                                       (float) getHeight(), false);
        graphics.setGradientFill (backdrop);
        graphics.fillAll();
    }

    kyro::theme::paintPanel (graphics, plateBounds.toFloat(), kyro::theme::surface);

    //==========================================================================
    // Masthead: the flower in its technical mount, then the identity.
    auto header = headerBounds.toFloat();

    if (! emblem.getBounds().isEmpty())
        header.removeFromLeft (float (emblem.getBounds().getWidth()) + 16.0f);

    auto wordmarkRow = header.removeFromTop (30.0f);
    {
        const auto& logo = kyro::brand::wordmarkLogo();
        if (logo.isValid())
        {
            const auto scale = juce::jmin (wordmarkRow.getHeight() / (float) logo.getHeight(),
                                           wordmarkRow.getWidth() / (float) logo.getWidth());
            const auto drawWidth = (float) logo.getWidth() * scale;
            const auto drawHeight = (float) logo.getHeight() * scale;
            const juce::Rectangle<float> target (wordmarkRow.getX(),
                                                wordmarkRow.getY() + (wordmarkRow.getHeight() - drawHeight) * 0.5f,
                                                drawWidth, drawHeight);
            graphics.setImageResamplingQuality (juce::Graphics::highResamplingQuality);
            graphics.drawImage (logo, target);
        }
        else
        {
            kyro::theme::drawTrackedText (graphics, "kyrolll", wordmarkRow,
                                          -1.4f, juce::Justification::centredLeft,
                                          kyro::theme::wordmark (24.0f), kyro::theme::white);
        }
    }

    header.removeFromTop (6.0f);

    kyro::theme::drawTrackedText (graphics, "SOUL", header.removeFromTop (16.0f),
                                  4.0f, juce::Justification::centredLeft,
                                  kyro::theme::mono (11.0f, true), kyro::theme::white);

    header.removeFromTop (2.0f);

    kyro::theme::drawTrackedText (graphics, "CHARACTER PROCESSOR  //  ANALOG SOUL SERIES",
                                  header.removeFromTop (12.0f),
                                  1.1f, juce::Justification::centredLeft,
                                  kyro::theme::mono (6.5f), kyro::theme::grey);

    // A serial stamp on the right of the masthead.
    auto stamp = headerBounds.toFloat().removeFromRight (86.0f);
    kyro::theme::drawTrackedText (graphics, "MK IV", stamp.removeFromTop (14.0f),
                                  1.6f, juce::Justification::centredRight,
                                  kyro::theme::mono (7.5f, true), kyro::theme::silver);
    kyro::theme::drawTrackedText (graphics, "SM-01", stamp.removeFromTop (11.0f),
                                  1.2f, juce::Justification::centredRight,
                                  kyro::theme::mono (6.5f), kyro::theme::dim);

    kyro::theme::paintHairline (graphics, seamBounds.toFloat(), 0.14f);

    //==========================================================================
    // Control captions.
    kyro::theme::drawTrackedText (graphics, "SOUL", knobCaptionBounds.toFloat(),
                                  3.2f, juce::Justification::centredLeft,
                                  kyro::theme::mono (9.0f, true), kyro::theme::white);

    kyro::theme::drawTrackedText (graphics, "EFFECT 00-100", knobCaptionBounds.toFloat(),
                                  1.4f, juce::Justification::centredRight,
                                  kyro::theme::mono (7.0f), kyro::theme::dim);

    //==========================================================================
    // Readout block.
    kyro::theme::paintHairline (graphics,
                                readoutBounds.toFloat().withHeight (1.0f), 0.10f);

    kyro::theme::drawTrackedText (graphics, "DRY TAKE   >   SATURATED SOUL",
                                  curveCaptionBounds.toFloat(),
                                  1.5f, juce::Justification::centred,
                                  kyro::theme::mono (7.0f), kyro::theme::grey);

    //==========================================================================
    // Footer: OUTPUT trim, BYPASS switch and the serial line.
    kyro::theme::paintHairline (graphics,
                                footerBounds.toFloat().withHeight (1.0f), 0.14f);

    kyro::theme::drawTrackedText (graphics, "OUTPUT", trimCaptionBounds.toFloat(),
                                  2.2f, juce::Justification::centredLeft,
                                  kyro::theme::mono (8.0f, true),
                                  kyro::theme::silver);

    kyro::theme::drawTrackedText (graphics, "-12        0        +12",
                                  trimScaleBounds.toFloat(),
                                  0.9f, juce::Justification::centredLeft,
                                  kyro::theme::mono (6.5f), kyro::theme::dim);

    kyro::theme::drawTrackedText (graphics, "TRUE PASS-THROUGH",
                                  bypassCaptionBounds.toFloat(),
                                  1.2f, juce::Justification::centred,
                                  kyro::theme::mono (6.0f), kyro::theme::dim);

    kyro::theme::drawTrackedText (graphics,
                                  "MODEL SM-01   //   MATTE BLACK SERIES   //   kyrolll AUDIO",
                                  serialBounds.toFloat(),
                                  1.3f, juce::Justification::centred,
                                  kyro::theme::mono (6.5f),
                                  kyro::theme::dim);
}

//==============================================================================
void SoulAudioProcessorEditor::resized()
{
    auto area = getLocalBounds().reduced (10);
    plateBounds = area;

    auto inner = area.reduced (22, 18);

    headerBounds = inner.removeFromTop (76);
    seamBounds = inner.removeFromTop (14);
    knobCaptionBounds = inner.removeFromTop (16);

    footerBounds = inner.removeFromBottom (100);
    readoutBounds = inner.removeFromBottom (64);

    // The wheel and its display share one row, as a matched pair of squares.
    auto row = inner;
    const auto side = juce::jmin (row.getHeight(), (inner.getWidth() - 22) / 2);

    soulKnob.setBounds (row.removeFromLeft ((inner.getWidth() - 22) / 2)
                           .withSizeKeepingCentre (side, side));

    row.removeFromLeft (22);
    scope.setBounds (row.removeFromLeft ((inner.getWidth() - 22) / 2)
                        .withSizeKeepingCentre (side, side));

    // The emblem sits at the left of the masthead.
    emblem.setBounds (headerBounds.withWidth (60).withSizeKeepingCentre (60, 60));

    curveCaptionBounds = readoutBounds.withHeight (12);
    soulValue.setBounds (readoutBounds.withTrimmedTop (10));

    auto footer = footerBounds;
    footer.removeFromTop (10);

    const auto trimX = footer.getX();
    const auto trimY = footer.getY();

    trimCaptionBounds = { trimX, trimY, 120, 11 };
    trimSlider.setBounds (trimX, trimY + 16, 148, 22);
    trimValue.setBounds (trimX + 154, trimY + 17, 66, 20);
    trimScaleBounds = { trimX + 2, trimY + 40, 148, 10 };

    bypassButton.setBounds (footerBounds.getRight() - 122, trimY + 4, 122, 34);
    bypassCaptionBounds = { footerBounds.getRight() - 122, trimY + 42, 122, 10 };

    serialBounds = footerBounds.withTrimmedTop (footerBounds.getHeight() - 15);
}
