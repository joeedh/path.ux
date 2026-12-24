import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { EnumProperty } from "../scripts/path-controller/toolsys/toolprop";

// An enum keeps which descriptions the app gave through a save and a load (J54). A file saved
// before the marks were kept still loads, read with the schema it was saved with

/** Writes `obj` with `manager` and reads it back with the same one, as a file load does. */
function roundTrip<T>(obj: T, cls: new () => T, manager = nstructjs.manager): T {
  const data = manager.writeObject([], obj);
  return manager.readObject(new DataView(new Uint8Array(data).buffer), cls);
}

/** A manager with every `line` taken out of today's schema, as a file saved before it. */
function oldManager(line: RegExp) {
  // with code, so the getters that compute a written field come along
  const schema = nstructjs.write_scripts(nstructjs.manager, true);
  expect(schema).toMatch(line);
  const manager = new nstructjs.STRUCT();
  manager.parse_structs(schema.replace(line, ""));
  return manager;
}

function iconEnum() {
  const prop = new EnumProperty("draw", { enum: { draw: 0, erase: 1, smear: 2 } });
  // "Erase" is the name made from its key, given as a description all the same
  prop.addDescriptions({ draw: "Paint strokes", erase: "Erase" });
  return prop;
}

describe("EnumProperty's given descriptions", () => {
  test("survive a binary save and load, including one equal to the made name", () => {
    const loaded = roundTrip(iconEnum(), EnumProperty);
    expect(loaded.enum.hasDescription("draw")).toBe(true);
    expect(loaded.enum.hasDescription("erase")).toBe(true);
    expect(loaded.enum.hasDescription("smear")).toBe(false);
    expect(loaded.enum.descriptions.smear).toBe("Smear");
  });

  test("a file saved before the marks were kept loads, telling them apart by text", () => {
    const manager = oldManager(/_given\s*:[^;]*;/g);
    const loaded = roundTrip(iconEnum(), EnumProperty, manager);
    expect(loaded.enum.hasDescription("draw")).toBe(true);
    // the limit of an old file: a given description equal to the made name reads as filled
    expect(loaded.enum.hasDescription("erase")).toBe(false);
    expect(loaded.enum.hasDescription("smear")).toBe(false);
  });
});
