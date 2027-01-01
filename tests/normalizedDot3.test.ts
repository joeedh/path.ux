import { expect, test } from "vitest";

import { Vector2, Vector3, Vector4 } from "../scripts/path-controller/util/vectormath";

// normalizedDot3 is the cosine of the angle at `center`. A generator that was deleted wrote a version
// that used the wrong leg, and this keeps it from coming back

test("normalizedDot3 is the cosine of the angle at the centre point", () => {
  expect(Vector2.normalizedDot3([3, 0], [0, 0], [5, 0])).toBeCloseTo(1);
  expect(Vector2.normalizedDot3([1, 1], [1, 0], [4, 0])).toBeCloseTo(0);
  expect(Vector3.normalizedDot3([2, 1, 1], [1, 1, 1], [-3, 1, 1])).toBeCloseTo(-1);
  expect(Vector4.normalizedDot3([2, 0, 0, 1], [0, 0, 0, 1], [1, 1, 0, 1])).toBeCloseTo(
    Math.SQRT1_2
  );
});
