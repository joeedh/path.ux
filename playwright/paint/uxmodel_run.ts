import { check, rulesFor } from "../../scripts/uxmodel/check";
import { type Finding } from "../../scripts/uxmodel/check_frame";
import { schemaFromJSON, snapshotFromJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { Selection } from "../../scripts/uxmodel/library";
import { DESKTOP } from "../../scripts/uxmodel/machine";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { type Model, type Rule, type Snapshot } from "../../scripts/uxmodel/model";
import { type MeasuredSizes } from "../../scripts/uxadapter/sizes";
import { type SnapshotRead } from "../../scripts/uxadapter/snapshot";
import { waiveRoutes } from "../../paint/uxmodel/rules";

// The first run of slice A in Node: the house rules and the claimed protocols' rules, run on
// each snapshot of the paint app under the desktop profile, with the conformance rules the
// checker adds for evidence

/** One snapshot as the snapshot spec took it. */
export interface Taken {
  readonly name: string;
  readonly read: SnapshotRead;
}

/**
 * Reads the schema, as the checker's own reader does, with the protocol the app claims and the
 * rule set's waivers.
 */
export function readSchema(schema: SchemaJSON) {
  const read = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
  waiveRoutes(read.model);
  return read;
}

/** The rule set of the run: the house rules and the protocols' rules, with the caller's. */
export function runRules(model: Model, extra: readonly Rule[] = []) {
  const base = rulesFor(model, "paint", houseRules);
  return {
    ...base,
    rules  : [...base.rules, ...extra],
    profile: DESKTOP,
  };
}

/** The checker's findings on every snapshot, each snapshot read back from its JSON form. */
export function runOnSnapshots(schema: SchemaJSON, taken: readonly Taken[], extra: Rule[] = []) {
  const read = readSchema(schema);
  const rules = runRules(read.model, extra);
  const runs = taken.map((t): { name: string; snapshot: Snapshot; findings: Finding[] } => {
    const snapshot = snapshotFromJSON(t.read.snapshot, read);
    return { name: t.name, snapshot, findings: check(read.model, rules, { snapshot }) };
  });
  return { model: read.model, runs };
}

function lineOf(f: Finding): string {
  return [f.status, f.rule, f.subject, f.message, `given: ${(f.given ?? []).join(", ")}`].join(
    " | "
  );
}

/**
 * The findings as text, one per line, each line once with the snapshots it came from: `all`
 * when every snapshot gave it. The snapshots are numbered in a list at the top.
 */
export function findingsText(runs: readonly { name: string; findings: Finding[] }[]): string {
  const where = new Map<string, number[]>();
  runs.forEach((run, i) => {
    for (const line of new Set(run.findings.map(lineOf))) {
      where.set(line, [...(where.get(line) ?? []), i + 1]);
    }
  });
  const label = (n: number) => `s${String(n).padStart(2, "0")}`;
  const ranges = (list: number[]) =>
    list.length === runs.length ? "all" : list.map(label).join(" ");
  const counts = new Map<string, number>();
  for (const line of where.keys()) {
    const status = line.split(" | ")[0];
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  const lines = [
    "# The first run of slice A on the paint app: status | rule | subject | message | given | in",
    "# Regenerate with UPDATE_VIEWS=1 (playwright/paint/uxmodel_snapshots.spec.ts)",
    `# distinct findings by status: ${[...counts]
      .sort()
      .map(([s, n]) => `${s} ${n}`)
      .join(", ")}`,
    ...runs.map((run, i) => `# ${label(i + 1)} ${run.name}`),
    ...[...where]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([line, list]) => `${line} | in: ${ranges(list)}`),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * The measured sizes as text: each control's smallest size and each size it was seen at, then
 * the controls a press at their centre did not reach, with the snapshots. `spec` is the spec that
 * writes the view, and `size` the page's.
 */
export function sizesText(
  sized: MeasuredSizes,
  taken: readonly Taken[],
  tabs: readonly string[] = [],
  { spec = "uxmodel_snapshots.spec.ts", size = "1280x720" } = {}
): string {
  const lines = Object.keys(sized.table)
    .sort()
    .map((id) => {
      const byValue = new Map<number, number>();
      for (const size of Object.values(sized.table[id])) {
        byValue.set(size, (byValue.get(size) ?? 0) + 1);
      }
      const values = [...byValue].sort(([a], [b]) => a - b);
      return `${id} | ${values[0][0]} | ${values.map(([v, n]) => `${v} in ${n}`).join(", ")}`;
    });
  const missed = new Map<string, number[]>();
  taken.forEach((t, i) => {
    for (const id of t.read.unreached) {
      missed.set(id, [...(missed.get(id) ?? []), i + 1]);
    }
  });
  const label = (n: number) => `s${String(n).padStart(2, "0")}`;
  return `${[
    "# The shorter side of each control in CSS pixels: id | smallest | each size, and the number of snapshots that measured it",
    "# A list box is measured by its rows, which are what a press lands on",
    `# Regenerate with UPDATE_VIEWS=1 (playwright/paint/${spec})`,
    `# varying: ${sized.varying.join(", ")}`,
    ...lines,
    `# Drawn and not reached by a press at their centre at ${size}, being scrolled, clipped or covered: id | in`,
    ...[...missed].sort().map(([id, list]) => `${id} | in: ${list.map(label).join(" ")}`),
    ...(tabs.length === 0
      ? []
      : [
          "# Each tab bar's tabs on a fresh page, read from the bar's layout in CSS pixels: bar | tab | x y w h",
          ...tabs,
        ]),
  ].join("\n")}\n`;
}
