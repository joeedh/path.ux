import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as nstructjs from "../../scripts/path-controller/util/nstructjs";

// The files of version 2, the layout from before properties saved their categories. Nothing writes
// that layout any more, so these cannot be made again

/** One object in both forms of nstructjs. */
export interface Saved {
  /** The struct in binary, as base64. */
  binary: string;
  json: unknown;
}

/** An object from a file older than the others, with the struct scripts it was written with. */
export interface OlderSaved extends Saved {
  schema: string;
}

interface SavedProperty extends Saved {
  /** What `toJSON` gives, and what it gives again after `loadJSON`. */
  toJSON: unknown;
  reloaded: unknown;
}

/** The contents of a file in `tests/fixtures`. */
export function readFixture<T>(name: string): T {
  const fixtures = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
  return JSON.parse(readFileSync(join(fixtures, name), "utf8")) as T;
}

/** Every case of `savedProperties.ts`, by class and state. */
export const oldProperties = readFixture<{
  schema: string;
  properties: Record<string, SavedProperty>;
}>("saved-properties-v2.json");

export const oldCarriers = readFixture<{
  schema: string;
  /** Every case of `propertyCarriers.ts`. */
  carriers: Record<string, Saved>;
  /** `buildHolder()` in a file of the `simple` framework. */
  files: Saved;
  /** Properties from before version 2, or before a field was added to it. */
  older: Record<string, OlderSaved>;
}>("saved-carriers-v2.json");

/** A manager that reads with a file's own struct scripts, as a file load does. */
export function readerOf(schema: string): nstructjs.STRUCT {
  const manager = new nstructjs.STRUCT();
  manager.parse_structs(schema);
  return manager;
}

export function bytesOf(saved: Saved): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(saved.binary, "base64"));
}

type Loadable<T> = new (...args: never[]) => T;

/** Loads an object by each way a file can hold it and an app can read it. */
export const ROUTES = {
  binary: <T>(saved: Saved, schema: string, cls: Loadable<T>): T =>
    readerOf(schema).readObject(new DataView(bytesOf(saved).buffer), cls as new () => T),

  "JSON with the file's schema": <T>(saved: Saved, schema: string, cls: Loadable<T>): T =>
    readerOf(schema).readJSON(structuredClone(saved.json), cls as new () => T),

  "migrated JSON": <T>(saved: Saved, _schema: string, cls: Loadable<T>): T =>
    nstructjs.readJSON(migrated(saved, cls), cls as new () => T),
};
export type Route = keyof typeof ROUTES;
export const ROUTE_NAMES = Object.keys(ROUTES) as Route[];

/** The JSON brought up to today's layout, which is what an app validates. */
export function migrated(saved: Saved, cls: Loadable<unknown>): unknown {
  const json = structuredClone(saved.json);
  nstructjs.migrateJSON(json, cls as new () => unknown, { version: 0 });
  return json;
}

/** What today's struct scripts refuse in `json`, or an empty string. */
export function refusal(json: unknown, cls: Loadable<unknown>): string {
  const lines: unknown[] = [];
  const log = (...args: unknown[]) => void lines.push(...args);
  return nstructjs.validateJSON(json, cls as nstructjs.StructableClass, true, false, log)
    ? ""
    : lines.join(" ") || "refused";
}
