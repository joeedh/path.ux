import { describe, expect, test } from "vitest";
import { FloatArrayProperty } from "../scripts/path-controller/toolsys/props/array";

// A copy of a FloatArrayProperty carries its values, in an array of its own

describe("FloatArrayProperty copy", () => {
  test("copy() keeps the values", () => {
    const prop = new FloatArrayProperty([1, 2.5, 3], { apiname: "points", uiname: "Points" });
    const copy = prop.copy() as FloatArrayProperty;

    expect(copy.getValue()).toEqual([1, 2.5, 3]);
    expect(copy.apiname).toBe("points");
    expect(copy.equals(prop)).toBe(true);
  });

  test("the copy does not share its array with the original", () => {
    const prop = new FloatArrayProperty([1, 2]);
    const copy = prop.copy() as FloatArrayProperty;

    prop.push(3);
    copy.setValue([9]);

    expect(prop.getValue()).toEqual([1, 2, 3]);
    expect(copy.getValue()).toEqual([9]);
  });
});
