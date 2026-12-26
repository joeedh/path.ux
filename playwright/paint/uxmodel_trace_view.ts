import fs from "fs";
import path from "path";
import { expect } from "@playwright/test";

import { check, type RuleSet } from "../../scripts/uxmodel/check";
import {
  commandWritesId,
  exclusiveGestureId,
  handlerClaimsOf,
  profileId,
  type Finding,
} from "../../scripts/uxmodel/check_frame";
import { snapshotFromJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { traceFromJSON, type TraceJSON } from "../../scripts/uxmodel/json_trace";
import { implId, type Model } from "../../scripts/uxmodel/model";
import { SPEC_TRACE_DIR, type SpecTraceTest } from "./spec_traces";
import { coverageText, type Coverage, traceCoverage } from "./uxmodel_trace_coverage";
import { RESULTS } from "./uxmodel_recorder_results";
import { withdrawn as isWithdrawn } from "./uxmodel_recorder_session";
import { readSchema, type Taken } from "./uxmodel_run";
import { TRACES_HINT, viewResult } from "../../buildtools/uxmodel/view_file";

// A run of a rule set in Node over the paint specs' traces, the recorder's sessions and the
// snapshots of step 4.4, kept as a view that does not vary with timing, with a report beside the
// traces that does. uxmodel_trace_run.spec.ts runs it for each rule set

export const SESSIONS = process.env.UXMODEL_TRACES ?? "paint/artifacts/uxmodel/traces";
const SNAPSHOTS = process.env.UXMODEL_SNAPSHOTS ?? "paint/artifacts/uxmodel/snapshots";

/** A body of evidence and the name the view gives it. */
export type Source =
  { name: string; trace: TraceJSON } | { name: string; snapshot: Taken["read"]["snapshot"] };

const readJSON = <T>(file: string): T => JSON.parse(fs.readFileSync(file, "utf8")) as T;
const jsonIn = (dir: string) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".json") && !f.startsWith("schema") && f !== "text.json")
        .sort()
    : [];

/**
 * The recorder's sessions, without those that plant a fault in the recorder, and without the
 * sessions that follow the UX review unless `review` asks for them.
 */
function sessionSources(review: boolean): Source[] {
  return jsonIn(SESSIONS)
    .filter((f) => !/planted|^(keys|canvas|paste)-(?!unplanted)/.test(f))
    .filter((f) => review || !f.startsWith("review-"))
    .map((f) => ({
      name : `session ${f.replace(/\.json$/, "")}`,
      trace: readJSON(path.join(SESSIONS, f)),
    }));
}

/** The paint specs' traces in a folder, one for each page load of a test. */
export function specSources(dir = SPEC_TRACE_DIR): Source[] {
  return jsonIn(dir).map((f) => {
    const { test, trace } = readJSON<{ test: SpecTraceTest; trace: TraceJSON }>(path.join(dir, f));
    const load = test.part > 0 ? ` (load ${test.part + 1})` : "";
    const fault = test.fault ? " [pinned fault]" : "";
    return { name: `spec ${test.file}: ${test.title}${load}${fault}`, trace };
  });
}

function snapshotSources(): Source[] {
  return jsonIn(SNAPSHOTS).map((f) => {
    const taken = readJSON<Taken>(path.join(SNAPSHOTS, f));
    return { name: `snapshot ${taken.name}`, snapshot: taken.read.snapshot };
  });
}

/** A message with the parts that vary with timing taken out: input numbers, waits and counts. */
function stableMessage(message: string): string {
  return message
    .replace(/: it was waiting on .*$/, "")
    .replace(/\binputs? \d+\b/g, "input n")
    .replace(/\b\d+ of \d+ input\(s\)/g, "some input(s)")
    .replace(/\b\d+ (key )?input\(s\)/g, "some $1input(s)");
}

const SETTLING = "an input had not settled";
const RUNNING = "a tool was still running";
const BETWEEN = "something changed between two inputs";
/** The kinds of reason that turn on how fast the inputs came, which differ from run to run. */
const TIMED = new Set([SETTLING, RUNNING, BETWEEN]);

/** The kind of reason an unverified result gives, in words that do not vary with timing. */
function reasonKind(f: Finding): string {
  const m = f.message;
  const kinds: [RegExp, string][] = [
    [/had not settled/, SETTLING],
    [/was still running when the input was recorded/, RUNNING],
    [
      /do(es)? not say what took|taker the trace does not name/,
      "the trace does not say what took an input",
    ],
    // code of the test's own that ran before or after the input before it had settled
    [/changed in the gap before this input/, BETWEEN],
    [/names no instance/, "the input names no instance"],
    [/an input the language has no word for/, "an input the language has no word for"],
    [/a modifier alone/, "a modifier alone, which no keymap binds"],
    [
      /the (control|field) \S+ (declares no writes|is a member of)|the model has no node/,
      "a control or field that declares no writes",
    ],
    [
      /no row of \S+ matched|has no handler|which the input does not record|does not name the row/,
      "a machine row with nothing declared",
    ],
    [/nothing of the model declares what/, "a keymap with no command, focus or an opener"],
    [/declares no writes/, "a handler or command declares no writes"],
    [/pending on one side only/, "an answer pending on one side only"],
    [/recorded on one side only/, "a term recorded on one side only"],
    [/no recorded input was compared|does not test it/, "nothing in the trace to test"],
    [/the snapshot does not show the control/, "the control is not shown in the snapshot"],
    [/has asked whether .* and has no answer/, "an answer pending in the snapshot"],
    [
      /only when a (snapshot|trace) is supplied|no snapshot was supplied/,
      "the evidence is of the other kind",
    ],
    [/decided in opaque code|code the model cannot read/, "code the model cannot read"],
    [/the snapshot does not record this state/, "a term the snapshot does not record"],
    [/the app holds no /, "state the app does not hold"],
  ];
  return kinds.find(([re]) => re.test(m))?.[1] ?? `other: ${stableMessage(m).slice(0, 100)}`;
}

/** The findings of one body of evidence. */
function findingsOf(source: Source, schemaRead: ReturnType<typeof readSchema>, rules: RuleSet) {
  const { model } = schemaRead;
  if ("trace" in source) {
    const trace = traceFromJSON(source.trace, schemaRead);
    return { findings: check(model, rules, { trace }), trace };
  }
  const snapshot = snapshotFromJSON(source.snapshot, schemaRead);
  return { findings: check(model, rules, { snapshot }), trace: undefined };
}

type Found = { name: string; findings: readonly Finding[] };

const WAIVED = "; waived: ";

/**
 * The waived results, one line each: the rule, the subject and the waiver's reason. Only a result
 * found without a trace is listed, so no line turns on which inputs settled.
 */
export function waivedLines(all: readonly { findings: readonly Finding[] }[]): string[] {
  const waived = all.flatMap(({ findings }) =>
    findings.filter((f) => f.status === "waived" && f.tier !== "trace")
  );
  const line = (f: Finding) =>
    `${f.rule} | ${f.subject} | ${f.message.slice(f.message.indexOf(WAIVED) + WAIVED.length)}`;
  return [...new Set(waived.map(line))].sort();
}

const findingKey = (f: Finding) =>
  `${isWithdrawn(f) ? "withdrawn" : "violated"} | ${f.rule} | ${stableMessage(f.subject)} | ${stableMessage(f.message)}`;

/** Each violated result or withdrawal, by its key, with the sources it occurs in. */
function keptFindings(all: readonly Found[], keep: (source: string, f: Finding) => boolean) {
  const kept = new Map<string, Set<string>>();
  for (const { name, findings } of all) {
    for (const f of findings.filter((f) => keep(name, f))) {
      const where = kept.get(findingKey(f)) ?? new Set<string>();
      where.add(name);
      kept.set(findingKey(f), where);
    }
  }
  return kept;
}

function keptText(kept: Map<string, Set<string>>, everywhere: number): string[] {
  return [...kept.keys()].sort().flatMap((key) => {
    const where = [...kept.get(key)!].sort();
    return [
      key,
      ...(where.length === everywhere ? ["  in every session"] : where.map((w) => `  in ${w}`)),
    ];
  });
}

/**
 * Whether a source's withdrawals are its own and not timing's: only a recorder session whose
 * spec holds its withdrawals to a list. Elsewhere an input is unsettled where the next one came
 * before the app settled, so which results are withdrawn follows timing.
 */
function asserted(source: string): boolean {
  const session = /^session (.+)$/.exec(source)?.[1];
  return session !== undefined && RESULTS[session]?.withdrawn !== undefined;
}

/** The checks a trace or a snapshot brings with it, which are no rule of the rule set. */
const CONFORMANCE = [
  "conformance.controls",
  "conformance.declared-change",
  "conformance.keys",
  "conformance.kinds",
  "conformance.machines",
  "conformance.opaque-reads",
  "conformance.presence",
  "conformance.requires",
  "conformance.takers",
  "conformance.watched",
  "conformance.writes",
];

/**
 * Every rule the run applies, whether or not it gave a finding: the rule set, each claim's
 * protocol check, the model's guarantees about its machines and commands, the conformance checks,
 * and the model's own check.
 */
function ruleIds(model: Model, rules: RuleSet): string[] {
  const machines = [...model.machines.keys()];
  const claims = model.implementations.map(
    (impl) => `protocol:${impl.protocol.name}@${implId(impl)}`
  );
  const declaring = [...model.commands.values()].filter((command) => command.writes !== undefined);
  return [
    ...new Set([
      ...rules.rules.map((rule) => rule.id),
      ...claims,
      ...machines.map(exclusiveGestureId),
      ...handlerClaimsOf(model, machines),
      ...declaring.map((command) => commandWritesId(command.id)),
      // the profile's assumptions are checked on a trace, as an invariant is
      ...(rules.profile === undefined || rules.profile.assume.length === 0
        ? []
        : [profileId(rules.profile)]),
      ...CONFORMANCE,
      "well-formed",
    ]),
  ];
}

/**
 * The kept view: the results that do not vary with timing, each with the sessions it occurs in.
 * Nothing here turns on whether an input settled, apart from a `violated` result that needs a
 * settled input to be found at all.
 */
function viewText(
  run: ViewRun,
  all: readonly Found[],
  problems: readonly string[],
  ids: readonly string[]
) {
  const report = path.basename(run.report);
  const again =
    run.spec === undefined
      ? "UXMODEL_TRACE_RUN=1 UPDATE_VIEWS=1 (playwright/paint/uxmodel_trace_run.spec.ts)"
      : `UPDATE_VIEWS=1 (${run.spec})`;
  const kept = keptFindings(
    all,
    (source, f) => f.status === "violated" || (isWithdrawn(f) && asserted(source))
  );
  const broken = new Set(
    all.flatMap(({ name, findings }) =>
      findings
        .filter(
          (f) =>
            f.status === "violated" || f.status === "waived" || (isWithdrawn(f) && asserted(name))
        )
        .map((f) => f.rule)
    )
  );
  const unverified = new Set(
    all.flatMap(({ findings }) =>
      findings
        .filter((f) => f.status === "unverified" && !isWithdrawn(f))
        .map((f) => [f.rule, reasonKind(f)])
        .filter(([, kind]) => !TIMED.has(kind))
        .map(([rule, kind]) => `${rule} | ${kind}`)
    )
  );
  const lines = [
    `# ${run.title} on the paint app: what does not vary with timing.`,
    `# Regenerate with ${again}`,
    "# A session is a paint spec's page load, a recorder session, or a snapshot of step 4.4.",
    "# Withdrawals that timing decides, and how many sessions decided each rule, are in",
    `# ${report} beside the traces.`,
    "",
    "## violated, and the withdrawals a recorder session asserts, with the sessions of each",
    ...keptText(kept, all.length),
    "",
    "## waived: the rule, the subject and the waiver's reason",
    ...waivedLines(all),
    "",
    "## model problems",
    ...[...problems].sort(),
    "",
    "## rules applied that were never violated or waived, nor withdrawn where a recorder session asserts it",
    ...ids.filter((id) => !broken.has(id)).sort((a, b) => a.localeCompare(b)),
    "",
    "## unverified: the rule and the kind of reason",
    `# Any rule over a trace may be left undecided at an input, in any run, because ${[...TIMED].join(" or ")}.`,
    `# Those reasons turn on how fast the inputs came, and are counted only in ${report}.`,
    ...[...unverified].sort(),
  ];
  return `${lines.join("\n")}\n`;
}

/** For each rule applied, how many sessions decided it, observed or proved, and how many broke it. */
function decidedText(all: readonly Found[], ids: readonly string[]): string {
  const count = (id: string, test: (f: Finding) => boolean) =>
    all.filter(({ findings }) => findings.some((f) => f.rule === id && test(f))).length;
  const decided = (f: Finding) => f.status === "observed" || f.status === "proved";
  return [
    "## sessions that decided each rule applied, and sessions that broke it",
    ...[...ids]
      .sort((a, b) => a.localeCompare(b))
      .map(
        (id) =>
          `${id}: decided in ${count(id, decided)}, violated in ${count(id, (f) => f.status === "violated")}, withdrawn in ${count(id, isWithdrawn)}`
      ),
  ].join("\n");
}

/** How many results of each rule family had each status, over every source. */
function statusText(all: readonly Found[]): string {
  const counts = new Map<string, Map<string, number>>();
  for (const f of all.flatMap((found) => found.findings)) {
    const family = f.rule.replace(/[:@].*$/, "");
    const status = isWithdrawn(f) ? "withdrawn" : f.status;
    const byStatus = counts.get(family) ?? new Map<string, number>();
    byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
    counts.set(family, byStatus);
  }
  return [
    "## results by rule family and status",
    ...[...counts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([family, byStatus]) =>
          `${family}: ${[...byStatus].map(([s, n]) => `${n} ${s}`).join(", ")}`
      ),
  ].join("\n");
}

/** The counts the view leaves out: unverified results by rule and kind, and by kind alone. */
function countsText(all: readonly Found[]): string {
  const byRule = new Map<string, number>();
  const byKind = new Map<string, number>();
  for (const { findings } of all) {
    for (const f of findings.filter((f) => f.status === "unverified")) {
      const kind = reasonKind(f);
      const group = `${f.rule.replace(/[:@].*$/, "")} | ${kind}`;
      byRule.set(group, (byRule.get(group) ?? 0) + 1);
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    }
  }
  const sorted = (m: Map<string, number>) =>
    [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${n} ${k}`);
  return [
    "## unverified by rule family and kind",
    ...sorted(byRule),
    "",
    "## unverified by kind",
    ...sorted(byKind),
  ].join("\n");
}

/** What a run is: its title, its view, its report beside the traces, and its rule set. */
export interface ViewRun {
  readonly title: string;
  readonly view: string;
  readonly report: string;
  /** Whether the sessions that follow the UX review are read. */
  readonly review?: boolean;
  /** The rule set, which may ask more of one source than of the rest. */
  readonly rules: (model: Model, source: string) => RuleSet;
  /** The model and its evidence, where they are not the desktop's. */
  readonly evidence?: () => Evidence;
  /** The spec that writes the view, where it is not the desktop's trace run. */
  readonly spec?: string;
  /** What a stale view's message says to run, where it is not the trace run. */
  readonly hint?: string;
}

/** A schema read back, and every body of evidence of the app it describes. */
export interface Evidence {
  readonly schemaRead: ReturnType<typeof readSchema>;
  readonly sources: readonly Source[];
}

/** The desktop's schema with its measured sizes, and every body of evidence of it. */
function desktopEvidence(review: boolean): Evidence {
  const sized = readJSON<{ schema: SchemaJSON }>(path.join(SNAPSHOTS, "schema.sized.json"));
  const schemaRead = readSchema(sized.schema);
  const sources = [...specSources(), ...sessionSources(review), ...snapshotSources()];
  expect(sources.filter((s) => s.name.startsWith("spec ")).length).toBeGreaterThan(0);
  expect(sources.filter((s) => s.name.startsWith("session ")).length).toBeGreaterThan(0);
  expect(sources.filter((s) => s.name.startsWith("snapshot ")).length).toBeGreaterThan(0);
  return { schemaRead, sources };
}

/**
 * The violated results of a rule set over the desktop's evidence, each with the sorts of evidence
 * it occurs in.
 */
export function violatedOnDesktop(rules: (model: Model) => RuleSet): {
  model: Model;
  lines: string[];
} {
  const { schemaRead, sources } = desktopEvidence(true);
  const set = rules(schemaRead.model);
  const all = sources.map((source) => ({
    name    : source.name,
    findings: findingsOf(source, schemaRead, set).findings,
  }));
  const kept = keptFindings(all, (_source, f) => f.status === "violated");
  const lines = [...kept].map(([key, where]) => {
    const sorts = ["snapshot", "session", "spec"].filter((sort) =>
      [...where].some((name) => name.startsWith(`${sort} `))
    );
    return `${key.replace(/^violated \| /, "")} | in: ${sorts.join(", ")}`;
  });
  return { model: schemaRead.model, lines: lines.sort() };
}

/** Holds a kept view to its file softly; a trace view's hint names the trace run. */
export function holdView(file: string, text: string, hint = TRACES_HINT) {
  const held = viewResult(file, text, hint);
  expect.soft(held.fresh, held.message).toBe(held.committed);
}

/** Runs a rule set over every source, writes the report, and holds the view to its file. */
export function runView(run: ViewRun) {
  const { schemaRead, sources } = run.evidence?.() ?? desktopEvidence(run.review ?? false);
  const ids = new Set<string>();
  const all: Found[] = [];
  const coverage: Coverage[] = [];
  for (const source of sources) {
    const rules = run.rules(schemaRead.model, source.name);
    ruleIds(schemaRead.model, rules).forEach((id) => ids.add(id));
    const { findings, trace } = findingsOf(source, schemaRead, rules);
    all.push({ name: source.name, findings });
    if (trace !== undefined) {
      coverage.push(traceCoverage(trace));
    }
  }
  const unlisted = new Set(all.flatMap(({ findings }) => findings.map((f) => f.rule)));
  ids.forEach((id) => unlisted.delete(id));
  expect([...unlisted], "rules that gave findings and are not in the list applied").toEqual([]);
  const text = viewText(run, all, schemaRead.model.problems, [...ids]);
  fs.mkdirSync(path.dirname(run.report), { recursive: true });
  fs.writeFileSync(
    run.report,
    [
      `${sources.length} sources: ${sources.filter((s) => s.name.startsWith("spec ")).length} spec traces, ${sources.filter((s) => s.name.startsWith("session ")).length} sessions, ${sources.filter((s) => s.name.startsWith("snapshot ")).length} snapshots`,
      "",
      countsText(all),
      "",
      "## every withdrawal timing decides, with where it occurred",
      ...keptText(
        keptFindings(all, (source, f) => isWithdrawn(f) && !asserted(source)),
        all.length
      ),
      "",
      statusText(all),
      "",
      decidedText(all, [...ids]),
      "",
      coverageText(schemaRead.model, coverage),
    ].join("\n")
  );
  holdView(run.view, text, run.hint);
}
