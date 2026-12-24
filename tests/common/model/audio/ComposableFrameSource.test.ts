import { describe, expect, it } from "vitest";
import {
  type CompositionPartial,
  createComposableGenerator,
  createSmoothComposableGenerator,
} from "../../../../src/common/model/audio/ComposableFrameSource.js";

describe("createComposableGenerator", () => {
  it("sums enabled partials", () => {
    const sampleRate = 44100;
    const length = 128;
    const out = new Float32Array(length);
    const generate = createComposableGenerator(() => [
      { frequencyHz: 100, amplitude: 0.5, phaseRad: 0, enabled: true },
      { frequencyHz: 200, amplitude: 0.25, phaseRad: 0, enabled: true },
      { frequencyHz: 300, amplitude: 1, phaseRad: 0, enabled: false },
    ]);
    generate(out, sampleRate, 0);

    let max = 0;
    for (let i = 0; i < length; i++) {
      max = Math.max(max, Math.abs(out[i] ?? 0));
    }
    expect(max).toBeGreaterThan(0.5);
    expect(max).toBeLessThanOrEqual(0.76);
  });

  it("cancels when opposite phase partials share a frequency", () => {
    const sampleRate = 44100;
    const length = 256;
    const out = new Float32Array(length);
    const generate = createComposableGenerator(() => [
      { frequencyHz: 220, amplitude: 0.5, phaseRad: 0, enabled: true },
      { frequencyHz: 220, amplitude: 0.5, phaseRad: Math.PI, enabled: true },
    ]);
    generate(out, sampleRate, 0);

    let max = 0;
    for (let i = 0; i < length; i++) {
      max = Math.max(max, Math.abs(out[i] ?? 0));
    }
    expect(max).toBeLessThan(0.02);
  });
});

describe("createSmoothComposableGenerator", () => {
  const SAMPLE_RATE = 48000;
  const BLOCK = 2048;

  /** Renders consecutive blocks from t = 0, applying `edit` once before block `editBlock`. */
  function render(partials: CompositionPartial[], blocks: number, editBlock: number, edit: () => void): Float32Array {
    const generate = createSmoothComposableGenerator(() => partials);
    const all = new Float32Array(blocks * BLOCK);
    for (let block = 0; block < blocks; block++) {
      if (block === editBlock) {
        edit();
      }
      generate(all.subarray(block * BLOCK, (block + 1) * BLOCK), SAMPLE_RATE, (block * BLOCK) / SAMPLE_RATE);
    }
    return all;
  }

  function largestStep(samples: Float32Array): number {
    let largest = 0;
    for (let i = 1; i < samples.length; i++) {
      largest = Math.max(largest, Math.abs((samples[i] ?? 0) - (samples[i - 1] ?? 0)));
    }
    return largest;
  }

  const tone = (frequencyHz: number, amplitude = 0.5, phaseRad = 0, enabled = true): CompositionPartial => ({
    frequencyHz,
    amplitude,
    phaseRad,
    enabled,
  });
  /** Steepest step a steady sine takes, with room for the settling after an edit. */
  const stepLimit = (frequencyHz: number, amplitude: number) =>
    1.1 * amplitude * ((2 * Math.PI * frequencyHz) / SAMPLE_RATE);

  it("does not jump when the frequency changes long after the start", () => {
    // 33 s in, 2πft moves by many turns for a 1 Hz change.
    const partials = [tone(440)];
    const samples = render(partials, 780, 770, () => {
      partials[0] = tone(441);
    });
    expect(largestStep(samples)).toBeLessThan(stepLimit(441, 0.5));
  });

  it("fades amplitude and on/off changes instead of stepping", () => {
    const partials = [tone(100, 1, Math.PI / 2)];
    const samples = render(partials, 6, 3, () => {
      partials[0] = tone(100, 1, Math.PI / 2, false);
    });
    expect(largestStep(samples)).toBeLessThan(0.02);
    expect(Math.abs(samples.at(-1) ?? 1)).toBeLessThan(1e-4);
  });

  it("settles back to the relative phases that were set", () => {
    // Free-running oscillators would keep whatever phase the 224 Hz tone had drifted to.
    const partials = [tone(220), tone(224)];
    const samples = render(partials, 40, 5, () => {
      partials[1] = tone(220, 0.5, Math.PI);
    });
    const tail = samples.subarray(-BLOCK);
    expect(tail.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0)).toBeLessThan(1e-3);
  });

  it("matches the display signal when nothing is edited", () => {
    const partials = [tone(220, 0.4), tone(330, 0.3, 1)];
    const samples = render(partials, 20, -1, () => undefined);
    const expected = new Float32Array(BLOCK);
    createComposableGenerator(() => partials)(expected, SAMPLE_RATE, (19 * BLOCK) / SAMPLE_RATE);
    for (let i = 0; i < BLOCK; i += 97) {
      expect(samples[19 * BLOCK + i]).toBeCloseTo(expected[i] ?? 0, 5);
    }
  });
});
