import { NumberProperty, StringProperty } from "scenerystack/axon";
import { Range } from "scenerystack/dot";
import { Node } from "scenerystack/scenery";
import { responseCollector, Utterance } from "scenerystack/utterance-queue";
import { expect, it, vi } from "vitest";
import { PipeBoundary } from "../../../src/common/model/PipeBoundary.js";
import { createCompactNumberControl } from "../../../src/common/view/CompactNumberControl.js";
import { ComposerModel } from "../../../src/composer-screen/model/ComposerModel.js";
import { ComposerControlPanel } from "../../../src/composer-screen/view/ComposerControlPanel.js";
import { ComposerViewProperties } from "../../../src/composer-screen/view/ComposerViewProperties.js";
import { WaveComposerPreferencesModel } from "../../../src/preferences/WaveComposerPreferencesModel.js";

it("keeps PDOM boundary alerts independent of Voicing and respects Context Changes", () => {
  const model = new ComposerModel(new WaveComposerPreferencesModel());
  const panel = new ComposerControlPanel(model, new ComposerViewProperties(), new Node());
  const pdom = vi.spyOn(panel, "addAccessibleContextResponse");
  const speech = vi.spyOn(panel, "speakContent").mockImplementation(() => undefined);
  const enabledProperty = responseCollector.contextResponsesEnabledProperty;
  const initial = enabledProperty.value;
  try {
    enabledProperty.value = false;
    model.pipeBoundaryProperty.value = PipeBoundary.OPEN_PIPE;
    const pdomUtterance = pdom.mock.calls[0]?.[0];
    expect.assert(pdomUtterance instanceof Utterance);
    expect(pdomUtterance).not.toBe(panel.voicingUtterance);
    expect(pdomUtterance.alert).toBe("Boundary model set to Open pipe.");
    expect(Utterance.alertableToText(speech.mock.calls[0]![0])).toBe("");

    enabledProperty.value = true;
    model.pipeBoundaryProperty.value = PipeBoundary.STRING;
    expect(pdom.mock.lastCall?.[0]).toBe(pdomUtterance);
    expect(pdomUtterance.alert).toBe("Boundary model set to String (fixed ends).");
    expect(Utterance.alertableToText(speech.mock.lastCall![0])).toBe("Boundary model set to String (fixed ends).");
  } finally {
    enabledProperty.value = initial;
    panel.dispose();
  }
});

it("speaks the slider's current formatted value at interaction end", () => {
  const frequencyProperty = new NumberProperty(220);
  const control = createCompactNumberControl(new StringProperty("Frequency"), frequencyProperty, new Range(50, 2000), {
    numberDisplayOptions: { valuePattern: "{{value}} Hz" },
  });
  const slider = control.slider;
  const speech = vi.spyOn(slider, "voicingSpeakFullResponse");
  expect(slider.voicingObjectResponse).toBe("220 Hz");
  frequencyProperty.value = 440;
  expect(speech).not.toHaveBeenCalled();
  slider.voicingOnEndResponse(220);
  expect(speech).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ objectResponse: "440 Hz" }));
  expect(slider.voicingObjectResponse).toBe(slider.pdomCreateAriaValueText(440, 440, 220));
  control.dispose();
});
