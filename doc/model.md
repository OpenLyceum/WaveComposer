# Wave Composer — Model

This document describes the signal processing behind the simulation for educators. Developers
should read [implementation-notes.md](./implementation-notes.md).

## Overview

Wave Composer is a real-time **sound-analysis** simulation in the spirit of voice-spectrography
tools such as VoceVista. Its "physics" is a **digital signal processing (DSP) pipeline**: each
animation frame, the latest N audio samples are transformed into the frequency-domain and acoustic
representations that musicians and speech scientists use. There is no Newtonian mechanics; the
model is the analysis chain.

Three screens share the same per-frame pipeline but expose different views:

| Screen | Signal | What students see and do |
|---|---|---|
| **Composer** | synthesized from four sinusoids | build a tone partial by partial; beats, phase cancellation, square/sawtooth series; harmonic markers and the matching string or pipe mode shapes |
| **Analyzer** | microphone or instrument recordings | live spectrogram, spectrum with harmonic and allowed-harmonic overlays, waveform; linear or octave (log) frequency axes |
| **Voice & Vowels** | microphone or vowel/voice recordings | F1×F2 vowel plot, cepstrum, source–filter diagram, voice-quality readouts |

The Analyzer and Voice & Vowels screens default to the **microphone**, but capture starts only
when the student presses Start. Bundled recordings (listed in `CREDITS.md`) and synthesized
fallbacks allow classroom use without a microphone.

Key ideas:

- A periodic sound repeats in time; its **spectrum** shows which frequencies are present.
- **Windowing** before the FFT reduces spectral leakage from analysing a finite chunk.
- **LPC** fits a smooth envelope whose peaks approximate **formants** (vocal-tract resonances).
- The **cepstrum** separates the **source** (pitch periodicity) from the **filter** (formants).
- Adding sinusoids on the Composer screen shows **superposition** in time and in frequency.

## Quantities and units

| Quantity | Symbol | Units | Range / default |
|---|---|---|---|
| Sample rate | f_s | Hz | from the Web Audio context (typically 44.1 or 48 kHz) |
| Frame (FFT) size | N | samples | 1024 / 2048 / 4096, default 2048; bin width Δf = f_s/N |
| Spectrum level | — | dB | displayed −100 to 0 dB (spectrogram −90 to −20 dB) |
| Fundamental (pitch) | f₀ | Hz | YIN search 60–800 Hz (Composer, Voice); 60–5000 Hz (Analyzer) |
| Formants | F1…F5 | Hz | LPC envelope peaks above 90 Hz, at most 5 |
| LPC order | p | — | 8–16, default 12 |
| Quefrency | τ | ms | cepstrum axis 1–20 ms; a peak at τ means f₀ ≈ 1/τ |
| HNR, CPP | — | dB | harmonics-to-noise ratio; cepstral peak prominence |
| Composer partial | f, A, φ | Hz, —, rad | f 50–2000 Hz, A 0–1, φ 0–2π |
| Vowel plot | F1, F2 | Hz | F1 axis 200–1000 Hz, F2 axis 600–2800 Hz (both inverted, as on an IPA chart) |

## The analysis pipeline

**Frame acquisition.** The active source (microphone, a bundled recording, a user recording, or
the Composer's synthesizer) supplies its latest N samples each frame. Successive frames overlap
whenever N/f_s is longer than a display frame (about 43 ms at N = 2048, 48 kHz).

**Window and FFT.** Each frame is multiplied by a Hann (default), Hamming or Blackman window and
transformed with an in-place FFT to a power spectrum in dB:

```
X[k] = FFT{ w[n] · x[n] }
P[k] = 10 log₁₀ |X[k]|²
```

Bin k is the frequency f = k·f_s/N. The spectrogram stacks successive P[k] with a user-selected
colormap (viridis, inferno, magma or greyscale). Its scroll speed is 0.5–4 columns per analysed
frame (default 1), and its rows map to frequency linearly or by octave.

**Pitch (YIN).** The YIN cumulative-mean-normalized difference function (threshold 0.15) estimates
f₀ and a confidence 1 − aperiodicity; frames quieter than an RMS of 10⁻⁴ are silent. A tone above
the search band also repeats at two or three times its period, so a period inside the band is
dropped when half or a third of it, outside the band, fits about as well. A frame is
**voiced** when the confidence exceeds 0.5 and f₀ > 0. The Analyzer raises the search ceiling to
5 kHz because whistles and piccolo notes sit well above the voice band.

**Stabilized pitch.** Everything a learner *reads* (the numeric pitch and note, harmonic markers,
mode numbers, allowed-harmonic bands) uses the median f₀ of the last 0.4 s, republished 8 times a
second. A new value replaces the shown one only when it is more than 40 cents away and stays there
for two updates, so a real note change shows up in about a third of a second. Without this, a single
frame that locked onto a harmonic would renumber every mode label, since mode numbers are the
ordinals of the multiples of f₀. Displays that follow the signal frame by frame (spectrum,
spectrogram, cepstrum) use the raw estimate.

**LPC formants.** The formant branch applies pre-emphasis (200 Hz corner), a confined-Gaussian
window (α = 2.5), decimation to 11 025 Hz, autocorrelation and Levinson–Durbin recursion. Roots of
the LPC polynomial close enough to the unit circle give the formant frequencies plotted on the vowel
chart.

**Cepstrum, CPP and HNR.** The real cepstrum is

```
c[τ] = IFFT{ log |X[k]| }
```

CPP is the height of the cepstral peak, within the quefrency band of the f₀ search range, above a
least-squares line through that band. HNR is a simplified Boersma estimate from the largest
normalized autocorrelation peak r in the f₀ lag band: HNR = 10 log₁₀(r/(1 − r)).

## Composer synthesis

Four partials, each with frequency, amplitude, phase and an on/off switch, are summed into the
signal the analyzer sees and the speaker plays. The screen starts with 220 Hz and 224 Hz on (4 Hz
beats) and 440 Hz and 660 Hz switched off. Presets set all four partials: pure tone, octave, major
triad, beats, phase cancellation (two equal 220 Hz partials π apart), quadrature (π/2 apart),
harmonic series, and four-term square, sawtooth (amplitudes ∝ 1/n) and triangle approximations.
Partials a preset does not use keep an amplitude of 0.25, so switching one on is audible.

**Fundamental.** Partials with zero amplitude are ignored. When the others have simple ratios, the
readout and the harmonic markers use the frequency the whole wave repeats at, even if no partial is
there: 400 Hz + 600 Hz gives 200 Hz (harmonics 2 and 3), the *missing fundamental*. The search tries
the lowest partial as harmonic 1 to 6 with a tolerance of 0.3 %. A set with no such frequency, such as the
220 Hz + 224 Hz beats, has no single pitch; the readout then shows the **lowest partial** and the
standing-wave strip is empty.

**Amplitude.** The waveform and standing-wave axes grow to the largest sum the partials can reach (up
to ±4). The speaker signal is scaled to peak at 0.5 at most, so the output limiter does not reshape it;
the analyzed signal is not scaled.

The **boundary** selector (string, open pipe, closed pipe, or none; default string) does not change
the sound. It decides which harmonics are marked as allowed and which mode shapes the standing-wave
strip draws; a closed pipe allows only odd multiples of f₀. With no boundaries there are no
reflections, so there is no standing wave to draw.

## Simplifications and assumptions

- **Short-time stationarity:** each frame is analysed as if the signal were steady over N samples.
- **LPC formants** are the standard peak-picking approximation, not an articulatory vocal-tract
  model; they are least reliable for high voices, whose sparse harmonics under-sample the envelope.
- **Composer partials** are ideal sinusoids: no instrument body, breath noise or inharmonicity.
- Microphone quality and room acoustics affect live input; the recordings avoid that variability.
- Pitch and formant trackers can fail on noisy, unvoiced or polyphonic audio; the confidence gate
  hides unreliable readouts.
- **Low-pitch floor vs. frame size:** YIN searches lags up to N/2 samples, so the effective f₀ floor
  is about 2·f_s/N: at N = 1024 and f_s = 48 kHz that is ≈ 94 Hz, above the nominal 60 Hz edge.
  Use a larger FFT size for the lowest voices.

## References

- A. de Cheveigné and H. Kawahara, "YIN, a fundamental frequency estimator for speech and music,"
  *J. Acoust. Soc. Am.* 111(4), 1917–1930 (2002).
- L. R. Rabiner and B. Gold, *Theory and Application of Digital Signal Processing* — FFT,
  windowing, LPC.
- J. D. Markel and A. H. Gray, *Linear Prediction of Speech* — formant extraction via LPC.
- P. Boersma, "Accurate short-term analysis of the fundamental frequency and the
  harmonics-to-noise ratio of a sampled sound," *Proc. Institute of Phonetic Sciences* 17 (1993).
- VoceVista and spectrographic voice pedagogy (interface inspiration).
- Bundled audio sources and licences: `CREDITS.md`.
