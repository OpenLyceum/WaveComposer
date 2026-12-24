/**
 * Every chart must return to its empty state when the analysis is discarded. An idle
 * microphone delivers no frame, so a chart that only redraws on frames keeps showing
 * the previous source.
 */
import { CanvasLinePlot, ScatterPlot } from "scenerystack/bamboo";
import { Circle, Line, Node } from "scenerystack/scenery";
import { expect, it, vi } from "vitest";
import { AnalyzerModel } from "../../../src/analyzer-screen/model/AnalyzerModel.js";
import { AnalyzerViewProperties } from "../../../src/analyzer-screen/view/AnalyzerViewProperties.js";
import type { AudioFrameSource } from "../../../src/common/model/audio/AudioFrameSource.js";
import { generateVowel } from "../../../src/common/model/audio/SyntheticFrameSource.js";
import { AudioNotice, AudioSource } from "../../../src/common/model/BaseAnalysisModel.js";
import { PipeBoundary } from "../../../src/common/model/PipeBoundary.js";
import { createSourceSelector } from "../../../src/common/view/SourceSelector.js";
import { SpectrumNode } from "../../../src/common/view/SpectrumNode.js";
import { WaveformNode } from "../../../src/common/view/WaveformNode.js";
import { ComposerModel } from "../../../src/composer-screen/model/ComposerModel.js";
import { StandingWaveNode } from "../../../src/composer-screen/view/StandingWaveNode.js";
import { WaveComposerPreferencesModel } from "../../../src/preferences/WaveComposerPreferencesModel.js";
import { VoiceModel } from "../../../src/voice-screen/model/VoiceModel.js";
import { CepstrumNode } from "../../../src/voice-screen/view/CepstrumNode.js";
import { VoiceQualityReadout } from "../../../src/voice-screen/view/VoiceQualityReadout.js";
import { VowelPlotNode } from "../../../src/voice-screen/view/VowelPlotNode.js";

const SIZE = { viewWidth: 300, viewHeight: 100 };
const VOWEL_ID = "testVowel";

class VowelSource implements AudioFrameSource {
  public readonly sampleRate = 44100;
  public readonly isActive = true;
  public getFrame(out: Float32Array): boolean {
    out.set(generateVowel([730, 1090, 2440, 3400], [80, 90, 120, 130], 200, this.sampleRate, out.length));
    return true;
  }
}

class TestAnalyzerModel extends AnalyzerModel {
  public playVowel(): void {
    this.registerAdditionalSource(VOWEL_ID, new VowelSource());
    playFrames(this);
  }
}

class TestVoiceModel extends VoiceModel {
  public playVowel(): void {
    this.registerAdditionalSource(VOWEL_ID, new VowelSource());
    playFrames(this);
  }
}

function playFrames(model: AnalyzerModel | VoiceModel): void {
  model.audioSourceProperty.value = VOWEL_ID;
  for (let i = 0; i < 20; i++) {
    model.step(0.05);
  }
}

/** Points in the last data set given to a line plot. */
const lastPointCount = (spy: { mock: { lastCall?: [unknown[]] | undefined } }) => spy.mock.lastCall?.[0].length;

for (const [name, discard] of [
  ["Reset All", (model: AnalyzerModel | VoiceModel) => model.reset()],
  [
    "a change of source",
    (model: AnalyzerModel | VoiceModel) => {
      model.audioSourceProperty.value = AudioSource.MICROPHONE;
    },
  ],
] as const) {
  it(`empties the Analyzer charts and readouts after ${name}`, () => {
    const preferences = new WaveComposerPreferencesModel();
    const model = new TestAnalyzerModel(preferences);
    const viewProperties = new AnalyzerViewProperties(preferences.colormapProperty);
    for (const ChartNode of [SpectrumNode, WaveformNode]) {
      new ChartNode(model, viewProperties, SIZE);
      const setDataSet = vi.spyOn(CanvasLinePlot.prototype, "setDataSet");
      model.playVowel();
      expect(lastPointCount(setDataSet)).toBeGreaterThan(0);
      expect(model.stableF0Property.value).toBeGreaterThan(0);
      discard(model);
      expect(lastPointCount(setDataSet)).toBe(0);
      expect(model.analysis).toBeNull();
      expect(model.stableF0Property.value).toBe(0);
      setDataSet.mockRestore();
    }
  });

  it(`empties the Voice charts after ${name}`, () => {
    const model = new TestVoiceModel(new WaveComposerPreferencesModel());
    const linePoints = vi.spyOn(CanvasLinePlot.prototype, "setDataSet");
    const trailPoints = vi.spyOn(ScatterPlot.prototype, "setDataSet");
    const cepstrum = new CepstrumNode(model, SIZE);
    const vowelPlot = new VowelPlotNode(model, SIZE);
    const pitchLine = cepstrum.getSubtreeNodes().find((node) => node instanceof Line && !node.visible);
    const vowelMarker = vowelPlot.getSubtreeNodes().find((node) => node instanceof Circle && !node.visible);

    model.playVowel();
    expect(lastPointCount(linePoints)).toBeGreaterThan(0);
    expect(lastPointCount(trailPoints)).toBeGreaterThan(0);
    expect(pitchLine?.visible).toBe(true);
    expect(vowelMarker?.visible).toBe(true);

    discard(model);
    expect(lastPointCount(linePoints)).toBe(0);
    expect(lastPointCount(trailPoints)).toBe(0);
    expect(pitchLine?.visible).toBe(false);
    expect(vowelMarker?.visible).toBe(false);
  });
}

it("keeps a frozen display while its screen is hidden", () => {
  const model = new AnalyzerModel(new WaveComposerPreferencesModel());
  const cleared = vi.fn();
  model.resumeAudioForActiveScreen();
  model.analysisClearedEmitter.addListener(cleared);
  model.suspendAudioForInactiveScreen();
  model.resumeAudioForActiveScreen();
  expect(cleared).not.toHaveBeenCalled();
  model.stopListening();
  expect(cleared).toHaveBeenCalledOnce();
});

it("describes the voice-quality measurements for screen readers", () => {
  const model = new TestVoiceModel(new WaveComposerPreferencesModel());
  const readout = new VoiceQualityReadout(model);
  expect(readout.accessibleParagraph).toBe("Voice quality: unvoiced. No pitch, HNR, or CPP to report.");
  model.playVowel();
  expect(readout.accessibleParagraph).toMatch(/Pitch 20\d Hz, note G♯?#?3.*HNR\) -?[\d.]+ dB.*CPP\) -?[\d.]+ dB/);
});

it("announces an audio failure and adds it to the accessible page", () => {
  const model = new VoiceModel(new WaveComposerPreferencesModel());
  const selector = createSourceSelector(model, new Node());
  const announce = vi.spyOn(selector, "addAccessibleContextResponse");
  const paragraphs = () =>
    selector
      .getSubtreeNodes()
      .filter((node) => node.visible)
      .map((node) => node.accessibleParagraph);
  // An empty paragraph crashes the accessible page at startup.
  expect(paragraphs()).not.toContain("");
  model.audioNoticeProperty.value = AudioNotice.MICROPHONE_DENIED;
  expect(announce).toHaveBeenCalledOnce();
  expect(paragraphs()).toContain("Microphone permission denied");
  model.audioNoticeProperty.value = null;
  expect(announce).toHaveBeenCalledOnce();
  expect(paragraphs()).not.toContain("Microphone permission denied");
  selector.dispose();
});

it("draws no standing wave without boundaries and says why", () => {
  const model = new ComposerModel(new WaveComposerPreferencesModel());
  model.composition.partials[1]?.enabledProperty.set(false);
  const strip = new StandingWaveNode(model, { ...SIZE, amplitudeRangeProperty: model.displayAmplitudeProperty });
  const caption = strip
    .getSubtreeNodes()
    .find((node) => "string" in node && String(node.string).startsWith("No standing-wave modes"));
  model.frameProcessedEmitter.emit();
  expect(caption?.visible).toBe(false);
  model.pipeBoundaryProperty.value = PipeBoundary.NONE;
  expect(caption?.visible).toBe(true);
  expect(caption && "string" in caption && caption.string).toBe(
    "No boundaries, so no reflections and no standing wave",
  );
});
