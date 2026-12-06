// Review 8, item 2: a value outside its declared type refutes the type, so a static result that
// searched that type's values is withdrawn
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SchemaJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, not, state, type Pred, type Term } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const mode = state("r8t.mode", enumOf("R8TMode", "a", "b"));
const flag = state("r8t.flag", bool);
const isB = state("r8t.isB", bool);
const show = (out: readonly Finding[]) =>
  out
    .filter((f) => f.rule === "en" || f.rule === "vs")
    .map((f) => `${f.rule} ${f.status}: ${f.message}`);

function appWith(requires: Pred, when: Pred, doc: Record<string, unknown>, derived = false) {
  const Act = tool({ id: "r8t.act", name: "Act", requires, run: () => {} });
  const app = appOf(
    doc,
    new Probe<typeof doc>("a", [], (ux) => {
      ux.state(mode, () => doc.mode);
      ux.state(flag, () => doc.flag);
      ux.toolbar().tool(Act);
    })
  );
  if (derived) {
    app.derive(isB, eq(mode, "b"));
  }
  const rules: Rule[] = [
    { kind: "enabled", id: "en", why: "", command: Act.id, when, expect: true },
    { kind: "valid-state", id: "vs", why: "" },
  ];
  return { app, rules };
}

const cases: [string, Pred, Pred, Record<string, unknown>, boolean, Term, string][] = [
  [
    "an enum holding a value it does not list",
    eq(mode, "b"),
    not(eq(mode, "a")),
    { mode: "c", flag: false },
    false,
    mode,
    "expected one of a | b, got c",
  ],
  [
    "a bool holding null",
    eq(flag, true),
    not(eq(flag, false)),
    { mode: "a", flag: null },
    false,
    flag,
    "expected a boolean, got null",
  ],
  [
    "an enum read through a definition",
    eq(isB, true),
    not(eq(mode, "a")),
    { mode: "c", flag: false },
    true,
    mode,
    "expected one of a | b, got c",
  ],
];

describe("review 8 item 2: a value outside its type withdraws the static results over it", () => {
  it.each(cases)("%s", (_name, requires, when, doc, derived, term, problem) => {
    const { app, rules } = appWith(requires, when, doc, derived);
    expect(app.snapshot().commands.get("r8t.act")?.enabled).toBe(false);
    const out = check(app.model, rulesFor(app.model, "t", rules), { snapshot: app.snapshot() });
    const lines = show(out);
    expect(lines.filter((line) => line.startsWith("en "))).toHaveLength(1);
    expect(lines.find((line) => line.startsWith("en "))).toMatch(
      new RegExp(`^en unverified: .*, but only given type:${term.path}, which the evidence breaks$`)
    );
    expect(lines).toContain(`vs violated: ${problem}`);

    // the snapshot's JSON form holds the same value, and the reader leaves it to valid-state
    const form = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    const read = schemaFromJSON(form, { protocols: [], terms: [mode, flag, isB] });
    const shot = JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))) as SnapshotJSON;
    const snapshot = snapshotFromJSON(shot, read);
    const again = check(read.model, rulesFor(read.model, "t", rules), { snapshot });
    expect(show(again)).toEqual(lines);
  });

  it("keeps the static result when every value fits its type", () => {
    const { app, rules } = appWith(eq(mode, "b"), not(eq(mode, "a")), { mode: "b", flag: false });
    const out = check(app.model, rulesFor(app.model, "t", rules), { snapshot: app.snapshot() });
    expect(show(out).find((line) => line.startsWith("en "))).toMatch(/^en proved: /);
  });

  it("withdraws it when a traced input shows the value", () => {
    const { app, rules } = appWith(eq(mode, "b"), not(eq(mode, "a")), { mode: "c", flag: false });
    expect(app.click("a/cmd:r8t.act")).toBe(false);
    const out = check(app.model, rulesFor(app.model, "t", rules), { trace: app.trace });
    expect(show(out).find((line) => line.startsWith("en "))).toMatch(
      /^en unverified: .*, but only given type:r8t\.mode, which the evidence breaks$/
    );
  });
});
