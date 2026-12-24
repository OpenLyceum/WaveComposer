/**
 * VoiceQualityReadout.ts
 *
 * Compact panel for the Voice screen: a voiced/unvoiced indicator plus the
 * pitch, note, and the two voice-quality metrics (HNR and CPP). Values bind to
 * the screen model via DerivedProperties.
 */

import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { roundSymmetric, toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { Circle, type Color, GridBox, HBox, type Node, Text, VBox } from "scenerystack/scenery";
import { Panel } from "scenerystack/sun";
import { StringManager } from "../../i18n/StringManager.js";
import WaveComposerColors from "../../WaveComposerColors.js";
import { WaveComposerConstants } from "../../WaveComposerConstants.js";
import type { VoiceModel } from "../model/VoiceModel.js";

const EMPTY = "—";

export class VoiceQualityReadout extends Panel {
  public constructor(model: VoiceModel) {
    const readout = StringManager.getInstance().getReadoutStrings();
    const panelStrings = StringManager.getInstance().getPanelStrings();

    const voicedFillProperty = new DerivedProperty(
      [model.isVoicedProperty, WaveComposerColors.voicedColorProperty, WaveComposerColors.unvoicedColorProperty],
      (voiced, on, off): Color => (voiced ? on : off),
    );
    const voicedTextProperty = new DerivedProperty(
      [model.isVoicedProperty, readout.voicedStringProperty, readout.unvoicedStringProperty],
      (voiced, on, off) => (voiced ? on : off),
    );
    const indicator = new HBox({
      spacing: 6,
      children: [
        new Circle(7, { fill: voicedFillProperty }),
        new Text(voicedTextProperty, {
          font: WaveComposerConstants.LABEL_FONT,
          fill: WaveComposerColors.textColorProperty,
        }),
      ],
    });

    const formatCents = (cents: number): string => `${cents >= 0 ? "+" : ""}${cents}`;
    const db = (n: number, valid: boolean, pattern: string): string =>
      valid ? StringUtils.fillIn(pattern, { value: toFixed(n, 1) }) : EMPTY;
    // Pitch and note read the model's slow readout pitch: the per-frame estimate
    // changes faster than the numbers can be read. Cents deviation stays here -
    // singing on pitch is the point of this screen - and rides the same clock.
    const pitchValueProperty = new DerivedProperty(
      [model.stableF0Property, readout.hertzPatternStringProperty],
      (f0, pattern) => (f0 > 0 ? StringUtils.fillIn(pattern, { value: roundSymmetric(f0) }) : EMPTY),
    );
    const noteValueProperty = new DerivedProperty(
      [model.stableF0Property, model.noteNameProperty, model.centsProperty, readout.noteCentsPatternStringProperty],
      (f0, note, cents, pattern) =>
        f0 > 0 && note ? StringUtils.fillIn(pattern, { note, cents: formatCents(cents) }) : EMPTY,
    );
    const hnrValueProperty = new DerivedProperty(
      [model.hnrProperty, model.isVoicedProperty, readout.decibelPatternStringProperty],
      db,
    );
    const cppValueProperty = new DerivedProperty(
      [model.cppProperty, model.isVoicedProperty, readout.decibelPatternStringProperty],
      db,
    );

    // The same measurements as one sentence for screen readers, which cannot see the grid.
    const a11y = StringManager.getInstance().getA11yStrings().voice;
    const descriptionProperty = DerivedProperty.deriveAny(
      [
        model.isVoicedProperty,
        model.stableF0Property,
        model.noteNameProperty,
        model.centsProperty,
        model.hnrProperty,
        model.cppProperty,
        a11y.voiceQualityStringProperty,
        a11y.voiceQualityUnvoicedStringProperty,
      ],
      () =>
        model.isVoicedProperty.value && model.stableF0Property.value > 0
          ? StringUtils.fillIn(a11y.voiceQualityStringProperty.value, {
              f0: roundSymmetric(model.stableF0Property.value),
              note: model.noteNameProperty.value,
              cents: formatCents(model.centsProperty.value),
              hnr: toFixed(model.hnrProperty.value, 1),
              cpp: toFixed(model.cppProperty.value, 1),
            })
          : a11y.voiceQualityUnvoicedStringProperty.value,
    );

    const grid = new GridBox({
      xSpacing: 16,
      ySpacing: 7,
      xAlign: "left",
      rows: [
        [label(readout.pitchStringProperty), value(pitchValueProperty)],
        [label(readout.noteStringProperty), value(noteValueProperty)],
        [label(readout.hnrStringProperty), value(hnrValueProperty)],
        [label(readout.cppStringProperty), value(cppValueProperty)],
      ],
    });

    const content = new VBox({
      align: "left",
      spacing: 10,
      children: [
        new Text(panelStrings.voiceQualityStringProperty, {
          font: WaveComposerConstants.PANEL_TITLE_FONT,
          fill: WaveComposerColors.textColorProperty,
        }),
        indicator,
        grid,
      ],
    });

    super(content, {
      fill: WaveComposerColors.panelBackgroundColorProperty,
      stroke: WaveComposerColors.panelBorderColorProperty,
      xMargin: WaveComposerConstants.PANEL_X_MARGIN,
      yMargin: WaveComposerConstants.PANEL_Y_MARGIN,
      cornerRadius: WaveComposerConstants.CORNER_RADIUS,
      align: "left",
      accessibleParagraph: descriptionProperty,
    });
  }
}

function label(stringProperty: TReadOnlyProperty<string>): Node {
  return new Text(stringProperty, {
    font: WaveComposerConstants.READOUT_LABEL_FONT,
    fill: WaveComposerColors.textColorProperty,
  });
}

function value(stringProperty: TReadOnlyProperty<string>): Node {
  return new Text(stringProperty, {
    font: WaveComposerConstants.READOUT_VALUE_FONT,
    fill: WaveComposerColors.accentColorProperty,
  });
}
