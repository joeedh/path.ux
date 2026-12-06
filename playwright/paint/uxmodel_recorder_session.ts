import fs from "fs";
import path from "path";
import { expect, type Page } from "@playwright/test";

import { check } from "../../scripts/uxmodel/check";
import { type Finding } from "../../scripts/uxmodel/check_frame";
import { QuietRefusal } from "../../scripts/uxmodel/library";
import { type SchemaJSON } from "../../scripts/uxmodel/json";
import { traceFromJSON, type TraceJSON } from "../../scripts/uxmodel/json_trace";
import { type TraceEvent, type TraceState } from "../../scripts/uxmodel/trace";
import { screenPasses } from "./app";
import { canvasInstance, canvasViews } from "./uxmodel_canvases";
import { termValues } from "./uxmodel_dom";
import { RESULTS, STATIC } from "./uxmodel_recorder_results";
import { readSchema, runRules } from "./uxmodel_run";
import { openReader } from "./uxmodel_states";

// Recorded sessions of the paint app, and the comparisons that hold a trace to what the session
// did and what Playwright reads from the page by itself. The traces go to UXMODEL_TRACES, or
// paint/artifacts/uxmodel/traces

const TRACE_DIR = process.env.UXMODEL_TRACES ?? "paint/artifacts/uxmodel/traces";

export type InputSummary = {
  input: string;
  command?: string;
  instance?: string;
  takenBy: string;
  settled?: boolean;
};

export type RecorderWindow = {
  readPaintModel(): Promise<{ schema: SchemaJSON }>;
  useMemoryClipboard(delay?: number): void;
  toolActivity: { settled(): boolean };
  uxRecorder: {
    start(schema: SchemaJSON, timeout?: number): void;
    stop(): void;
    trace(): TraceJSON;
    inputs(): InputSummary[];
    notes(): {
      closedBy?: string;
      causedBy?: number;
      tools: { written?: string; route: string; ended?: string }[];
    }[];
    stats(): { reads: { total: number; distinct: number }; distinct: number };
    current(): Record<string, unknown>;
  };
};

const recorder = (page: Page) => ({
  inputs: () => page.evaluate(() => (window as unknown as RecorderWindow).uxRecorder.inputs()),
});

/** The schema of the app, read on a page that is then loaded afresh. */
export async function readModel(page: Page): Promise<SchemaJSON> {
  await openReader(page);
  const out = await page.evaluate(() => (window as unknown as RecorderWindow).readPaintModel());
  return out.schema;
}

/** Loads a fresh page, puts it in a state with no input recorded, and starts the recorder. */
export async function startRecording(
  page: Page,
  schema: SchemaJSON,
  setup?: () => Promise<void>,
  timeout?: number
) {
  await openReader(page);
  await page.evaluate(() => (window as unknown as RecorderWindow).useMemoryClipboard());
  await setup?.();
  // the editors show the setup once an update pass reaches them, and the first state read is then
  await screenPasses(page);
  await page.evaluate(
    ({ schema, timeout }) =>
      (window as unknown as RecorderWindow).uxRecorder.start(schema, timeout),
    { schema, timeout }
  );
}

/**
 * Waits until the recorder has closed an input matching `input` after `from`, and answers its
 * index. An input closes once it settles, or when the next input arrives.
 */
export async function recorded(page: Page, input: string | RegExp, from: number): Promise<number> {
  let index = -1;
  await expect
    .poll(
      async () => {
        const list = await recorder(page).inputs();
        index = list.findIndex(
          (entry, i) =>
            i >= from &&
            (typeof input === "string" ? entry.input === input : input.test(entry.input))
        );
        return index;
      },
      { message: `an input ${String(input)} recorded from ${from}`, timeout: 10_000 }
    )
    .toBeGreaterThanOrEqual(0);
  return index;
}

/** The count of inputs recorded so far. */
export async function inputCount(page: Page) {
  return (await recorder(page).inputs()).length;
}

const VALUE_PATHS = ["doc.layers", "doc.activeLayer", "tools.brush.radius", "toolstack.cur"];
const VIEW_FIELDS = ["zoom", "panX", "panY", "spaceDown"] as const;

/** What Playwright reads of the page by itself: some terms, and each canvas's view by instance. */
export interface PageRead {
  readonly values: Record<string, string>;
  readonly views: Record<string, Record<(typeof VIEW_FIELDS)[number], number | boolean>>;
}

export async function readPage(page: Page): Promise<PageRead> {
  const values = await termValues(page, VALUE_PATHS);
  const views = Object.fromEntries(
    (await canvasViews(page)).map((v) => [
      canvasInstance(v.areaId),
      { zoom: v.zoom, panX: v.panX, panY: v.panY, spaceDown: v.spaceDown },
    ])
  );
  return { values, views };
}

/** What a session knows of one input it made, and what Playwright read around it. */
export interface Expected {
  index: number;
  input: string;
  command?: string;
  instance?: string;
  /** What took the input, where the session knows. */
  takenBy?: string | RegExp;
  /** Whether the command, or with none a tool of the input, ran; and the refusal's text. */
  ran?: boolean;
  refusal?: string;
  /** Terms the input must have notified. */
  notifies?: readonly string[];
  before: PageRead;
  /** Read once the input settled. */
  after: PageRead;
}

/** A value of a trace state as JSON, a set written as its members in order. */
function plain(value: unknown): string {
  return JSON.stringify(value instanceof Set ? [...value] : value);
}

// where a trace state disagrees with what Playwright read, term by term and canvas by canvas
function stateDisagrees(at: string, side: string, state: TraceState, read: PageRead): string[] {
  const out: string[] = [];
  for (const [p, value] of Object.entries(read.values)) {
    const term = [...state.values.keys()].find((t) => t.path === p);
    const got = term === undefined ? undefined : plain(state.values.get(term));
    if (got !== value) {
      out.push(`${at}: ${p} is ${got} ${side}, and the page shows ${value}`);
    }
  }
  const recordedIds = (state.instances ?? []).map((r) => r.id).sort();
  if (plain(recordedIds) !== plain(Object.keys(read.views).sort())) {
    out.push(
      `${at}: the instances ${side} are ${plain(recordedIds)}, and the page has ${plain(Object.keys(read.views).sort())}`
    );
  }
  for (const [instance, view] of Object.entries(read.views)) {
    const record = state.instances?.find((r) => r.id === instance);
    for (const field of VIEW_FIELDS) {
      const term = [...(record?.values.keys() ?? [])].find(
        (t) => t.path === `canvases[n].${field}`
      );
      const got = term === undefined ? undefined : record!.values.get(term);
      if (got !== view[field]) {
        out.push(
          `${at}: ${field} of ${instance} is ${String(got)} ${side}, and the editor shows ${String(view[field])}`
        );
      }
    }
  }
  return out;
}

// the canvases whose view Playwright saw change across an input
function changedViews(want: Expected): string[] {
  return Object.keys(want.after.views).filter(
    (id) => plain(want.after.views[id]) !== plain(want.before.views[id])
  );
}

/**
 * Where the trace disagrees with what the session knows and Playwright read: the input, its
 * command, instance, taker, outcome and notifications, and the states before and after it. A
 * notification about a canvas must name the canvas whose view changed, and no other.
 */
export function disagreements(
  trace: readonly TraceEvent[],
  expected: readonly Expected[]
): string[] {
  const out: string[] = [];
  for (const want of expected) {
    const event = trace[want.index];
    const at = `input ${want.index} (${want.input})`;
    if (event === undefined) {
      out.push(`${at}: not recorded`);
      continue;
    }
    if (event.input !== want.input) {
      out.push(`${at}: recorded as ${event.input}`);
    }
    if (event.command !== want.command) {
      out.push(
        `${at}: the command recorded is ${event.command}, and the session ran ${want.command}`
      );
    }
    if (want.instance !== undefined && event.instance !== want.instance) {
      out.push(`${at}: recorded in ${event.instance}, and the session acted in ${want.instance}`);
    }
    const taker = want.takenBy;
    if (
      taker !== undefined &&
      (typeof taker === "string" ? event.takenBy !== taker : !taker.test(event.takenBy))
    ) {
      out.push(`${at}: recorded taken by ${event.takenBy}, and the session knows ${String(taker)}`);
    }
    if (want.ran !== undefined && event.ran !== want.ran) {
      out.push(`${at}: recorded ran ${event.ran}, and the session saw ran ${want.ran}`);
    }
    if (want.ran !== undefined && event.refusal !== want.refusal) {
      out.push(`${at}: recorded refusal ${event.refusal}, and the app showed ${want.refusal}`);
    }
    for (const term of want.notifies ?? []) {
      if (!event.notified.includes(term)) {
        out.push(`${at}: ${term} is not among the notified ${plain(event.notified)}`);
      }
    }
    const notifiedViews = [
      ...new Set(
        event.notified
          .filter((n) => n.startsWith("canvases[n].") && n.includes("@"))
          .map((n) => n.slice(n.indexOf("@") + 1))
      ),
    ].sort();
    // a notification may change nothing, but a canvas whose view changed must be notified as itself
    const unnamed = changedViews(want).filter((id) => !notifiedViews.includes(id));
    if (event.settled !== false && unnamed.length > 0) {
      out.push(
        `${at}: the views of ${plain(unnamed)} changed, and the canvases notified are ${plain(notifiedViews)}`
      );
    }
    out.push(...stateDisagrees(at, "before", event.before, want.before));
    if (event.settled !== false) {
      out.push(...stateDisagrees(at, "after", event.after, want.after));
    }
  }
  return out;
}

/** A session that keeps each input settled before the next, comparing each with the page. */
export function actor(page: Page, expected: Expected[]) {
  let from = 0;
  return async (
    input: string,
    want: Omit<Expected, "index" | "input" | "before" | "after">,
    run: () => Promise<void>
  ) => {
    const before = await readPage(page);
    await run();
    const index = await recorded(page, input, from);
    from = index + 1;
    // a key's own input is recorded first, the effects of what it ran in the passes after it
    await screenPasses(page);
    expected.push({ index, input, ...want, before, after: await readPage(page) });
    return index;
  };
}

/** A state's owners by instance id, "" for a machine of no instanced scope. */
export function ownersOf(state: TraceState): Record<string, string> {
  const out: Record<string, string> = {};
  if (state.owner !== undefined) {
    out[""] = state.owner;
  }
  for (const record of state.instances ?? []) {
    if (record.owner !== undefined) {
      out[record.id] = record.owner;
    }
  }
  return out;
}

/** Stops the recorder, writes its trace and reads it back as Node sees it. */
export async function finish(page: Page, schema: SchemaJSON, name: string) {
  await page.evaluate(() => (window as unknown as RecorderWindow).uxRecorder.stop());
  const json = await page.evaluate(() => (window as unknown as RecorderWindow).uxRecorder.trace());
  const notes = await page.evaluate(() => (window as unknown as RecorderWindow).uxRecorder.notes());
  const stats = await page.evaluate(() => (window as unknown as RecorderWindow).uxRecorder.stats());
  fs.mkdirSync(TRACE_DIR, { recursive: true });
  const text = JSON.stringify(json);
  fs.writeFileSync(path.join(TRACE_DIR, `${name}.json`), text);
  fs.writeFileSync(path.join(TRACE_DIR, "schema.json"), JSON.stringify(schema));
  const read = readSchema(schema);
  const trace = traceFromJSON(JSON.parse(text) as TraceJSON, read).map((event) => ({
    ...event,
    owners: { before: ownersOf(event.before), after: ownersOf(event.after) },
  }));
  return { trace, model: read.model, notes, stats, bytes: text.length };
}

export type Finished = Awaited<ReturnType<typeof finish>>;

/** Whether a result is one the trace's evidence withdrew: unverified, with the reason after `, but`. */
export function withdrawn(f: Finding): boolean {
  return f.status === "unverified" && f.message.includes(", but ");
}

/** Why an unverified result of a trace was left undecided, in four kinds. */
export function unverifiedReason(
  f: Finding
): "unknown taker" | "not settled" | "no instance named" | "other" {
  const m = f.message;
  if (/taker the trace does not name|do(es)? not say what took/.test(m)) {
    return "unknown taker";
  }
  if (/had not settled|still running|not settled/.test(m)) {
    return "not settled";
  }
  if (/names no instance|no instance (is )?named|not say which instance/.test(m)) {
    return "no instance named";
  }
  return "other";
}

/**
 * The checker's findings on a trace with the house rules and the library's quiet refusal, as a list
 * to classify.
 */
export function traceFindings(model: Parameters<typeof check>[0], trace: readonly TraceEvent[]) {
  const findings = check(model, runRules(model, [QuietRefusal]), { trace });
  const text = (f: Finding) => `${f.rule} ${f.subject}: ${f.message}`;
  const unverified: Record<string, number> = {};
  for (const f of findings.filter((f) => f.status === "unverified" && f.tier === "trace")) {
    const reason = unverifiedReason(f);
    unverified[reason] = (unverified[reason] ?? 0) + 1;
  }
  return {
    findings,
    counts: findings.reduce<Record<string, number>>(
      (n, f) => ((n[f.status] = (n[f.status] ?? 0) + 1), n),
      {}
    ),
    violated: findings
      .filter((f) => f.status === "violated")
      .map(text)
      .sort(),
    withdrawn: findings.filter(withdrawn).map(text).sort(),
    unverified,
    problems: [...model.problems].sort(),
  };
}

/**
 * Holds a session's results to its entry in `RESULTS`: the exact `violated` results, withdrawals
 * and model problems, the static ones included. The results are written beside the trace.
 */
export function expectResults(name: string, done: Finished) {
  const found = traceFindings(done.model, done.trace);
  const unverified = found.unverified;
  fs.mkdirSync(path.join(TRACE_DIR, "results"), { recursive: true });
  fs.writeFileSync(
    path.join(TRACE_DIR, "results", `${name}.json`),
    JSON.stringify(
      {
        violated : found.violated,
        withdrawn: found.withdrawn,
        problems : found.problems,
        unverified,
        undecided: found.findings
          .filter((f) => f.status === "unverified" && f.tier === "trace")
          .map((f) => `${unverifiedReason(f)} | ${f.rule} ${f.subject}: ${f.message}`),
      },
      null,
      1
    )
  );
  const own = RESULTS[name] ?? {};
  const keys = (...tables: (Readonly<Record<string, string>> | undefined)[]) =>
    tables.flatMap((table) => Object.keys(table ?? {})).sort();
  // what an unsettled input waited on is the first pending thing when the next input came, which
  // timing decides, so a withdrawal is compared without it
  const unnamed = (list: readonly string[]) =>
    list.map((text) => text.replace(/: it was waiting on .*$/, ": it was waiting on …")).sort();
  expect(found.violated, `${name}: violated`).toEqual(keys(STATIC.violated, own.violated));
  expect(unnamed(found.withdrawn), `${name}: withdrawn`).toEqual(
    unnamed(keys(STATIC.withdrawn, own.withdrawn))
  );
  expect(found.problems, `${name}: model problems`).toEqual(keys(STATIC.problems));
  return found;
}

/** Logs a session's inputs, its cost, and the checker's findings to classify. */
export function report(name: string, done: Finished) {
  const { trace, model, notes, stats, bytes } = done;
  const found = traceFindings(model, trace);
  console.log(
    JSON.stringify(
      {
        inputs: trace.map(
          (e, i) =>
            `${i} ${e.input} | ${e.takenBy} | ${e.command ?? "-"} ran ${e.ran} ${e.refusal ?? ""} | ${e.instance ?? "-"} | settled ${e.settled} | ${notes[i]?.closedBy} | ${e.notified.join(",")}`
        ),
        stats,
        bytes,
        counts    : found.counts,
        violated  : found.violated,
        withdrawn : found.withdrawn,
        unverified: found.unverified,
        problems  : found.problems,
      },
      null,
      1
    ).replace(/^/, `session ${name}: `)
  );
}
