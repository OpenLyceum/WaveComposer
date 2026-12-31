/**
 * ComposableFrameSource.ts
 *
 * Multi-sine wave composition: sums enabled partials with independent frequency,
 * amplitude, and phase. The absolute start time supplied by SyntheticWebAudioSource
 * fixes every partial's phase, so their relative phases are exactly the ones set.
 *
 * Two generators share that definition. The display one evaluates it directly. The
 * audio one also stays free of jumps while a slider moves.
 */
import { roundSymmetric } from "scenerystack/dot";
import type { PresetGenerator } from "./PresetGenerator.js";
import { SyntheticWebAudioSource } from "./SyntheticWebAudioSource.js";

/** One sinusoidal partial in the composition. */
export type CompositionPartial = {
  readonly frequencyHz: number;
  readonly amplitude: number;
  readonly phaseRad: number;
  readonly enabled: boolean;
};

const MAX_PARTIALS = 4;
const TWO_PI = 2 * Math.PI;

/** Time constant (s) with which an audible partial's amplitude follows its setting. */
const AMPLITUDE_TIME_CONSTANT_S = 0.005;
/**
 * Time constant (s) with which a partial returns to its nominal phase after an
 * edit. The return is a brief detuning of at most 1/(2τ) = 10 Hz.
 */
const PHASE_TIME_CONSTANT_S = 0.05;
/** Amplitude below which a fading partial counts as silent and is dropped. */
const SILENT_AMPLITUDE = 1e-5;

export function isPartialAudible(partial: CompositionPartial): boolean {
  return partial.enabled && partial.amplitude > 0 && partial.frequencyHz > 0;
}

/**
 * Builds the display generator: the sum of the audible partials, each at phase
 * φ + 2πft. A function of time alone, so any window can be redrawn at will.
 */
export function createComposableGenerator(getPartials: () => readonly CompositionPartial[]): PresetGenerator {
  return (out, sampleRate, timeS) => {
    out.fill(0);
    const partials = getPartials();
    for (const partial of partials) {
      if (!isPartialAudible(partial)) {
        continue;
      }
      const omega = (TWO_PI * partial.frequencyHz) / sampleRate;
      const phase0 = partial.phaseRad + TWO_PI * partial.frequencyHz * timeS;
      for (let i = 0; i < out.length; i++) {
        out[i] = (out[i] ?? 0) + partial.amplitude * Math.sin(omega * i + phase0);
      }
    }
  };
}

/** Equivalent angle in [-π, π]. */
function wrapPhase(phaseRad: number): number {
  return phaseRad - TWO_PI * roundSymmetric(phaseRad / TWO_PI);
}

/** Where one sounding partial had got to at the end of the previous block. */
type Voice = { phaseRad: number; amplitude: number };

/**
 * Builds the audio generator. Its steady state is {@link createComposableGenerator}'s
 * signal, but edits do not jump: 2πft moves by 2πΔf·t when f does, an arbitrary
 * phase step (an audible click) once t is large. So each partial carries on from
 * the phase it had reached and then settles onto the nominal one. Settling matters:
 * free-running oscillators would lose the relative phases that phase cancellation
 * and the square/triangle series depend on.
 * @internal Exported for unit tests; not part of the application API.
 */
export function createSmoothComposableGenerator(getPartials: () => readonly CompositionPartial[]): PresetGenerator {
  let voices: (Voice | undefined)[] = [];
  return (out, sampleRate, timeS) => {
    out.fill(0);
    const isStart = timeS === 0;
    if (isStart) {
      voices = [];
    }
    const amplitudeDecay = Math.exp(-1 / (AMPLITUDE_TIME_CONSTANT_S * sampleRate));
    const phaseDecay = Math.exp(-1 / (PHASE_TIME_CONSTANT_S * sampleRate));
    getPartials().forEach((partial, index) => {
      const target = isPartialAudible(partial) ? partial.amplitude : 0;
      const nominalPhase = partial.phaseRad + TWO_PI * partial.frequencyHz * timeS;
      const voice = voices[index] ?? { phaseRad: nominalPhase, amplitude: isStart ? target : 0 };
      if (target === 0 && voice.amplitude < SILENT_AMPLITUDE) {
        voices[index] = undefined;
        return;
      }
      const omega = (TWO_PI * partial.frequencyHz) / sampleRate;
      // Both offsets from the settings decay to zero, the phase one the short way round.
      let phaseOffset = wrapPhase(voice.phaseRad - nominalPhase);
      let amplitudeOffset = voice.amplitude - target;
      for (let i = 0; i < out.length; i++) {
        out[i] = (out[i] ?? 0) + (target + amplitudeOffset) * Math.sin(nominalPhase + omega * i + phaseOffset);
        phaseOffset *= phaseDecay;
        amplitudeOffset *= amplitudeDecay;
      }
      voices[index] = {
        phaseRad: nominalPhase + omega * out.length + phaseOffset,
        amplitude: target + amplitudeOffset,
      };
    });
  };
}

/** Web Audio source for the interactive compose lab. */
export function createComposableSource(
  getPartials: () => readonly CompositionPartial[],
  fftSize: number,
): SyntheticWebAudioSource {
  return new SyntheticWebAudioSource(createSmoothComposableGenerator(getPartials), fftSize);
}

export const CompositionConstants = {
  MAX_PARTIALS,
} as const;
