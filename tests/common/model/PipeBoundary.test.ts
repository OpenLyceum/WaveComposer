import { expect, it } from "vitest";
import { isModeAllowed, PipeBoundary } from "../../../src/common/model/PipeBoundary.js";

it("allows the modes each boundary model supports", () => {
  const allowed = (boundary: PipeBoundary) => [1, 2, 3, 4].filter((mode) => isModeAllowed(mode, boundary));
  expect(allowed(PipeBoundary.STRING)).toEqual([1, 2, 3, 4]);
  expect(allowed(PipeBoundary.OPEN_PIPE)).toEqual([1, 2, 3, 4]);
  expect(allowed(PipeBoundary.CLOSED_PIPE)).toEqual([1, 3]);
  expect(allowed(PipeBoundary.NONE)).toEqual([]);
});
