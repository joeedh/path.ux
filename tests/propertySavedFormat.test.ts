import { describe, expect, test } from "vitest";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import type { ToolPropertyBase } from "../scripts/path-controller/toolsys/toolprop";
import { bytesOf, oldProperties as fixture, readerOf } from "./support/oldPropertyFiles";
import { PROPERTY_CASES } from "./support/savedProperties";

// Pins what a property writes to a file. The fixture holds bytes and JSON written before the
// property categories (documentation/plans/property-categories.md), which keep the format

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const binaryOf = (prop: ToolPropertyBase) =>
  Buffer.from(nstructjs.manager.writeObject([], prop)).toString("base64");
const jsonOf = (prop: ToolPropertyBase) => plain(nstructjs.writeJSON(prop));

const cases = Object.entries(PROPERTY_CASES).flatMap(([name, { fresh, changed }]) => [
  { name: `${name}, fresh`, fresh, build: fresh },
  { name: `${name}, changed`, fresh, build: changed },
]);

describe("a saved property", () => {
  const file = readerOf(fixture.schema);

  test.each(cases)("$name: writes what it always has", ({ name, build }) => {
    const saved = fixture.properties[name];
    expect(jsonOf(build())).toEqual(saved.json);
    expect(binaryOf(build())).toBe(saved.binary);
    expect(plain(build().toJSON())).toEqual(saved.toJSON);
  });

  test.each(cases)("$name: loads, and writes the same again", ({ name, fresh }) => {
    const saved = fixture.properties[name];
    const cls = fresh().constructor as new () => ToolPropertyBase;

    const fromBinary = file.readObject(new DataView(bytesOf(saved).buffer), cls);
    expect(binaryOf(fromBinary)).toBe(saved.binary);

    const fromJSON = nstructjs.readJSON(structuredClone(saved.json), cls);
    expect(jsonOf(fromJSON)).toEqual(saved.json);

    const reloaded = fresh().loadJSON(structuredClone(saved.toJSON) as Record<string, unknown>);
    expect(plain(reloaded.toJSON())).toEqual(saved.reloaded);
  });
});
