/**
 * WaveComposerScreenSummaryContent.ts
 *
 * Accessible screen summary (SceneryStack Interactive Description) shared by all
 * three Wave Composer screens. Each screen supplies its static region strings and
 * a model-derived `currentDetailsProperty` so the summary stays live as the user
 * adjusts partials, sources, or analysis state.
 *
 * Follows the OpenLyceum accessibility convention; see the canonical
 * SceneryStackTemplate/src/sim-screen/view/SimScreenSummaryContent.ts.
 */
import { DerivedProperty, type TReadOnlyProperty } from "scenerystack/axon";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { StringManager } from "../../i18n/StringManager.js";
import { AudioSource, type BaseAnalysisModel } from "../model/BaseAnalysisModel.js";

interface ScreenSummaryStrings {
  readonly playAreaStringProperty: TReadOnlyProperty<string>;
  readonly controlAreaStringProperty: TReadOnlyProperty<string>;
  readonly interactionHintStringProperty: TReadOnlyProperty<string>;
}

type DisposableStringProperty = TReadOnlyProperty<string> & { dispose(): void };

/** Reactive localized display state ("running" / "frozen") for screen summaries. */
export function createDisplayStateProperty(model: BaseAnalysisModel): DisposableStringProperty {
  const displayState = StringManager.getInstance().getA11yStrings().common.displayState;
  return new DerivedProperty(
    [model.isFrozenProperty, displayState.runningStringProperty, displayState.frozenStringProperty],
    (isFrozen, running, frozen) => (isFrozen ? frozen : running),
  );
}

/** Reactive localized label for the screen's currently selected audio source. */
export function createSourceNameProperty(model: BaseAnalysisModel): DisposableStringProperty {
  const instrumentStrings = StringManager.getInstance().getPresetStrings();
  const voiceStrings = StringManager.getInstance().getVoicePresetStrings();
  const nameByPresetId = new Map<string, TReadOnlyProperty<string>>(
    model.presetCatalog.map((entry) => [
      entry.id,
      entry.stringGroup === "voicePresets"
        ? voiceStrings[`${entry.nameKey}StringProperty`]
        : instrumentStrings[`${entry.nameKey}StringProperty`],
    ]),
  );
  return DerivedProperty.deriveAny(
    [
      model.audioSourceProperty,
      model.recordings.lengthProperty,
      instrumentStrings.microphoneStringProperty,
      instrumentStrings.recordingPatternStringProperty,
      ...nameByPresetId.values(),
    ],
    () => {
      const value = model.audioSourceProperty.value;
      if (value === AudioSource.MICROPHONE) {
        return instrumentStrings.microphoneStringProperty.value;
      }
      const preset = nameByPresetId.get(value);
      if (preset) {
        return preset.value;
      }
      const index = model.getRecording(value)?.index ?? 0;
      return StringUtils.fillIn(instrumentStrings.recordingPatternStringProperty.value, { index });
    },
  );
}

export class WaveComposerScreenSummaryContent extends ScreenSummaryContent {
  public constructor(
    screenSummary: ScreenSummaryStrings,
    currentDetailsProperty: TReadOnlyProperty<string>,
    ownedDisposables: readonly { dispose(): void }[] = [],
  ) {
    super({
      playAreaContent: screenSummary.playAreaStringProperty,
      controlAreaContent: screenSummary.controlAreaStringProperty,
      currentDetailsContent: currentDetailsProperty,
      interactionHintContent: screenSummary.interactionHintStringProperty,
    });
    if (ownedDisposables.length > 0) {
      this.disposeEmitter.addListener(() => {
        for (const disposable of ownedDisposables) {
          disposable.dispose();
        }
      });
    }
  }
}
