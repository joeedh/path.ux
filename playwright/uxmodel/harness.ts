import type { Page } from "@playwright/test";

import { check, rulesFor } from "../../scripts/uxmodel/check";
import type { Finding } from "../../scripts/uxmodel/check_frame";
import {
  schemaFromJSON,
  snapshotFromJSON,
  type SchemaCode,
  type SchemaJSON,
} from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { DESKTOP } from "../../scripts/uxmodel/machine";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";

export { TRACES_HINT, UPDATE_HINT, viewResult } from "../../buildtools/uxmodel/view_file.ts";
export type { ViewResult } from "../../buildtools/uxmodel/view_file.ts";

// The Playwright side of a reader: what a consumer's specs call to open the page that holds the
// app and its reader, read the model, and take snapshots. It imports no test framework, so each
// spec asserts with its own `expect`

/** What a reader page's functions answer, as `readApp` and `installReader` give them. */
export interface ModelOutput {
  readonly schema: SchemaJSON;
  readonly side: { readonly issues: readonly string[]; readonly states: readonly string[] };
  readonly problems: readonly string[];
}

export interface ReaderPage {
  /** The reader page's address. */
  readonly url: string;
  /** The window function that reads the model; `readAppModel` unless the app names it otherwise. */
  readonly read?: string;
  /** A condition, evaluated in the page, that holds once the app has drawn; defaults to the reader's own. */
  readonly ready?: () => boolean;
}

/** The window function the fixture and a new app name `readApp`'s output after. */
export const READ_MODEL = "readAppModel";

/** Opens the reader page and waits until the reader has installed its functions. */
export async function openReader(page: Page, reader: ReaderPage) {
  await page.goto(reader.url);
  await page.waitForFunction(
    reader.ready ??
      (() => typeof (window as unknown as { readSnapshot?: unknown }).readSnapshot === "function")
  );
}

/** Reads the app's model in the page. The page is driven through its states, so reload it after. */
export async function readModel(page: Page, reader: ReaderPage): Promise<ModelOutput> {
  const name = reader.read ?? READ_MODEL;
  return page.evaluate(
    (fn) => (window as unknown as Record<string, () => Promise<ModelOutput>>)[fn](),
    name
  );
}

export interface CheckOptions {
  /** The app's name, which the rule set's ids use. */
  readonly name: string;
  /** The protocols the app's claims name. */
  readonly protocols?: SchemaCode["protocols"];
}

/** The model read back from its JSON form, with the rules that apply to it. */
export function modelOf(output: ModelOutput, options: CheckOptions) {
  const read = schemaFromJSON(output.schema, {
    protocols: options.protocols ?? [Selection],
    terms    : [],
  });
  return { read, model: read.model, rules: rulesFor(read.model, options.name, houseRules) };
}

/**
 * The static tier on a model: the findings that judge a claim's bindings, which are a slot bound
 * to a term and an action bound to a command and its route. `notProved` lists those not proved.
 */
export function checkClaims(output: ModelOutput, options: CheckOptions) {
  const { model, rules } = modelOf(output, options);
  const findings = check(model, rules);
  const bindings = findings.filter(
    (f) => f.rule.startsWith("protocol:") || /\.route@/.test(f.rule)
  );
  const notProved = bindings
    .filter((f) => f.status !== "proved")
    .map((f) => `${f.rule} ${f.subject}`)
    .sort();
  return { model, findings, bindings, notProved };
}

/** One snapshot of the app, as the reader answers it. */
export interface Taken {
  readonly name: string;
  readonly read: { readonly snapshot: unknown };
}

/**
 * Takes a snapshot in each state. `enter` names the window function that puts the app in state
 * `i`, and the states are entered in order, each from where the last left the app.
 */
export async function takeSnapshots(
  page: Page,
  output: ModelOutput,
  options: { readonly enter?: string } = {}
): Promise<Taken[]> {
  const enter = options.enter ?? "enterState";
  const taken: Taken[] = [];
  for (const [i, name] of output.side.states.entries()) {
    await page.evaluate(
      ({ fn, index }) =>
        (window as unknown as Record<string, (i: number) => Promise<void>>)[fn](index),
      { fn: enter, index: i }
    );
    const read = await page.evaluate(
      (schema) =>
        (window as unknown as { readSnapshot(s: unknown): Promise<Taken["read"]> }).readSnapshot(
          schema
        ),
      output.schema
    );
    taken.push({ name, read });
  }
  return taken;
}

/** The checker's findings on each snapshot, under the desktop profile. */
export function checkSnapshots(
  output: ModelOutput,
  taken: readonly Taken[],
  options: CheckOptions
): { name: string; findings: Finding[] }[] {
  const { read, model, rules } = modelOf(output, options);
  const withProfile = { ...rules, profile: DESKTOP };
  return taken.map((t) => {
    const snapshot = snapshotFromJSON(t.read.snapshot as never, read);
    return { name: t.name, findings: check(model, withProfile, { snapshot }) };
  });
}
