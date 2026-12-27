import fs from "fs";
import path from "path";
import { expect, type Page } from "@playwright/test";

import { check } from "../../scripts/uxmodel/check";
import { type Finding } from "../../scripts/uxmodel/check_frame";
import { snapshotFromJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { traceFromJSON, type TraceJSON } from "../../scripts/uxmodel/json_trace";
import { measuredSizes } from "../../scripts/uxadapter/sizes";
import { type SnapshotRead } from "../../scripts/uxadapter/snapshot";
import { paintDesktopRules } from "../../paint/uxmodel/rules";
import { type ControlTexts } from "../../scripts/uxmodel/review_rules";
import { screenPasses } from "./app";
import { startRecording, type RecorderWindow } from "./uxmodel_recorder_session";
import { readSchema } from "./uxmodel_run";
import { openReader } from "./uxmodel_states";

// The sessions that follow the UX review's steps, one for each finding a trace or a snapshot can
// show. Each input is let settle before the next, a press included, and each session is checked
// with the paint app's desktop rule set (paint/uxmodel/rules.ts)

const TRACE_DIR = process.env.UXMODEL_TRACES ?? "paint/artifacts/uxmodel/traces";

type ReviewWindow = Omit<RecorderWindow, "readPaintModel"> & {
  readPaintModel(): Promise<{ schema: SchemaJSON; side: { text: ControlTexts } }>;
  readSnapshot(schema: SchemaJSON): Promise<SnapshotRead>;
};

/** The app as the reader reads it: the schema, and the text each control showed. */
export interface AppRead {
  readonly schema: SchemaJSON;
  readonly text: ControlTexts;
}

export async function readApp(page: Page): Promise<AppRead> {
  await openReader(page);
  const out = await page.evaluate(() => (window as unknown as ReviewWindow).readPaintModel());
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  fs.writeFileSync(path.join(TRACE_DIR, "text.json"), JSON.stringify(out.side.text));
  return { schema: out.schema, text: out.side.text };
}

/** The findings of the paint app's desktop rule set, over the read model alone or with evidence. */
function findingsOn(app: AppRead, evidence: (read: ReturnType<typeof readSchema>) => object) {
  const read = readSchema(app.schema);
  return check(read.model, paintDesktopRules(read.model, app.text), evidence(read));
}

/** The rule set's findings on the model alone. */
export function staticFindings(app: AppRead): Finding[] {
  return findingsOn(app, () => ({}));
}

/** A snapshot of the page now, with the sizes it measured, and the rule set's findings on it. */
export async function snapshotFindings(page: Page, app: AppRead): Promise<Finding[]> {
  await screenPasses(page);
  const taken = await page.evaluate(
    (s) => (window as unknown as ReviewWindow).readSnapshot(s),
    app.schema
  );
  const sized = measuredSizes(app.schema, [{ state: "now", sizes: taken.sizes }]);
  const read = readSchema(sized.schema);
  const snapshot = snapshotFromJSON(taken.snapshot, read);
  return check(read.model, paintDesktopRules(read.model, app.text), { snapshot });
}

/** Starts recording a session on a fresh page, after its setup. */
export function startSession(page: Page, app: AppRead, setup?: () => Promise<void>) {
  return startRecording(page, app.schema, setup);
}

type Open = { open?: unknown };

/** Runs one input and waits until the recorder has closed it, which it does once it settles. */
export async function step(page: Page, run: () => Promise<unknown>) {
  const count = () =>
    page.evaluate(() => (window as unknown as ReviewWindow).uxRecorder.inputs().length);
  const before = await count();
  await run();
  await expect
    .poll(
      () =>
        page.evaluate((before) => {
          const recorder = (window as unknown as ReviewWindow).uxRecorder;
          const open = (recorder.current() as Open).open;
          return recorder.inputs().length > before && open === undefined;
        }, before),
      { message: "the input recorded and settled", timeout: 15_000 }
    )
    .toBe(true);
}

/**
 * Stops the recorder, writes the trace as `review-<name>`, reads it back as Node does, and checks
 * it with the rule set. Every input of the session has to have settled, apart from those `held`
 * matches: the steps inside a press on a control, which the recorder closes only at the release.
 */
export async function finishSession(page: Page, app: AppRead, name: string, held?: RegExp) {
  await page.evaluate(() => (window as unknown as ReviewWindow).uxRecorder.stop());
  const json = await page.evaluate(() => (window as unknown as ReviewWindow).uxRecorder.trace());
  const text = JSON.stringify(json);
  const file = `review-${name.replace(/[^A-Za-z0-9]+/g, "-").replace(/-$/, "")}`;
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  fs.writeFileSync(path.join(TRACE_DIR, `${file}.json`), text);
  fs.writeFileSync(path.join(TRACE_DIR, "schema.json"), JSON.stringify(app.schema));
  const read = readSchema(app.schema);
  const trace = traceFromJSON(JSON.parse(text) as TraceJSON, read);
  const unsettled = trace.flatMap((e, i) =>
    e.settled === false && held?.test(e.input) !== true ? [`${i} ${e.input}`] : []
  );
  expect(unsettled, `${name}: inputs that had not settled`).toEqual([]);
  const findings = check(read.model, paintDesktopRules(read.model, app.text), { trace });
  return { trace, findings, model: read.model };
}

/** The subjects of a rule's results with a status, for a rule id or the start of one. */
export function subjects(findings: readonly Finding[], rule: string, status = "violated") {
  return findings
    .filter((f) => (f.rule === rule || f.rule.startsWith(`${rule}:`)) && f.status === status)
    .map((f) => f.subject)
    .sort();
}

/** One line for each result, to read while writing a session. */
export function findingLines(findings: readonly Finding[]) {
  return findings
    .filter((f) => f.status !== "proved")
    .map((f) => `${f.status} | ${f.rule} | ${f.subject} | ${f.message}`)
    .sort();
}
