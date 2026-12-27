import type { Page } from "@playwright/test";

import { check } from "../../scripts/uxmodel/check";
import { schemaToJSON } from "../../scripts/uxmodel/json";
import type { Model } from "../../scripts/uxmodel/model";
import { unbuiltIn, undeclaredIn, type Undeclared } from "../../scripts/uxmodel/undeclared";
import type { Finding } from "../../scripts/uxmodel/check_frame";
import {
  schemaFromJSON,
  snapshotFromJSON,
  type SchemaCode,
  type SchemaJSON,
} from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import type { ControlTexts } from "../../scripts/uxmodel/review_rules";
import { ruleSetOf, type UxRules } from "../../scripts/uxmodel/rule_set";

export { TRACES_HINT, UPDATE_HINT, viewResult } from "../../buildtools/uxmodel/view_file.ts";
export type { ViewResult } from "../../buildtools/uxmodel/view_file.ts";

// The Playwright side of a reader: what a consumer's specs call to open the page that holds the
// app and its reader, read the model, and take snapshots. It imports no test framework, so each
// spec asserts with its own `expect`

/** What a reader page's functions answer, as `readApp` and `installReader` give them. */
export interface ModelOutput {
  readonly schema: SchemaJSON;
  readonly side: {
    readonly issues: readonly string[];
    readonly states: readonly string[];
    readonly text?: ControlTexts;
  };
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
  /** The app's own rules and waivers, as its rules module exports them. */
  readonly rules?: UxRules;
}

/** The model read back from its JSON form, with the rules that apply to it. */
export function modelOf(output: ModelOutput, options: CheckOptions) {
  const read = schemaFromJSON(output.schema, {
    protocols: options.protocols ?? [Selection],
    terms    : [],
  });
  return {
    read,
    model: read.model,
    rules: ruleSetOf(read.model, options.name, options.rules, { text: output.side.text ?? {} }),
  };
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
  return taken.map((t) => {
    const snapshot = snapshotFromJSON(t.read.snapshot as never, read);
    return { name: t.name, findings: check(model, rules, { snapshot }) };
  });
}

/**
 * A model read from the app, with the authored model's schema in its place. Snapshots taken and
 * checked against it hold the app to the model: what the model declares, the app must show.
 */
export function againstAuthored(output: ModelOutput, authored: Model): ModelOutput {
  return { ...output, schema: schemaToJSON(authored) };
}

/**
 * What the app has that the authored model never mentions, less what the rules' waivers excuse.
 * The other direction of drift is `againstAuthored`.
 */
export function undeclaredFor(
  output: ModelOutput,
  authored: Model,
  options: CheckOptions
): Undeclared[] {
  const { model } = modelOf(output, options);
  return undeclaredIn(authored, model, options.rules?.waivers);
}

/**
 * What the authored model declares that the app lacks: the part of the design not built yet, or
 * dropped. A design-first app starts with all of it; a built one should have none.
 */
export function unbuiltFor(
  output: ModelOutput,
  authored: Model,
  options: CheckOptions
): Undeclared[] {
  const { model } = modelOf(output, options);
  return unbuiltIn(authored, model, options.rules?.waivers);
}

/** The checker's static findings on an authored model, with no app and no snapshot. */
export function checkModel(model: Model, options: CheckOptions) {
  const findings = check(model, ruleSetOf(model, options.name, options.rules));
  const violated = findings.filter((f) => f.status === "violated");
  const counts = new Map<string, number>();
  for (const f of findings) {
    counts.set(f.status, (counts.get(f.status) ?? 0) + 1);
  }
  return {
    findings,
    violated: violated.map((f) => `${f.rule} ${f.subject}: ${f.message}`),
    problems: [...model.problems, ...model.withdrawn],
    summary : [...counts].map(([status, n]) => `${n} ${status}`).join(", "),
  };
}
