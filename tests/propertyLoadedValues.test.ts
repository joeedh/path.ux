import { describe, expect, test } from "vitest";
import {
  ArrayBufferProperty,
  EnumProperty,
  FlagProperty,
  FloatProperty,
  Mat4Property,
  QuatProperty,
} from "../scripts/path-controller/toolsys/toolprop";
import { Matrix4, Quat } from "../scripts/path-controller/util/vectormath";
import { trips } from "./support/roundTrips";

// What a property holds after a save and a load, where propertyOldFiles.test.ts, which rounds the
// numbers of a binary load, does not look

describe("the ranges of a number", () => {
  test("a property with no UI range loads with none", () => {
    for (const trip of trips) {
      expect(trip(new FloatProperty(1, { range: [0, 4] })).numeric.uiRange).toBeUndefined();
    }
  });

  test("an open end is the same number after a load", () => {
    for (const trip of trips) {
      expect(trip(new FloatProperty(1)).numeric.range).toEqual([-1e17, 1e17]);
      expect(trip(new FloatProperty(1, { range: [0, 1e17] })).numeric.range).toEqual([0, 1e17]);
    }
  });

  test("a given UI range is kept", () => {
    for (const trip of trips) {
      expect(trip(new FloatProperty(1, { uiRange: [-5, 5] })).numeric.uiRange).toEqual([-5, 5]);
    }
  });
});

describe("an enum", () => {
  test("keeps a value that is not a whole number", () => {
    for (const trip of trips) {
      const loaded = trip(new EnumProperty(-0.25, { enum: { NONE: 0, BACK: -0.25, FAR: 1e21 } }));
      expect(loaded.getValue()).toBe(-0.25);
      expect(loaded.enum.values).toEqual({ NONE: 0, BACK: -0.25, FAR: 1e21 });
    }
  });

  test("with no value loads with none", () => {
    for (const trip of trips) {
      expect(trip(new EnumProperty()).getValue()).toBeUndefined();
      expect(trip(new FlagProperty()).getValue()).toBeUndefined();
    }
  });

  test("keeps an item whose key or value is the text undefined", () => {
    for (const trip of trips) {
      const byKey = new EnumProperty("undefined", { enum: { undefined: 3, set: 4 } });
      expect(trip(byKey).getValue()).toBe(3);
      const byValue = new EnumProperty("NONE", { enum: { NONE: "undefined", SET: "set" } });
      expect(byValue.getValue()).toBe("undefined");
      expect(trip(byValue).getValue()).toBe("undefined");
    }
  });
});

test("a quaternion has the methods of one after a load", () => {
  const quat = new Quat([0.5, 0.5, 0.5, 0.5]);
  for (const trip of trips) {
    const loaded = trip(new QuatProperty(quat)).getValue();
    expect(loaded).toBeInstanceOf(Quat);
    expect([...loaded]).toEqual([...quat]);
    expect(loaded.toMatrix().getAsArray()).toEqual(quat.toMatrix().getAsArray());
  }
});

test("an array buffer is one after a load, and holds nothing but its own bytes", () => {
  for (const trip of trips) {
    const loaded = trip(new ArrayBufferProperty(new Uint8Array([1, 2, 250]).buffer)).getValue();
    expect(loaded).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(loaded)]).toEqual([1, 2, 250]);
  }
});

test("a matrix keeps whether it is a perspective one, as a boolean", () => {
  const persp = new Matrix4();
  persp.perspective(1, 1, 0.1, 10);
  for (const trip of trips) {
    expect(trip(new Mat4Property(persp)).getValue().isPersp).toBe(true);
    expect(trip(new Mat4Property()).getValue().isPersp).toBe(false);
  }
});
