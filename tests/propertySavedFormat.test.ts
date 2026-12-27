import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { Mat4Property, type ToolPropertyBase } from "../scripts/path-controller/toolsys/toolprop";
import {
  bytesOf,
  migrated,
  oldProperties,
  readerOf,
  readFixture,
  type Saved,
} from "./support/oldPropertyFiles";
import { PROPERTY_CASES } from "./support/savedProperties";

// Pins what a property writes to a file. After a change that is meant, write the fixture again with
//   UPDATE_SAVED_PROPERTIES=1 pnpm exec vitest run tests/propertySavedFormat.test.ts
// and read its diff. A change that cannot read the old fixture needs a version of its own

const NAME = "saved-properties-v3.json";

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const binaryOf = (prop: ToolPropertyBase) =>
  Buffer.from(nstructjs.manager.writeObject([], prop)).toString("base64");
const jsonOf = (prop: ToolPropertyBase) => plain(nstructjs.writeJSON(prop));
const savedOf = (prop: ToolPropertyBase): Saved => ({ binary: binaryOf(prop), json: jsonOf(prop) });

const cases = Object.entries(PROPERTY_CASES).flatMap(([name, { fresh, changed }]) => [
  { name: `${name}, fresh`, fresh, build: fresh },
  { name: `${name}, changed`, fresh, build: changed },
]);

if (process.env.UPDATE_SAVED_PROPERTIES) {
  const properties = Object.fromEntries(cases.map(({ name, build }) => [name, savedOf(build())]));
  const schema = nstructjs.write_scripts(nstructjs.manager);
  const path = join(dirname(fileURLToPath(import.meta.url)), "fixtures", NAME);
  writeFileSync(path, JSON.stringify({ schema, properties }, undefined, 2) + "\n");
}

const fixture = readFixture<{ schema: string; properties: Record<string, Saved> }>(NAME);

describe("a saved property", () => {
  const file = readerOf(fixture.schema);

  const load = (saved: Saved, cls: new () => ToolPropertyBase) => ({
    binary: file.readObject(new DataView(bytesOf(saved).buffer), cls),
    json  : nstructjs.readJSON(structuredClone(saved.json), cls),
  });

  test.each(cases)("$name: writes what it always has", ({ name, build }) => {
    expect(savedOf(build())).toEqual(fixture.properties[name]);
    // `toJSON` has the form it had before the struct changed
    expect(plain(build().toJSON())).toEqual(oldProperties.properties[name].toJSON);
  });

  test.each(cases)("$name: loads, and writes the same again", ({ name, fresh }) => {
    const saved = fixture.properties[name];
    const loaded = load(saved, fresh().constructor as new () => ToolPropertyBase);
    expect(binaryOf(loaded.binary)).toBe(saved.binary);
    expect(jsonOf(loaded.json)).toEqual(saved.json);
  });

  test.each(cases)("$name: loads its `toJSON` form as before", ({ name, fresh }) => {
    const { toJSON, reloaded } = oldProperties.properties[name];
    const loaded = fresh().loadJSON(structuredClone(toJSON) as Record<string, unknown>);
    // the one change since version 2: a QuatProperty used to drop the range and the step it loaded
    const kept = name === "QuatProperty, changed" ? { range: toJSON.range, step: toJSON.step } : {};
    expect(plain(loaded.toJSON())).toEqual({ ...(reloaded as object), ...kept });
  });

  test("a matrix saved as version 2 loads with a bool for isPersp", () => {
    const old = oldProperties.properties["Mat4Property, changed"];
    const loaded = readerOf(oldProperties.schema).readObject(
      new DataView(bytesOf(old).buffer),
      Mat4Property
    );
    expect(loaded.data.isPersp).toBe(false);
  });

  test.each(cases)("$name: of version 2 is saved the same way each time", ({ name, fresh }) => {
    const cls = fresh().constructor as new () => ToolPropertyBase;
    const old = oldProperties.properties[name];
    const first = readerOf(oldProperties.schema).readObject(new DataView(bytesOf(old).buffer), cls);
    const second = savedOf(first);
    expect(binaryOf(load(second, cls).binary)).toBe(second.binary);

    // a migration gives the JSON that the property writes once it is loaded
    const json = migrated(old, cls);
    expect(jsonOf(nstructjs.readJSON(structuredClone(json), cls))).toEqual(json);
  });
});
