import { describe, expect, it } from "vitest";
import { check, reportText, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { rulesText, schemaText, snapshotText } from "../../scripts/uxmodel/emit";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type ReadSchema,
  type SchemaJSON,
  type SnapshotJSON,
} from "../../scripts/uxmodel/json";
import { Mode, Pointer, Selection, TOUCH } from "../../scripts/uxmodel/library";
import { makeDiagramApp } from "../../scripts/uxmodel/mockapps/diagram";
import { makeTouchDiagramApp } from "../../scripts/uxmodel/mockapps/diagram_touch";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../scripts/uxmodel/mockapps/notes";
import { Clipboard, Modal, Searchable } from "../../scripts/uxmodel/mockapps/notes_protocols";
import { type Model, type Rule, type Snapshot } from "../../scripts/uxmodel/model";
import { state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent, type TraceState } from "../../scripts/uxmodel/trace";
import { toTouch, transformText } from "../../scripts/uxmodel/transform";
import { bool, num } from "../../scripts/uxmodel/types";
import { listed, statusOf } from "./probe";

// the touch profile's assumptions read the library's pointer facts
const code = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};

/** Writes a model out as JSON text and reads it back, as a checker in another process would. */
function readBack(model: Model) {
  const json = JSON.parse(JSON.stringify(schemaToJSON(model))) as SchemaJSON;
  return schemaFromJSON(json, code);
}

function snapshotBack(snapshot: Snapshot, schema: ReadSchema): Snapshot {
  const json = JSON.parse(JSON.stringify(snapshotToJSON(snapshot))) as SnapshotJSON;
  return snapshotFromJSON(json, schema);
}

// a trace has no JSON form yet, so its terms are found again by path for the read-back model
function remap(values: ReadonlyMap<Term, unknown>, terms: ReadonlyMap<string, Term>) {
  return new Map([...values].map(([term, value]) => [terms.get(term.path)!, value]));
}

function traceBack(trace: readonly TraceEvent[], terms: ReadonlyMap<string, Term>): TraceEvent[] {
  const side = (s: TraceState): TraceState => ({ ...s, values: remap(s.values, terms) });
  return trace.map((event) => ({
    ...event,
    before: side(event.before),
    after : side(event.after),
    ...(event.facts === undefined ? {} : { facts: remap(event.facts, terms) }),
  }));
}

function staticFindings(model: Model): Finding[] {
  return check(model, rulesFor(model, "desktop", houseRules));
}

describe("the JSON form of a model", () => {
  const apps = {
    notes  : () => makeNotesApp().app,
    diagram: () => makeDiagramApp().app,
    touch  : () => makeTouchDiagramApp().app,
  };

  for (const [name, make] of Object.entries(apps)) {
    it(`reads back the ${name} app with the same schema and the same findings`, () => {
      const app = make();
      const { model } = readBack(app.model);
      expect(schemaText(model)).toBe(schemaText(app.model));
      expect(staticFindings(model)).toEqual(staticFindings(app.model));
    });

    it(`reads back a snapshot of the ${name} app with the same findings`, () => {
      const app = make();
      const read = readBack(app.model);
      const { model } = read;
      const snapshot = app.snapshot();
      const back = snapshotBack(snapshot, read);
      expect(snapshotText(model, back)).toBe(snapshotText(app.model, snapshot));
      const rules = rulesFor(app.model, "desktop", houseRules);
      expect(check(model, rulesFor(model, "desktop", houseRules), { snapshot: back })).toEqual(
        check(app.model, rules, { snapshot })
      );
    });
  }

  it("gives the same trace findings for the diagram app", () => {
    const { app, doc, canvas } = makeDiagramApp();
    doc.add("rect", "a");
    doc.add("ellipse", "b");
    app.pressKey("ctrl+A");
    app.pointer(canvas.view, "press", { shape: "s1" });
    app.pointer(canvas.view, "move", { dx: 5 });
    app.pressKey("Escape");
    app.click("canvas/open:canvas.menu.edit");
    app.click("canvas/cmd:diagram.copy");
    app.pressKey("ctrl+V");
    app.pressKey("R");
    app.pointer(canvas.view, "press", {});

    const { model, terms } = readBack(app.model);
    const rules = rulesFor(app.model, "desktop", houseRules);
    const expected = check(app.model, rules, { trace: app.trace });
    expect(expected.some((finding) => finding.tier === "trace")).toBe(true);
    expect(
      check(model, rulesFor(model, "desktop", houseRules), { trace: traceBack(app.trace, terms) })
    ).toEqual(expected);
  });

  it("reproduces the checked-in view of the diagram app", async () => {
    const { app, doc } = makeDiagramApp();
    doc.add("rect", "a");
    doc.add("ellipse", "b");
    doc.select(["s1"]);
    const read = readBack(app.model);
    const { model } = read;
    const rules = rulesFor(model, "desktop", houseRules);
    const snapshot = snapshotBack(app.snapshot(), read);
    const text = [
      schemaText(model),
      rulesText(rules),
      snapshotText(model, snapshot),
      reportText(check(model, rules, { snapshot })),
    ].join("\n\n");
    await expect(text + "\n").toMatchFileSnapshot("./views/diagram.uxmodel.txt");
  });

  it("reproduces the checked-in view of the notes app", async () => {
    const { model } = readBack(makeNotesApp().app.model);
    const rules = rulesFor(model, "desktop", houseRules);
    const text = [schemaText(model), rulesText(rules), reportText(check(model, rules))].join(
      "\n\n"
    );
    await expect(text + "\n").toMatchFileSnapshot("./views/notes.uxmodel.txt");
  });

  it("reproduces the checked-in views of the touch transformation", async () => {
    const touch = { minTarget: 44, maxToolButtons: 5 };
    const before = readBack(makeDiagramApp().app.model).model;
    const moved = toTouch(rulesFor(before, "desktop", houseRules), touch);
    const failing = check(before, moved.rules).filter((finding) => finding.status === "violated");
    const beforeText = [transformText(moved.log), rulesText(moved.rules), reportText(failing)];
    await expect(beforeText.join("\n\n") + "\n").toMatchFileSnapshot(
      "./views/diagram.touch-before.txt"
    );

    const after = readBack(makeTouchDiagramApp().app.model).model;
    const findings = check(after, toTouch(rulesFor(after, "desktop", houseRules), touch).rules);
    const afterText = [schemaText(after), reportText(findings)].join("\n\n");
    await expect(afterText + "\n").toMatchFileSnapshot("./views/diagram.touch-after.txt");
  });

  it("lists a guarantee written as code, which the reader takes from code or reports", () => {
    const app = makeDiagramApp().app;
    const rule: Rule = {
      kind : "custom",
      id   : "probe.code",
      why  : "A rule written as code.",
      text : "require nothing",
      reads: {},
      check: () => [],
    };
    app.model.guarantee(rule);
    const json = schemaToJSON(app.model);
    expect(json.omitted).toEqual(["probe.code"]);
    const lacking = readBack(app.model).model;
    expect(lacking.guarantees.some((r) => r.id === "probe.code")).toBe(false);
    expect(statusOf(check(lacking, rulesFor(lacking, "desktop", [])), "probe.code")).toEqual([
      "unverified",
    ]);
    const parsed = JSON.parse(JSON.stringify(json)) as SchemaJSON;
    const supplied = schemaFromJSON(parsed, { ...code, guarantees: [rule] }).model;
    expect(supplied.guarantees).toContain(rule);
    expect(supplied.missingGuarantees).toEqual([]);
  });

  it("records two different terms with one path, and refuses a value it cannot hold", () => {
    const app = makeDiagramApp().app;
    app.model.addCommand({
      id    : "probe.twin",
      name  : "Twin",
      opaque: true,
      reads : [state("probe.twin", bool), state("probe.twin", num)],
    });
    // the form keeps one of them, and a model read from it decides nothing, as the live one
    expect(schemaToJSON(app.model).withdrawn).toEqual([
      "two different terms share the path probe.twin",
    ]);

    const term = state("probe.map", num);
    const snapshot: Snapshot = {
      values    : new Map([[term, new Map()]]),
      commands  : new Map(),
      nodes     : new Map(),
      openScopes: [],
    };
    expect(() => snapshotToJSON(snapshot)).toThrow(/has no JSON form/);
  });

  it("withdraws every decided finding when the rules name a term the model rebuilt", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(makeDiagramApp().app.model))) as SchemaJSON;
    const { model } = schemaFromJSON(json, { ...code, terms: [] });
    const findings = check(model, { ...rulesFor(model, "desktop", houseRules), profile: TOUCH });
    expect(listed(findings, "violated")).toEqual([
      "well-formed: two different terms share the path pointer.button, pointer.mods",
    ]);
    expect(findings.filter((f) => f.status === "proved" || f.status === "observed")).toEqual([]);
  });

  it("uses a term from code in place of the one it rebuilds, and refuses one that differs", () => {
    const json = JSON.parse(JSON.stringify(schemaToJSON(makeDiagramApp().app.model))) as SchemaJSON;
    const { terms } = schemaFromJSON(json, code);
    expect(terms.get(Pointer.button.path)).toBe(Pointer.button);
    const other = { ...code, terms: [state(Pointer.button.path, bool)] };
    expect(() => schemaFromJSON(json, other)).toThrow(/differs from the one in code/);
  });
});
