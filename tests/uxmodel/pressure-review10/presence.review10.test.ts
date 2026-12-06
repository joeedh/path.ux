// Review 10, B: wrong results from presence conditions
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { and, eq, not, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 10 B1: max-controls proved only under an invariant the snapshot breaks", () => {
  it("is withdrawn, as a route or enabled proof under that invariant is", () => {
    const a = state("r10p.a", bool);
    const b = state("r10p.b", bool);
    const doc = { a: true, b: true };
    const Cut = tool({ id: "r10p.cut", name: "Cut", run: () => {} });
    const Copy = tool({ id: "r10p.copy", name: "Copy", run: () => {} });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(a, () => doc.a);
        ux.state(b, () => doc.b);
        ux.toolbar()
          .tool(Cut, { present: eq(a, true) })
          .tool(Copy, { present: eq(b, true) });
        ux.guarantee({
          kind: "invariant",
          id: "inv",
          why: "",
          holds: not(and(eq(a, true), eq(b, true))),
        });
      })
    );
    const rules: Rule[] = [
      { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 1 },
    ];
    // statically the invariant keeps the two apart
    expect(pick(check(app.model, rulesFor(app.model, "t", rules)), ["mc"])[0]).toMatch(
      /^mc proved/
    );
    // the snapshot breaks the invariant, and shows both buttons present at once
    const out = check(app.model, rulesFor(app.model, "t", rules), { snapshot: app.snapshot() });
    expect(pick(out, ["inv"])[0]).toMatch(/^inv violated/);
    expect(app.snapshot().nodes.get(`a/cmd:${Cut.id}`)?.present).toBe(true);
    expect(app.snapshot().nodes.get(`a/cmd:${Copy.id}`)?.present).toBe(true);
    expect(pick(out, ["mc"])[0]).not.toMatch(/^mc proved/);
  });
});

describe("review 10 B2: max-controls over a realistic toolbar of modes", () => {
  it("is decided when two modes of ten tools each never meet", () => {
    const mode = state("r10q.mode", enumOf("R10QMode", "edit", "view"));
    const tools = (prefix: string) =>
      Array.from({ length: 10 }, (_, i) =>
        tool({ id: `r10q.${prefix}${i}`, name: `${prefix}${i}`, run: () => {} })
      );
    const edit = tools("e");
    const view = tools("v");
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        const bar = ux.toolbar();
        edit.forEach((t) => bar.tool(t, { present: eq(mode, "edit") }));
        view.forEach((t) => bar.tool(t, { present: eq(mode, "view") }));
      })
    );
    const rules: Rule[] = [
      { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 12 },
    ];
    const started = Date.now();
    const out = check(app.model, rulesFor(app.model, "t", rules));
    const ms = Date.now() - started;
    // at most ten are ever present together, so the rule holds
    expect({ result: pick(out, ["mc"])[0], ms }).toEqual({
      result: expect.stringMatching(/^mc proved/),
      ms    : expect.any(Number),
    });
  });

  it("reports the status when the cap is hit and the answer is yes past it", () => {
    const flag = state("r10r.flag", bool);
    const mode = state(
      "r10r.mode",
      enumOf("R10RMode", ...Array.from({ length: 20 }, (_, i) => `m${i}`))
    );
    const ts = Array.from({ length: 20 }, (_, i) =>
      tool({ id: `r10r.t${String(i).padStart(2, "0")}`, name: `t${i}`, run: () => {} })
    );
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        const bar = ux.toolbar();
        // the first sixteen are exclusive; the last four are present together while flag holds
        ts.forEach((t, i) => bar.tool(t, { present: i < 16 ? eq(mode, `m${i}`) : eq(flag, true) }));
      })
    );
    const rules: Rule[] = [
      { kind: "max-controls", id: "mc", why: "", role: "tool-button", max: 3 },
    ];
    const out = check(app.model, rulesFor(app.model, "t", rules));
    // yes is the truth; anything but proved is acceptable
    expect(pick(out, ["mc"])[0]).not.toMatch(/^mc proved/);
  });
});

describe("review 10 B3: a button present only while its command is refused", () => {
  it("is reported as a route by button", () => {
    const mode = state("r10s.mode", enumOf("R10SMode", "edit", "view"));
    const Save = tool({
      id      : "r10s.save",
      name    : "Save",
      requires: eq(mode, "edit"),
      reads   : [mode],
      run     : () => {},
    });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Save, { present: eq(mode, "view") });
      })
    );
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [Save.id] },
      anyOf   : ["button"],
    };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    // decision: the button is never there when Save can run, so it is no route
    expect(pick(out, ["rt"])).toEqual([
      "rt violated: needs a route by button; has none, and 1 route(s) through a control present only where the command is refused",
    ]);
    expect(out.find((f) => f.rule === "rt")?.given).toEqual([
      `present:a/cmd:${Save.id}`,
      `requires:${Save.id}`,
    ]);
  });
});

describe("review 10 B4: unique-keys over two controls never present together", () => {
  it("reports a clash between a node and a family member that never coexist", () => {
    const Item = kind("R10TItem");
    const rows = state("r10t.rows", setOf(ref(Item)));
    const flag = state("r10t.flag", bool);
    const Pick = tool({ id: "r10t.pick", name: "Pick", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.items(Item, rows, Pick, { present: eq(flag, true) });
      })
    );
    app.model.addNode({
      scope  : "a",
      key    : "item:R10TItem/x",
      roles  : [],
      present: eq(flag, false),
    });
    const rule: Rule = { kind: "unique-keys", id: "uk", why: "" };
    const out = check(app.model, rulesFor(app.model, "t", [rule]));
    // design: the two can never be present together, yet the clash is violated
    expect(pick(out, ["uk"])[0]).not.toMatch(/^uk violated/);
  });
});

describe("review 10 B5: conformance.presence on what a snapshot lists", () => {
  const Item = kind("R10UItem");
  const rows = state("r10u.rows", setOf(ref(Item)));
  const flag = state("r10u.flag", bool);
  const Pick = tool({ id: "r10u.pick", name: "Pick", run: () => {} });
  const make = () => {
    const doc = { flag: false };
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(rows, () => new Set(["r1"]));
        ux.state(flag, () => doc.flag);
        ux.items(Item, rows, Pick, { present: eq(flag, true) });
      })
    );
    return app;
  };
  const rule: Rule = {
    kind    : "route",
    id      : "rt",
    why     : "",
    commands: { ids: [Pick.id] },
    anyOf   : ["button"],
  };

  it("checks a family member the snapshot lists as absent while the condition holds", () => {
    const app = make();
    const shot = app.snapshot();
    const nodes = new Map(shot.nodes);
    // the snapshot records the condition as holding and lists the only member as absent
    const values = new Map(shot.values);
    values.set(flag, true);
    nodes.set("a/item:R10UItem/r1", { present: false, enabled: true });
    const out = check(app.model, rulesFor(app.model, "t", [rule]), {
      snapshot: { ...shot, values, nodes },
    });
    // the snapshot contradicts the declared condition, and is not compared at all
    expect(pick(out, ["conformance.presence"])).not.toEqual([]);
  });
});

describe("review 10 B6: presence in a trace for a control in a closed popup", () => {
  // decision: `present` in evidence says whether the control exists while its scope is shown,
  // and a host leaves out a control whose scope is not shown, in snapshots and traces alike
  const flag = state("r10v.flag", bool);
  const Save = tool({ id: "r10v.save", name: "Save", run: () => {} });
  const make = () => {
    const doc = { flag: true };
    return appOf(
      doc,
      new Probe<typeof doc>("a", [], (ux) => {
        ux.state(flag, () => doc.flag);
        ux.menu("file", "File").tool(Save, { present: eq(flag, true) });
      })
    );
  };
  const row = `a.menu.file/cmd:${Save.id}`;

  it("an honest host leaves the row out while the popup is closed, and is not called a liar", () => {
    const app = make();
    expect(app.snapshot().nodes.has(row)).toBe(false);
    app.click("a/open:a.menu.file");
    expect(app.trace[0]!.before.present?.has(row) ?? false).toBe(false);
    expect(app.trace[0]!.after.present?.get(row)).toBe(true);
    expect(app.snapshot().nodes.get(row)?.present).toBe(true);
    const out = check(app.model, rulesFor(app.model, "t", []), {
      trace   : app.trace,
      snapshot: app.snapshot(),
    });
    expect(pick(out, ["conformance.presence"])).toEqual([
      expect.stringMatching(/^conformance.presence observed/),
    ]);
  });

  it("a host that records the closed row as not drawn contradicts the one meaning", () => {
    const app = make();
    app.click("a/open:a.menu.file");
    const trace = app.trace.map((e) => ({
      ...e,
      before: { ...e.before, present: new Map([[row, false]]) },
    }));
    const out = check(app.model, rulesFor(app.model, "t", []), { trace });
    expect(pick(out, ["conformance.presence"])).toEqual([
      `conformance.presence violated: ${row} is absent in the state before input 0, and its condition r10v.flag = true holds there`,
    ]);
  });
});

void (undefined as unknown as Pred);
