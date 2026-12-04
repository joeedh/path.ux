import { expect, test } from "vitest";

import { Curve1D } from "../scripts/path-controller/curve/curve1d";
import "../scripts/path-controller/curve/curve1d_all";
import { CreateSnapshot } from "../scripts/path-controller/controller/pathwatch";

// A curve edited in place is the same object, so a path watcher can only see the edit
// through the curve's snapshot

test("a curve's snapshot changes when the curve is edited in place, and not otherwise", () => {
  const curve = new Curve1D();
  const first = curve[CreateSnapshot]();

  expect(curve[CreateSnapshot]()).toBe(first);

  curve.uiZoom *= 2;
  expect(curve[CreateSnapshot]()).not.toBe(first);
});
