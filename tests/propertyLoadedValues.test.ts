import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { FloatProperty } from "../scripts/path-controller/toolsys/toolprop";

// What a property holds after a save and a load, where propertyOldFiles.test.ts, which rounds the
// numbers of a binary load, does not look

/** The ways to save `obj` and read it back. */
const TRIPS = {
  binary<T extends object>(obj: T): T {
    const { manager } = nstructjs;
    const data = new Uint8Array(manager.writeObject([], obj));
    return manager.readObject(new DataView(data.buffer), obj.constructor as new () => T);
  },
  JSON<T extends object>(obj: T): T {
    const json = JSON.parse(JSON.stringify(nstructjs.writeJSON(obj))) as unknown;
    return nstructjs.readJSON(json, obj.constructor as new () => T);
  },
};

const trips = Object.values(TRIPS);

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
