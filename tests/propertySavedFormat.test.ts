import { describe, expect, test } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import type { ToolPropertyBase } from "../scripts/path-controller/toolsys/toolprop";
import { PROPERTY_CASES } from "./support/savedProperties";

// Pins what a property writes to a file. The fixture holds bytes and JSON written before the
// property categories (documentation/plans/property-categories.md), which keep the format

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures/saved-properties.json");

interface SavedProperty {
  /** The struct in binary, as base64. */
  binary: string;
  /** The struct in nstructjs's JSON form. */
  json: unknown;
  /** What `toJSON` gives, and what it gives again after `loadJSON`. */
  toJSON: unknown;
  reloaded: unknown;
}

interface Fixture {
  /** The struct scripts the bytes were written with, as a file carries them. */
  schema: string;
  properties: Record<string, SavedProperty>;
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const binaryOf = (prop: ToolPropertyBase) =>
  Buffer.from(nstructjs.manager.writeObject([], prop)).toString("base64");
const jsonOf = (prop: ToolPropertyBase) => plain(nstructjs.writeJSON(prop));

const cases = Object.entries(PROPERTY_CASES).flatMap(([name, { fresh, changed }]) => [
  { name: `${name}, fresh`, fresh, build: fresh },
  { name: `${name}, changed`, fresh, build: changed },
]);

function save(): Fixture {
  const properties = Object.fromEntries(
    cases.map(({ name, fresh, build }) => {
      const toJSON = plain(build().toJSON()) as Record<string, unknown>;
      const reloaded = plain(fresh().loadJSON(structuredClone(toJSON)).toJSON());
      return [name, { binary: binaryOf(build()), json: jsonOf(build()), toJSON, reloaded }];
    })
  );
  return { schema: nstructjs.write_scripts(nstructjs.manager), properties };
}

if (process.env.UPDATE_SAVED_PROPERTIES) {
  writeFileSync(FIXTURE, JSON.stringify(save(), null, 1) + "\n");
}

const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;

describe("a saved property", () => {
  const file = new nstructjs.STRUCT();
  file.parse_structs(fixture.schema);

  test.each(cases)("$name: writes what it always has", ({ name, build }) => {
    const saved = fixture.properties[name];
    expect(jsonOf(build())).toEqual(saved.json);
    expect(binaryOf(build())).toBe(saved.binary);
    expect(plain(build().toJSON())).toEqual(saved.toJSON);
  });

  test.each(cases)("$name: loads, and writes the same again", ({ name, fresh }) => {
    const saved = fixture.properties[name];
    const cls = fresh().constructor as new () => ToolPropertyBase;

    const bytes = new Uint8Array(Buffer.from(saved.binary, "base64"));
    const fromBinary = file.readObject(new DataView(bytes.buffer), cls);
    expect(binaryOf(fromBinary)).toBe(saved.binary);

    const fromJSON = nstructjs.readJSON(structuredClone(saved.json), cls);
    expect(jsonOf(fromJSON)).toEqual(saved.json);

    const reloaded = fresh().loadJSON(structuredClone(saved.toJSON) as Record<string, unknown>);
    expect(plain(reloaded.toJSON())).toEqual(saved.reloaded);
  });
});
