/**
 * ComposerReadoutPanel.ts
 *
 * Live readouts for the wave-composition screen: fundamental, beat rate, active
 * partial count, and a short pedagogical caption.
 */

import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { roundSymmetric, toFixed } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { GridBox, type Node, Text, VBox } from "scenerystack/scenery";
import { Panel } from "scenerystack/sun";
import { noteNameFromFrequency } from "../../common/model/dsp/NoteUtils.js";
import { StringManager } from "../../i18n/StringManager.js";
import WaveComposerColors from "../../WaveComposerColors.js";
import { WaveComposerConstants } from "../../WaveComposerConstants.js";
import type { ComposerModel } from "../model/ComposerModel.js";

const EMPTY = "—";

export class ComposerReadoutPanel extends Panel {
  public constructor(model: ComposerModel) {
    const readout = StringManager.getInstance().getReadoutStrings();
    const composerStrings = StringManager.getInstance().getComposerScreenStrings();
    const panelStrings = StringManager.getInstance().getPanelStrings();

    // The composition's own fundamental, not the analyzed one: here the user sets
    // the partials, so the exact value is already known and follows the sliders
    // with no detector lag. A set with no common fundamental has no single pitch,
    // so the row then says what it shows instead.
    const pitchLabelProperty = new DerivedProperty(
      [
        model.commonFundamentalProperty,
        model.lowestPartialProperty,
        readout.pitchStringProperty,
        composerStrings.lowestPartialStringProperty,
      ],
      (fundamental, lowest, pitch, lowestPartial) => (fundamental === 0 && lowest > 0 ? lowestPartial : pitch),
    );
    const pitchHzProperty = new DerivedProperty(
      [model.commonFundamentalProperty, model.lowestPartialProperty],
      (fundamental, lowest) => fundamental || lowest,
    );
    const fundamentalValueProperty = new DerivedProperty(
      [pitchHzProperty, readout.hertzPatternStringProperty],
      (hz, pattern) => (hz > 0 ? StringUtils.fillIn(pattern, { value: roundSymmetric(hz) }) : EMPTY),
    );
    const noteValueProperty = new DerivedProperty([pitchHzProperty], (hz) => noteNameFromFrequency(hz) || EMPTY);
    const beatValueProperty = new DerivedProperty(
      [model.beatRateProperty, readout.hertzPatternStringProperty],
      (beatHz, pattern) => (beatHz > 0 ? StringUtils.fillIn(pattern, { value: toFixed(beatHz, 1) }) : EMPTY),
    );
    const partialCountValueProperty = new DerivedProperty([model.activePartialCountProperty], (count) => `${count}`);

    const grid = new GridBox({
      xSpacing: 16,
      ySpacing: 7,
      xAlign: "left",
      rows: [
        [label(pitchLabelProperty), value(fundamentalValueProperty)],
        [label(readout.noteStringProperty), value(noteValueProperty)],
        [label(composerStrings.beatRateStringProperty), value(beatValueProperty)],
        [label(composerStrings.activePartialsStringProperty), value(partialCountValueProperty)],
      ],
    });

    const caption = new Text(composerStrings.introStringProperty, {
      font: WaveComposerConstants.LABEL_FONT,
      fill: WaveComposerColors.textColorProperty,
      maxWidth: 220,
    });

    const content = new VBox({
      align: "left",
      spacing: 10,
      children: [
        new Text(panelStrings.measurementsStringProperty, {
          font: WaveComposerConstants.PANEL_TITLE_FONT,
          fill: WaveComposerColors.textColorProperty,
        }),
        grid,
        caption,
      ],
    });

    super(content, {
      fill: WaveComposerColors.panelBackgroundColorProperty,
      stroke: WaveComposerColors.panelBorderColorProperty,
      xMargin: WaveComposerConstants.PANEL_X_MARGIN,
      yMargin: WaveComposerConstants.PANEL_Y_MARGIN,
      cornerRadius: WaveComposerConstants.CORNER_RADIUS,
      align: "left",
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
