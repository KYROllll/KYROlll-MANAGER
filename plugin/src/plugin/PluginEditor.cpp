#include "PluginEditor.h"
#include "PluginProcessor.h"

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

    soulValue.setJustificationType (juce::Justification::centred);
    soulValue.setFont (kyro::theme::mono (39.0f, true));
    soulValue.setColour (juce::Label::textColourId, kyro::theme::cream);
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
    trimValue.setColour (juce::Label::textColourId, kyro::theme::creamSoft);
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

    updateSoulReadout();
    updateTrimReadout();
}

SoulAudioProcessorEditor::~SoulAudioProcessorEditor()
{
    trimSlider.setLookAndFeel (nullptr);
    bypassButton.setLookAndFeel (nullptr);
}

//==============================================================================
void SoulAudioProcessorEditor::updateSoulReadout()
{
    soulValue.setText (soulText (soulKnob.getValue()), juce::dontSendNotification);
}

void SoulAudioProcessorEditor::updateTrimReadout()
{
    trimValue.setText (trimText (trimSlider.getValue()), juce::dontSendNotification);
}

//==============================================================================
void SoulAudioProcessorEditor::paint (juce::Graphics& graphics)
{
    graphics.fillAll (kyro::theme::background);

    {
        // The chassis around the plate: dark iron, colder than the rusted face.
        juce::ColourGradient backdrop (juce::Colour (0xff1a1510),
                                       (float) getWidth() * 0.5f, 0.0f,
                                       kyro::theme::nearBlack, (float) getWidth() * 0.5f,
                                       (float) getHeight(), false);
        graphics.setGradientFill (backdrop);
        graphics.fillAll();
    }

    kyro::theme::paintFaceplate (graphics, plateBounds.toFloat());

    //==========================================================================
    // Masthead: flower (a separate component), wordmark and product name.
    auto header = headerBounds;
    header.removeFromTop (100);

    // The identity face, tight-tracked like the logotype and weathered into
    // the plate (see paintWornWordmark).
    kyro::theme::paintWornWordmark (graphics, "KYROlll",
                                    header.removeFromTop (32).toFloat(),
                                    30.0f, -0.052f, kyro::theme::cream);

    kyro::theme::drawTrackedText (graphics, "SOUL",
                                  header.removeFromTop (14).toFloat(),
                                  3.4f, juce::Justification::centred,
                                  kyro::theme::mono (9.0f, true), kyro::theme::oxide);

    kyro::theme::paintWornSeam (graphics,
                                headerBounds.toFloat().removeFromBottom (8.0f), 41u);

    //==========================================================================
    // Knob caption and value readout.
    kyro::theme::drawTrackedText (graphics, "SOUL",
                                  knobCaptionBounds.toFloat(),
                                  3.4f, juce::Justification::centred,
                                  kyro::theme::mono (9.5f, true),
                                  kyro::theme::brassBright);

    kyro::theme::drawTrackedText (graphics, "DRY TAKE  >  SATURATED SOUL",
                                  readoutBounds.toFloat().withTrimmedTop (48.0f),
                                  1.6f, juce::Justification::centred,
                                  kyro::theme::mono (8.0f), kyro::theme::creamDim);

    //==========================================================================
    // Footer: OUTPUT trim, BYPASS switch and the serial line.
    auto footer = footerBounds;

    kyro::theme::paintWornSeam (graphics, footer.removeFromTop (8).toFloat(), 83u);

    kyro::theme::drawTrackedText (graphics, "OUTPUT",
                                  trimCaptionBounds.toFloat(),
                                  2.2f, juce::Justification::centredLeft,
                                  kyro::theme::mono (8.0f, true),
                                  kyro::theme::creamDim);

    kyro::theme::drawTrackedText (graphics, "MODEL SM-01   //   RUSTED SERIES   //   KYROlll AUDIO",
                                  serialBounds.toFloat(),
                                  1.4f, juce::Justification::centred,
                                  kyro::theme::mono (7.0f),
                                  kyro::theme::creamDim.withAlpha (0.65f));
}

//==============================================================================
void SoulAudioProcessorEditor::resized()
{
    auto area = getLocalBounds().reduced (10);
    plateBounds = area;

    auto inner = area.reduced (26, 18);
    headerBounds = inner.removeFromTop (154);
    footerBounds = inner.removeFromBottom (76);
    readoutBounds = inner.removeFromBottom (56);

    // The badge sits at the top of the masthead.
    emblem.setBounds (headerBounds.withHeight (100).withSizeKeepingCentre (96, 96));

    knobCaptionBounds = inner.removeFromTop (16);

    const auto knobSize = juce::jmin (inner.getWidth(), inner.getHeight());
    soulKnob.setBounds (inner.withSizeKeepingCentre (knobSize, knobSize));
    soulValue.setBounds (readoutBounds.withHeight (46));

    auto footer = footerBounds;
    footer.removeFromTop (4);

    const auto trimX = footer.getX() + 4;
    const auto trimY = footer.getY() + 8;

    trimCaptionBounds = { trimX, trimY, 140, 11 };
    trimSlider.setBounds (trimX, trimY + 14, 130, 24);
    trimValue.setBounds (trimX + 136, trimY + 15, 70, 20);

    bypassButton.setBounds (footerBounds.getRight() - 126,
                            trimY + 4,
                            122, 34);

    serialBounds = footerBounds.withTrimmedTop (footerBounds.getHeight() - 15);
}
