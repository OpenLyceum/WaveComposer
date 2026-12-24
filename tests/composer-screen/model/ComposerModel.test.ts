/** What the Composer screen derives from its partials, and what a frozen display holds. */
import { BooleanProperty } from "scenerystack/axon";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SyntheticWebAudioSource } from "../../../src/common/model/audio/SyntheticWebAudioSource.js";
import { ComposePreset } from "../../../src/common/model/CompositionState.js";
import { ComposerModel } from "../../../src/composer-screen/model/ComposerModel.js";
import { WaveComposerPreferencesModel } from "../../../src/preferences/WaveComposerPreferencesModel.js";

vi.mock("scenerystack/sim", () => ({
  audioManager: { audioAndSoundEnabledProperty: new BooleanProperty(true) },
}));

let model: ComposerModel;

/** Switches on one partial per [frequency, amplitude] pair and the others off. */
function setPartials(...settings: [frequencyHz: number, amplitude: number][]): void {
  model.composition.partials.forEach((partial, index) => {
    const setting = settings[index];
    partial.enabledProperty.value = setting !== undefined;
    if (setting) {
      [partial.frequencyProperty.value, partial.amplitudeProperty.value] = setting;
    }
  });
}

function peak(samples: Float32Array): number {
  return samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
}

beforeEach(() => {
  model = new ComposerModel(new WaveComposerPreferencesModel());
});

describe("maximum frequency", () => {
  it("starts inside the range its slider offers and returns there on reset", () => {
    const initial = model.maxFrequencyProperty.value;
    expect(initial).toBe(3000);
    expect(model.maxFrequencyProperty.range.max).toBe(3000);
    model.maxFrequencyProperty.value = 1000;
    model.reset();
    expect(model.maxFrequencyProperty.value).toBe(initial);
  });
});

describe("fundamental and beats", () => {
  it("finds the missing fundamental of a 2:3 pair", () => {
    setPartials([400, 0.5], [600, 0.5]);
    expect(model.commonFundamentalProperty.value).toBe(200);
    expect(model.getFundamentalHz()).toBe(200);
    expect(model.getStandingWaveModes().map((mode) => mode.modeNumber)).toEqual([2, 3]);
  });

  it("ignores partials with zero amplitude", () => {
    setPartials([220, 0.5], [224, 0]);
    expect(model.beatRateProperty.value).toBe(0);
    expect(model.activePartialCountProperty.value).toBe(1);
    setPartials([400, 0], [600, 0.5]);
    expect(model.commonFundamentalProperty.value).toBe(600);
    setPartials([400, 0]);
    expect(model.activePartialCountProperty.value).toBe(0);
    expect(model.getFundamentalHz()).toBe(0);
  });

  it("claims no fundamental for a beating pair, only its lowest partial", () => {
    setPartials([220, 0.5], [224, 0.5]);
    expect(model.commonFundamentalProperty.value).toBe(0);
    expect(model.lowestPartialProperty.value).toBe(220);
    expect(model.getFundamentalHz()).toBe(220);
    expect(model.beatRateProperty.value).toBe(4);
    expect(model.getStandingWaveModes()).toEqual([]);
  });

  it("numbers harmonics from the lowest partial when that is the fundamental", () => {
    model.composition.presetProperty.value = ComposePreset.SQUARE_ISH;
    expect(model.commonFundamentalProperty.value).toBe(220);
    expect(model.getStandingWaveModes().map((mode) => mode.modeNumber)).toEqual([1, 3, 5, 7]);
  });
});

describe("amplitude scale", () => {
  it("covers the largest possible sum of the partials", () => {
    setPartials([220, 1], [220, 1], [220, 1], [220, 1]);
    expect(model.displayAmplitudeProperty.value).toBe(4);
    const samples = new Float32Array(1024);
    model.fillDisplayWaveform(samples);
    expect(peak(samples)).toBeGreaterThan(3.9);
    expect(peak(samples)).toBeLessThanOrEqual(4.0001);
  });

  it("stays at 1 for the presets, whose sums fit", () => {
    for (const preset of Object.values(ComposePreset)) {
      model.composition.presetProperty.value = preset;
      expect(model.displayAmplitudeProperty.value).toBe(1);
    }
  });

  it("keeps the speaker peak clear of the output limiter", () => {
    const setOutputLevel = vi.spyOn(SyntheticWebAudioSource.prototype, "setOutputLevel");
    setPartials([220, 1]);
    expect(setOutputLevel.mock.lastCall?.[0]).toBe(0.5);
    setPartials([220, 1], [440, 1], [660, 1], [880, 1]);
    expect(setOutputLevel.mock.lastCall?.[0]).toBe(0.125);
  });
});

describe("frozen display", () => {
  it("holds the waveform while playback and the sliders move on", () => {
    const time = vi.spyOn(SyntheticWebAudioSource.prototype, "playbackTimeS", "get").mockReturnValue(1.0003);
    setPartials([440, 0.5]);
    model.frameProcessedEmitter.emit();
    const drawn = new Float32Array(256);
    model.fillDisplayWaveform(drawn);

    // Playback runs on a little before the user freezes, then for as long as it likes.
    time.mockReturnValue(1.0401);
    model.isFrozenProperty.value = true;
    time.mockReturnValue(1.5);
    setPartials([500, 1], [500, 1]);
    const sum = new Float32Array(256);
    const component = new Float32Array(256);
    model.fillDisplayWaveform(sum);
    expect(sum).toEqual(drawn);
    expect(model.fillPartialWaveform(0, component)).toBe(true);
    expect(component).toEqual(drawn);
    expect(model.fillPartialWaveform(1, component)).toBe(false);
    expect(model.displayAmplitudeProperty.value).toBe(1);

    model.isFrozenProperty.value = false;
    model.fillDisplayWaveform(sum);
    expect(sum).not.toEqual(drawn);
    expect(model.displayAmplitudeProperty.value).toBe(2);
  });
});
