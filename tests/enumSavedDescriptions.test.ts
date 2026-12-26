import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { EnumProperty } from "../scripts/path-controller/toolsys/toolprop";

// An enum keeps which descriptions the app gave through a save and a load (J54).
// propertyOldFiles.test.ts loads a file saved before the marks were kept

/** Writes `obj` to binary and reads it back. */
function roundTrip<T>(obj: T, cls: new () => T): T {
  const data = nstructjs.manager.writeObject([], obj);
  return nstructjs.manager.readObject(new DataView(new Uint8Array(data).buffer), cls);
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
});
