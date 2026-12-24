/**
 * ComposerModel.ts
 *
 * Dedicated wave-composition screen model. Synthesizes a user-defined sum of up to
 * four sinusoids and feeds the shared DSP pipeline for live waveform, spectrum,
 * and standing-wave displays.
 */
import { DerivedProperty, NumberProperty, Property, type TReadOnlyProperty } from "scenerystack/axon";
import { Range, roundSymmetric } from "scenerystack/dot";
import {
  type CompositionPartial,
  createComposableGenerator,
  createComposableSource,
  isPartialAudible,
} from "../../common/model/audio/ComposableFrameSource.js";
import { BaseAnalysisModel } from "../../common/model/BaseAnalysisModel.js";
import { COMPOSE_SOURCE_ID, CompositionState } from "../../common/model/CompositionState.js";
import type { HarmonicChartModel, StandingWaveMode } from "../../common/model/HarmonicChartModel.js";
import { createPipeBoundaryProperty, PipeBoundary } from "../../common/model/PipeBoundary.js";
import type { WaveComposerPreferencesModel } from "../../preferences/WaveComposerPreferencesModel.js";

const DEFAULT_MIN_FREQUENCY_HZ = 0;
const FREQUENCY_RANGE = new Range(0, 22050);

// The partials stop at 2 kHz, so this screen needs a much lower ceiling than the
// shared default for recorded sound.
const DEFAULT_MAX_FREQUENCY_HZ = 3000;
const MAX_FREQUENCY_RANGE = new Range(500, 3000);

// Two tones only produce audible beating when their frequencies are close;
// beyond ~20 Hz the percept becomes roughness / separate tones, so the readout
// would be physically misleading (an octave pair is not "beating at 220 Hz").
const MAX_BEAT_RATE_HZ = 20;

// A partial counts as the nth harmonic when f/f0 is within this fraction of n.
// Tight enough that a beats pair (e.g. 224/220 → 1.018) is not folded into one
// harmonic, loose enough for frequencies rounded to 1 Hz.
const HARMONIC_RATIO_TOLERANCE = 0.003;

// Highest harmonic the lowest partial may be when looking for a missing
// fundamental. 6 covers the simple intervals (3:2, 4:3, 5:4, 6:5) and the 4:5:6
// triad; going further would find a "fundamental" under almost any set.
const MAX_LOWEST_HARMONIC = 6;

// Largest summed amplitude sent to the speakers. The framework's output stage
// limits above -6 dB (0.5), which would reshape the wave being demonstrated.
const SPEAKER_HEADROOM = 0.5;

// Slack for floating-point sums such as 0.48 + 0.24 + 0.16 + 0.12.
const AMPLITUDE_EPSILON = 1e-6;

/** What a frozen display holds: the partials and the instant it was drawn at. */
type DisplaySnapshot = {
  readonly partials: readonly CompositionPartial[];
  readonly timeS: number;
};

/**
 * Frequency the whole set repeats at when its ratios are simple (400 + 600 Hz
 * repeats at 200 Hz, though no partial is there), or 0 when there is none.
 */
function findCommonFundamentalHz(partials: readonly CompositionPartial[]): number {
  const frequencies = partials.filter(isPartialAudible).map((partial) => partial.frequencyHz);
  if (frequencies.length === 0) {
    return 0;
  }
  const lowest = Math.min(...frequencies);
  for (let lowestHarmonic = 1; lowestHarmonic <= MAX_LOWEST_HARMONIC; lowestHarmonic++) {
    const candidate = lowest / lowestHarmonic;
    if (frequencies.every((frequency) => harmonicNumber(frequency, candidate) > 0)) {
      return candidate;
    }
  }
  return 0;
}

/** Which harmonic of `fundamentalHz` the frequency is, or 0 if it is not one. */
function harmonicNumber(frequencyHz: number, fundamentalHz: number): number {
  const ratio = frequencyHz / fundamentalHz;
  const nearest = roundSymmetric(ratio);
  return Math.abs(ratio - nearest) <= HARMONIC_RATIO_TOLERANCE * nearest ? nearest : 0;
}

function lowestAudibleHz(partials: readonly CompositionPartial[]): number {
  const frequencies = partials.filter(isPartialAudible).map((partial) => partial.frequencyHz);
  return frequencies.length > 0 ? Math.min(...frequencies) : 0;
}

/** Largest value the sum of the partials can reach. */
function amplitudeSum(partials: readonly CompositionPartial[]): number {
  return partials.filter(isPartialAudible).reduce((sum, partial) => sum + partial.amplitude, 0);
}

/** Beat rate (Hz) when exactly two close partials sound; otherwise 0. */
function findBeatRateHz(partials: readonly CompositionPartial[]): number {
  const [first, second, ...others] = partials.filter(isPartialAudible);
  if (!(first && second) || others.length > 0) {
    return 0;
  }
  const beatHz = Math.abs(second.frequencyHz - first.frequencyHz);
  // Only report a rate the ear would actually perceive as beating.
  return beatHz <= MAX_BEAT_RATE_HZ ? beatHz : 0;
}

export class ComposerModel extends BaseAnalysisModel implements HarmonicChartModel {
  public readonly minFrequencyProperty = new NumberProperty(DEFAULT_MIN_FREQUENCY_HZ, { range: FREQUENCY_RANGE });
  public readonly composition = new CompositionState();
  public readonly pipeBoundaryProperty = createPipeBoundaryProperty(PipeBoundary.STRING);

  // ── Readouts (always follow the sliders, even while the display is frozen) ──
  /** Frequency the composed wave repeats at, or 0 when the partials share no simple fundamental. */
  public readonly commonFundamentalProperty = this.deriveFromPartials(findCommonFundamentalHz);
  /** Lowest sounding partial (Hz), or 0 when all are silent. */
  public readonly lowestPartialProperty = this.deriveFromPartials(lowestAudibleHz);
  /** Beat rate (Hz) when exactly two close partials sound; otherwise 0. */
  public readonly beatRateProperty = this.deriveFromPartials(findBeatRateHz);
  /** Number of partials that sound: enabled, with a non-zero amplitude. */
  public readonly activePartialCountProperty = this.deriveFromPartials(
    (partials) => partials.filter(isPartialAudible).length,
  );

  /** What a frozen display shows, or null while it is live. */
  private readonly snapshotProperty = new Property<DisplaySnapshot | null>(null);
  /** Playback time (s) of the last frame the charts drew. */
  private lastFrameTimeS = 0;
  /**
   * Half-height of the waveform and standing-wave axes: the largest value the
   * displayed partials can sum to, rounded up so the axis holds still while a
   * slider moves.
   */
  public readonly displayAmplitudeProperty: TReadOnlyProperty<number> = DerivedProperty.deriveAny(
    [this.snapshotProperty, ...this.partialDependencies],
    () => Math.max(1, Math.ceil(amplitudeSum(this.getDisplayPartials()) - AMPLITUDE_EPSILON)),
  );

  private readonly displayGenerator = createComposableGenerator(() => this.getDisplayPartials());
  /** One single-partial generator per partial, for the oscilloscope's component traces. */
  private readonly partialGenerators = this.composition.partials.map((_partial, index) =>
    createComposableGenerator(() => this.getDisplayPartials().slice(index, index + 1)),
  );

  public constructor(analysisPreferences: WaveComposerPreferencesModel) {
    super([], analysisPreferences, {
      includeMicrophone: false,
      maxFrequencyHz: DEFAULT_MAX_FREQUENCY_HZ,
      maxFrequencyRange: MAX_FREQUENCY_RANGE,
    });
    const source = createComposableSource(
      () => this.composition.getPartials(),
      analysisPreferences.fftSizeProperty.value,
    );
    this.registerAdditionalSource(COMPOSE_SOURCE_ID, source);
    this.audioSourceProperty.value = COMPOSE_SOURCE_ID;

    // Fixed up to a sum of 1, so an amplitude slider is heard as loudness; scaled
    // down past that, as the chart axes are.
    this.deriveFromPartials((partials) => SPEAKER_HEADROOM / Math.max(1, amplitudeSum(partials))).link((level) =>
      source.setOutputLevel(level),
    );

    this.frameProcessedEmitter.addListener(() => {
      this.lastFrameTimeS = this.getSourcePlaybackTimeS(COMPOSE_SOURCE_ID);
    });
    this.isFrozenProperty.lazyLink((isFrozen) => {
      this.snapshotProperty.value = isFrozen
        ? { partials: this.composition.getPartials(), timeS: this.lastFrameTimeS }
        : null;
    });
  }

  protected override getAdditionalSourceIds(): string[] {
    return [COMPOSE_SOURCE_ID];
  }

  public override getSourceValues(): string[] {
    return [COMPOSE_SOURCE_ID];
  }

  public override reset(): void {
    super.reset();
    this.minFrequencyProperty.reset();
    this.composition.reset();
    this.pipeBoundaryProperty.reset();
    this.audioSourceProperty.value = COMPOSE_SOURCE_ID;
  }

  /** Everything the sum of the partials depends on, apart from their phases. */
  private get partialDependencies(): TReadOnlyProperty<unknown>[] {
    return this.composition.partials.flatMap((partial) => [
      partial.frequencyProperty,
      partial.amplitudeProperty,
      partial.enabledProperty,
    ]);
  }

  private deriveFromPartials(
    derivation: (partials: readonly CompositionPartial[]) => number,
  ): TReadOnlyProperty<number> {
    return DerivedProperty.deriveAny(this.partialDependencies, () => derivation(this.composition.getPartials()));
  }

  /** The partials the charts show: the live ones, or those held by a frozen display. */
  private getDisplayPartials(): readonly CompositionPartial[] {
    return this.snapshotProperty.value?.partials ?? this.composition.getPartials();
  }

  private getDisplayTimeS(): number {
    return this.snapshotProperty.value?.timeS ?? this.getSourcePlaybackTimeS(COMPOSE_SOURCE_ID);
  }

  /**
   * Frequency (Hz) the charts hang their harmonic markers on: the common
   * fundamental of the displayed partials, else the lowest of them, or 0 when
   * all are silent.
   */
  public getFundamentalHz(): number {
    const partials = this.getDisplayPartials();
    return findCommonFundamentalHz(partials) || lowestAudibleHz(partials);
  }

  /**
   * Standing-wave modes for the display strip, but only when the displayed
   * partials form a harmonic series over a common fundamental (mode number =
   * harmonic number). Other sets (beats pairs, detuned partials) return no modes:
   * a single string cannot host those partials, so drawing them as modes 1..k
   * would be physically wrong.
   */
  public getStandingWaveModes(): readonly StandingWaveMode[] {
    const partials = this.getDisplayPartials().filter(isPartialAudible);
    const fundamental = findCommonFundamentalHz(partials);
    if (fundamental <= 0) {
      return [];
    }
    const modes = partials.map((partial) => ({
      modeNumber: harmonicNumber(partial.frequencyHz, fundamental),
      amplitude: partial.amplitude,
    }));
    // Two partials on the same mode are not separate members of a series.
    return new Set(modes.map((mode) => mode.modeNumber)).size === modes.length ? modes : [];
  }

  /**
   * Fills `out` with the sum of the displayed partials. Used by the oscilloscope so
   * the displayed time window is not capped at one FFT frame.
   */
  public fillDisplayWaveform(out: Float32Array): void {
    this.displayGenerator(out, this.sampleRateProperty.value, this.getDisplayTimeS());
  }

  /**
   * Fills `out` with one partial's contribution on the same time base as
   * {@link fillDisplayWaveform}, so a component trace lines up sample-for-sample
   * with the sum drawn over it. Returns false when the partial contributes
   * nothing (off, silent, or out of range), in which case `out` is left zeroed.
   */
  public fillPartialWaveform(index: number, out: Float32Array): boolean {
    const partial = this.getDisplayPartials()[index];
    const generator = this.partialGenerators[index];
    if (!(partial && generator && isPartialAudible(partial))) {
      out.fill(0);
      return false;
    }
    generator(out, this.sampleRateProperty.value, this.getDisplayTimeS());
    return true;
  }
}
