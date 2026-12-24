/**
 * Start / stop / start on the real source classes. A stop() that lands while a start
 * is pending cancels that attempt; the next start() must begin a new one rather than
 * hand back the canceled promise, which resolves without starting anything.
 */
import { BooleanProperty } from "scenerystack/axon";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioFileFrameSource } from "../../../../src/common/model/audio/AudioFileFrameSource.js";
import type { PlayableAudioSource } from "../../../../src/common/model/audio/AudioFrameSource.js";
import type { PresetCatalogEntry } from "../../../../src/common/model/audio/presetCatalog.js";
import { SyntheticWebAudioSource } from "../../../../src/common/model/audio/SyntheticWebAudioSource.js";
import { AudioNotice, AudioSource, BaseAnalysisModel } from "../../../../src/common/model/BaseAnalysisModel.js";
import { WaveComposerPreferencesModel } from "../../../../src/preferences/WaveComposerPreferencesModel.js";

vi.mock("scenerystack/sim", () => ({
  audioManager: { audioAndSoundEnabledProperty: new BooleanProperty(true) },
}));

const audio = vi.hoisted(() => {
  const createdGains: { gain: { value: number } }[] = [];
  const createNode = () => ({ connect: () => undefined, disconnect: () => undefined });
  const context = {
    state: "running",
    sampleRate: 44100,
    currentTime: 0,
    createAnalyser: () => ({ ...createNode(), fftSize: 0, getFloatTimeDomainData: (out: Float32Array) => out.fill(0) }),
    createGain: () => {
      const node = { ...createNode(), gain: { value: 1 }, context };
      createdGains.push(node);
      return node;
    },
    createBufferSource: () => ({ ...createNode(), start: () => undefined, stop: () => undefined }),
    createScriptProcessor: createNode,
    createMediaStreamSource: createNode,
    decodeAudioData: async () => ({}),
  };
  return { context, createdGains, resume: async (): Promise<unknown> => context };
});

vi.mock("../../../../src/common/model/audio/SharedAudioContext.js", () => ({
  getSharedSampleRate: () => audio.context.sampleRate,
  getSharedAudioContext: () => audio.context,
  resumeSharedAudioContext: () => audio.resume(),
  connectSharedMonitoringOutput: () => undefined,
}));

/** Lets every already-resolved promise chain run to its end. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** getUserMedia that stays pending until `grant()` is called for each request in turn. */
function mockMicrophone(): { grant: () => void; stopTrack: ReturnType<typeof vi.fn> } {
  const pending: ((stream: unknown) => void)[] = [];
  const stopTrack = vi.fn();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: () => new Promise((resolve) => pending.push(resolve)) },
  });
  return { grant: () => pending.shift()?.({ getTracks: () => [{ stop: stopTrack }] }), stopTrack };
}

const CLIPS: readonly PresetCatalogEntry[] = [
  { id: "flute", asset: "flute.ogg", nameKey: "flute", captionKey: "fluteCaption", stringGroup: "presets" },
  { id: "trumpet", asset: "trumpet.ogg", nameKey: "trumpet", captionKey: "trumpetCaption", stringGroup: "presets" },
];

function createActiveModel(): BaseAnalysisModel {
  const model = new BaseAnalysisModel(CLIPS, new WaveComposerPreferencesModel());
  model.resumeAudioForActiveScreen();
  return model;
}

beforeEach(() => {
  audio.createdGains.length = 0;
  audio.resume = async () => audio.context;
});

describe("restarting a source whose start was canceled", () => {
  it("starts a clip that was stopped while it was loading", async () => {
    const responses: ((response: unknown) => void)[] = [];
    vi.stubGlobal("fetch", () => new Promise((resolve) => responses.push(resolve)));
    const source = new AudioFileFrameSource("clip.ogg", 1024);
    const first = source.start();
    await settle();
    source.stop();
    const second = source.start();
    for (const respond of responses) {
      respond({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
    }
    await Promise.all([first, second]);
    expect(source.isActive).toBe(true);
  });

  it("starts a synthetic source that was stopped while the context was resuming", async () => {
    const resumes: ((context: unknown) => void)[] = [];
    audio.resume = () => new Promise((resolve) => resumes.push(resolve));
    const source: PlayableAudioSource = new SyntheticWebAudioSource(() => undefined, 1024);
    const first = source.start();
    source.stop();
    const second = source.start();
    for (const resume of resumes) {
      resume(audio.context);
    }
    await Promise.all([first, second]);
    expect(source.isActive).toBe(true);
  });

  it("still shares one attempt between concurrent callers", async () => {
    const source = new SyntheticWebAudioSource(() => undefined, 1024);
    source.stop();
    const first = source.start();
    expect(source.start()).toBe(first);
    await first;
  });

  it("listens after the screen was left and shown again during the permission prompt", async () => {
    const { grant, stopTrack } = mockMicrophone();
    const model = createActiveModel();
    const started = model.startListening();
    model.suspendAudioForInactiveScreen();
    model.resumeAudioForActiveScreen();
    grant();
    await started;
    // The canceled request releases its own stream; the new one keeps listening.
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(model.isListeningProperty.value).toBe(false);
    grant();
    await settle();
    expect(model.isListeningProperty.value).toBe(true);
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });
});

it("never routes the live microphone to the speakers", async () => {
  const { grant } = mockMicrophone();
  const model = createActiveModel();
  expect(model.isMonitoringProperty.value).toBe(true);
  const started = model.startListening();
  grant();
  await started;
  expect(model.isListeningProperty.value).toBe(true);
  model.isAudioEnabledProperty.value = false;
  model.isAudioEnabledProperty.value = true;
  expect(audio.createdGains.map((node) => node.gain.value)).toEqual([0]);
});

it("scales the speaker signal without unmuting a muted source", async () => {
  const source = new SyntheticWebAudioSource(() => undefined, 1024);
  source.setOutputLevel(0.25);
  await source.start();
  const gain = audio.createdGains[0]?.gain;
  expect(gain?.value).toBe(0.25);
  source.setMonitoringEnabled(false);
  expect(gain?.value).toBe(0);
  source.setMonitoringEnabled(true);
  expect(gain?.value).toBe(0.25);
});

describe("audio notices", () => {
  it("reports a clip that cannot be loaded, and clears the notice on a change of source", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 404 }));
    const model = createActiveModel();
    model.audioSourceProperty.value = "trumpet";
    await settle();
    expect(model.audioNoticeProperty.value).toBe(AudioNotice.CLIP_UNAVAILABLE);
    model.audioSourceProperty.value = AudioSource.MICROPHONE;
    expect(model.audioNoticeProperty.value).toBeNull();
  });

  it("does not report a clip the user has already left", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 404 }));
    const model = createActiveModel();
    model.audioSourceProperty.value = "trumpet";
    model.audioSourceProperty.value = AudioSource.MICROPHONE;
    await settle();
    expect(model.audioNoticeProperty.value).toBeNull();
  });

  it("reports every denied microphone request and forgets it once a preset is chosen", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
    });
    const model = createActiveModel();
    const notices: (AudioNotice | null)[] = [];
    model.audioNoticeProperty.lazyLink((notice) => notices.push(notice));
    await model.startListening();
    await model.startListening();
    expect(notices).toEqual([AudioNotice.MICROPHONE_DENIED, null, AudioNotice.MICROPHONE_DENIED]);
    model.audioSourceProperty.value = "flute";
    await settle();
    expect(model.audioNoticeProperty.value).toBeNull();
  });
});
