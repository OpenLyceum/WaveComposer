# Wave Composer — Implementation Notes

Notes for maintainers. The DSP pipeline is documented for educators in [model.md](./model.md).

## Architecture

Wave Composer is a three-screen SceneryStack sim. Each screen owns an isolated model extending
`BaseAnalysisModel` (separate audio source, recordings, and analysis outputs). Inactive screens pause
analysis via `linkAnalysisModelToScreenActive()` in each `*Screen.ts`.

```
src/common/model/
  ├─ BaseAnalysisModel.ts        per-screen audio + settings + step() → VoiceAnalyzer
  ├─ VoiceAnalyzer.ts            orchestrates one frame: YIN, FFT, LPC, cepstrum, HNR
  ├─ CompositionState.ts         Composer harmonic partials (Composer screen)
  ├─ HarmonicChartModel.ts       SpectrumChartModel / HarmonicChartModel interfaces; PipeBoundary.ts
  ├─ dsp/
  │   ├─ Fft.ts, WindowFunction.ts, SignalUtils.ts, Decimator.ts
  │   ├─ LinearPredictor.ts, FormantAnalyzer.ts, Autocorrelation.ts
  │   ├─ YinPitchDetector.ts, PitchStabilizer.ts, VoiceQuality.ts, NoteUtils.ts
  │   └─ PolynomialRootFinder.ts, Complex.ts, types.ts
  └─ audio/
      ├─ AudioFrameSource.ts, SharedAudioContext.ts, AnalyserTap.ts
      ├─ MicrophoneInput.ts, RecordedAudioSource.ts, AudioFileFrameSource.ts
      ├─ PresetGenerator.ts, SyntheticWebAudioSource.ts, SyntheticFrameSource.ts
      ├─ ComposableFrameSource.ts, MonitoredAudioSource.ts, BufferPlaybackSource.ts
      └─ presetCatalog.ts (INSTRUMENT_ / VOICE_PRESET_CATALOG), presetAssets.ts, presets.ts, …

src/common/view/
  ├─ BaseAnalysisScreenView.ts   shared shell, start/stop, reset
  ├─ ChartFrame.ts, ChartOverlayProperties.ts, CompactNumberControl.ts, SourceSelector.ts
  ├─ WaveformNode.ts, SpectrumNode.ts, Colormaps.ts, FrequencyScale.ts, IpaVowels.ts
  └─ WaveComposerScreenSummaryContent.ts, WaveComposerKeyboardHelpContent.ts

src/composer-screen/
  ├─ model/ComposerModel.ts
  └─ view/ ComposePanelNode, ComposerControlPanel, ComposerReadoutPanel, StandingWaveNode, …

src/analyzer-screen/
  ├─ model/AnalyzerModel.ts
  └─ view/ AnalyzerScreenView, AnalyzerControlPanel, AnalyzerReadoutPanel, AnalyzerViewProperties, SpectrogramNode

src/voice-screen/
  ├─ model/VoiceModel.ts
  └─ view/ AudioSourceControl, VowelPlotNode, CepstrumNode, SourceFilterDiagramNode, VoiceQualityReadout, …

src/preferences/ WaveComposerPreferencesModel, WaveComposerPreferencesNode, AnalysisConstants,
                 AnalysisPreferenceControls, ColormapPreferenceControl, waveComposerQueryParameters
src/assets/audio/              bundled recordings (sources in CREDITS.md; refresh with
                               scripts/download-preset-audio.sh)
```

Charts use **frequency/time/formant axes**, not spatial model-view transforms. Layout constants live
in `src/WaveComposerConstants.ts` and `src/preferences/AnalysisConstants.ts`.

## Key design decisions

- **One analyzer, reusable buffers.** `VoiceAnalyzer` owns FFT/YIN instances and pre-initialized
  scratch/frame buffers sized to the current config — `analyze()` avoids large per-frame allocation
  (only small result wrappers).
- **Screen isolation & shared preferences.** `main.ts` constructs three models (`ComposerModel`,
  `AnalyzerModel`, `VoiceModel`) sharing one `WaveComposerPreferencesModel` for FFT size, window
  type, LPC order, and spectrogram `colormapProperty` (all seeded by `waveComposerQueryParameters`).
  `AnalyzerViewProperties` receives `analysisPreferences.colormapProperty` directly from `main.ts`.
  `WaveComposerPreferencesNode` (registered under Preferences → Visual) validates
  `phet.joist.sim.topLayer` as a Scenery `Node` once and passes that shared `listParent` to both
  `AnalysisPreferenceControls` and `ColormapPreferenceControl`.
- **Lazy microphone with failure teardown.** No permission prompt on load; Start enables
  `MicrophoneInput`. `MicrophoneInput.start()` records `stream`, `audioContext`, and `sourceNode`
  as soon as each resource is acquired, uses a `startGeneration` guard to discard stale starts if
  `stop()` arrives mid-startup, and stops all media tracks if `audioContext.resume()` or graph setup
  throws. Presets use `AudioFileFrameSource` or `createSyntheticSource()` when assets are missing,
  with checked localization key lookups in `presetCatalog.ts`.
- **The microphone is never played back.** Echo cancellation is off for the analysis, so routing the
  input to the speakers would feed back. `MicrophoneInput` keeps its gain node at 0 and is not a
  `MonitoredAudioSource`.
- **Stop, then start.** Each source's `stop()` drops its pending start, so a following `start()` makes a
  new attempt instead of returning the canceled promise. A clip that fails to load rejects `start()`,
  and the model reports it through `audioNoticeProperty`.
- **Smooth edits, exact phases.** The Composer's audio generator carries each partial's phase and
  amplitude across an edit, then settles them onto the nominal 2πft + φ within a fraction of a second.
  Free-running oscillators would be simpler but would lose the relative phases the presets depend on.
  The display generator evaluates the nominal signal directly.
- **Formant path decimation.** The LPC branch decimates to 11 025 Hz (`FORMANT_LPC_RATE_HZ`) so a
  12th-order model spends its poles on the 0–5 kHz formant region, as in reference voice-analysis
  practice (see comments in `VoiceAnalyzer.ts`).
- **Per-screen pitch band.** `BaseAnalysisModel.f0SearchRangeHz` is 60–800 Hz (voice);
  `AnalyzerModel` overrides it to 60–5000 Hz so whistles and piccolo notes are tracked instead of
  being reported as sub-harmonics. Each model also chooses its source catalog
  (`INSTRUMENT_PRESET_CATALOG` vs `VOICE_PRESET_CATALOG`); Composer has only its synthesizer.
- **Stable vs raw pitch.** `PitchStabilizer` feeds `stableF0Property`, which drives every label and
  overlay that is numbered by harmonic; frame-by-frame charts read the raw `f0Property`. Do not point
  the mode labels at the raw value: one octave-error frame renumbers the whole chart.
- **View-only overlay state.** `ComposerViewProperties` / `AnalyzerViewProperties` hold chart toggles
  separate from the DSP model.
- **Screen scope.** The Analyzer screen is for music and instruments: it shows the spectrogram,
  spectrum (harmonic markers, allowed-harmonic bands, mode numbers) and waveform. Voice-specific
  displays — LPC envelope, formant tracks, voiced/unvoiced and F1–F4 readouts — belong to Voice &
  Vowels. `SpectrumChartModel` is what the spectrum needs; `HarmonicChartModel` adds the standing-wave
  strip that only the Composer draws.
- **Frequency scale as a plotting coordinate.** Rather than a log-aware ChartTransform, charts plot
  `toScaleCoordinate()` — Hz when linear, log₂(Hz) when logarithmic — so bamboo's evenly spaced grid
  lines land one per octave and only the tick labels convert back to Hz (`common/view/FrequencyScale.ts`).
  `ChartFrame.setXAxis()` / `setYAxis()` retarget range, spacing and label format in place.
- **Freeze stops the sound too.** `isFrozenProperty` lives on `BaseAnalysisModel`: it halts `step()`
  *and* is folded into `isMonitoringProperty`, so a frozen display never keeps playing audio that has
  moved past what is on screen. `ComposerModel` also keeps the partials and playback time of the last
  drawn frame, because its waveform is synthesized on demand rather than read from an analyzed frame.
- **Spectrogram scroll speed.** The raster writes `scrollSpeedProperty` columns per analyzed frame,
  carrying the fractional remainder in `columnCredit` so speeds below 1× write a column every few
  frames instead of rounding to a standstill.
- **Superposition is drawn, not implied.** `WaveformNode` accepts optional `componentTraces`; the
  Composer screen supplies one per partial, filled by `ComposerModel.fillPartialWaveform()` on the
  same time base as the sum, so the faint component curves line up sample-for-sample with the bold
  summed curve. Each partial's identity color (`PARTIAL_COLOR_PROPERTIES`) is shared by its swatch in
  the Compose panel and its trace, which is what ties a slider to the curve it moves.
- **Preset/partial coupling lives in the model.** `CompositionState` links `presetProperty` to
  `applyPreset()` and every partial Property back to `markCustom()`, so panels stay presentational.
  Partials a preset leaves off keep a non-zero `STANDBY_AMPLITUDE`: switching one on must do
  something audible.

## Model / view connection

- `BaseAnalysisModel.step(dt)` returns early when there is no active source or the display is
  frozen; otherwise it pulls one frame, runs `VoiceAnalyzer.analyze()`, writes `f0Property`,
  `formantsProperty`, `hnrProperty`, `cppProperty` and the stabilizer, then fires
  `frameProcessedEmitter`. Charts repaint from that emitter and the analyzer's reused buffers rather
  than from per-bin Properties.
- `analysisClearedEmitter` fires when the source changes, the microphone stops or the model resets.
  `analysis` is then null and every chart draws its empty state; an idle source delivers no frame to
  do it later.
- `linkAnalysisModelToScreenActive()` (called in each `*Screen.ts`) suspends a screen's audio when
  it is hidden and resumes it on return, so only the visible screen consumes audio.
- Spectrogram colour comes from the colormap preference; `WaveComposerColors` covers chrome only.
- Nearly everything lives for the sim's lifetime. The one rebuild path is `SourceSelector`, which
  disposes its combo box and the cached labels of deleted recordings whenever the source list
  changes (for example after Reset All).

## Accessibility

Each screen registers `WaveComposerScreenSummaryContent` with its own `a11y` subgroup and a live
`DerivedProperty` over that screen's model. Controls (`AnalyzerControlPanel`,
`CompactNumberControl`, `AnalysisPreferenceControls`, …) take localized `accessibleName`s. The
keyboard help (`WaveComposerKeyboardHelpContent`) lists only the standard slider, combo-box and
basic-action sections; the sim has no custom hotkeys.

## Testing

- `tests/common/model/dsp/` — one file per DSP module (`Fft`, `WindowFunction`, `Decimator`,
  `LinearPredictor`, `FormantAnalyzer`, `PolynomialRootFinder`, `YinPitchDetector`,
  `PitchStabilizer`, `VoiceQuality`, `NoteUtils`), checked against synthetic signals with known
  answers.
- `tests/common/model/VoiceAnalyzer.test.ts`, `BaseAnalysisModel.test.ts` and
  `tests/analyzer-screen/model/AnalyzerModel.test.ts` — end-to-end frame analysis and the
  Analyzer's wider pitch band.
- `tests/common/model/audio/` — `ComposableFrameSource`, `SyntheticWebAudioSource`, and
  `sourceRestart` (stop/start, notices and speaker gain on the real source classes).
- `tests/composer-screen/model/ComposerModel.test.ts`, `tests/common/view/analysisCleared.test.ts` —
  fundamentals, axis scale and freeze; charts and accessible text after a reset or source change.
- `tests/memory-leak.test.ts` — the models have no `dispose()`, so this file uses create/drop
  collection checks for the screen models and DSP helpers, plus
  `MicrophoneInput` start-failure tests that confirm acquired media tracks are stopped. It drives a
  fake shared `AudioContext`.
