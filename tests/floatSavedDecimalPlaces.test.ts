import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { FloatProperty } from "../scripts/path-controller/toolsys/toolprop";

// A float property keeps whether its decimal places were set through a save and a load (J101).
// propertyOldFiles.test.ts loads a file saved before the flag existed

/** Writes `obj` to binary and reads it back. */
function roundTrip<T>(obj: T, cls: new () => T): T {
  const data = nstructjs.manager.writeObject([], obj);
  return nstructjs.manager.readObject(new DataView(new Uint8Array(data).buffer), cls);
}

const chosen = (prop: FloatProperty) => prop.numeric.explicit.has("decimalPlaces");

describe("FloatProperty's decimalPlacesSet", () => {
  test("survives a binary save and load, set or not", () => {
    const set = new FloatProperty(0.5, { decimalPlaces: 2 });
    const loaded = roundTrip(set, FloatProperty);
    expect(loaded.numeric.decimalPlaces).toBe(2);
    expect(chosen(loaded)).toBe(true);
    expect(chosen(roundTrip(new FloatProperty(0.5), FloatProperty))).toBe(false);
  });

  test("survives toJSON and loadJSON", () => {
    const json = new FloatProperty(0.5, { decimalPlaces: 2 }).toJSON() as Record<string, unknown>;
    const loaded = new FloatProperty(0).loadJSON(json);
    expect(chosen(loaded)).toBe(true);
  });

  test("JSON saved before the flag existed keeps the property's own", () => {
    const json = new FloatProperty(0.5, { decimalPlaces: 2 }).toJSON() as Record<string, unknown>;
    delete json.decimalPlacesSet;
    expect(chosen(new FloatProperty(0).loadJSON(json))).toBe(false);
    expect(chosen(new FloatProperty(0, { decimalPlaces: 3 }).loadJSON(json))).toBe(true);
  });
});
