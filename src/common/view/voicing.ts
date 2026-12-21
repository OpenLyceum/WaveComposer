import type { TVoicingNode } from "scenerystack/scenery";
import { type LayoutFunction, NumberControl } from "scenerystack/scenery-phet";
import { Utterance } from "scenerystack/utterance-queue";

const pdomUtterances = new WeakMap<TVoicingNode, Utterance>();

function getPdomUtterance(node: TVoicingNode): Utterance {
  let utterance = pdomUtterances.get(node);
  if (!utterance) {
    utterance = new Utterance();
    pdomUtterances.set(node, utterance);
    node.disposeEmitter.addListener(() => {
      utterance?.dispose();
      pdomUtterances.delete(node);
    });
  }
  return utterance;
}

/**
 * Announces a context response to both the PDOM (with a reusable per-node Utterance)
 * and Voicing (through the node's own visibility-aware voicingUtterance and responseCollector).
 */
export function announceContextResponse(node: TVoicingNode, contextResponse: string): void {
  const pdomUtterance = getPdomUtterance(node);
  pdomUtterance.alert = contextResponse;
  node.addAccessibleContextResponse(pdomUtterance);
  node.voicingSpeakContextResponse({ contextResponse });
}

/** NumberControl exposes its display to the layout callback. Use the same live text as its aria-valuetext. */
export function createVoicingLayout(layout: LayoutFunction = NumberControl.createLayoutFunction1()): LayoutFunction {
  return (title, display, slider, decrement, increment) => {
    slider.setVoicingObjectResponse(display.accessibleValueStringProperty);
    return layout(title, display, slider, decrement, increment);
  };
}
