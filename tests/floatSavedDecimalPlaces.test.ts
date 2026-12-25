import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { FloatProperty } from "../scripts/path-controller/toolsys/toolprop";

// A float property keeps whether its decimal places were set through a save and a load (J101).
// A file saved before the flag existed still loads, read with the schema it was saved with

/** Writes `obj` with `manager` and reads it back with the same one, as a file load does. */
function roundTrip<T>(obj: T, cls: new () => T, manager = nstructjs.manager): T {
  const data = manager.writeObject([], obj);
  return manager.readObject(new DataView(new Uint8Array(data).buffer), cls);
}

const chosen = (prop: FloatProperty) => prop.numeric.explicit.has("decimalPlaces");

/** A manager with every `line` taken out of today's schema, as a file saved before it. */
function oldManager(line: RegExp) {
  // with code, so the getters that compute a written field come along
  const schema = nstructjs.write_scripts(nstructjs.manager, true);
  expect(schema).toMatch(line);
  const manager = new nstructjs.STRUCT();
  manager.parse_structs(schema.replace(line, ""));
  return manager;
}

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

  test("a file saved before the flag existed loads, unflagged", () => {
    const manager = oldManager(/decimalPlacesSet\s*:\s*bool[^;]*;/g);
    const loaded = roundTrip(new FloatProperty(0.25, { decimalPlaces: 2 }), FloatProperty, manager);
    expect(loaded.getValue()).toBe(0.25);
    expect(loaded.numeric.decimalPlaces).toBe(2);
    expect(chosen(loaded)).toBe(false);
  });
});
