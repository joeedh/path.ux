// Review 16 probes: families, presence and invariants in an instanced scope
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
import { traceFromJSON, traceToJSON, type TraceJSON } from "../../../scripts/uxmodel/json_trace";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, not, or, state } from "../../../scripts/uxmodel/predicate";
import { bool, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

// the reviewer's log of what each probe saw, kept as a no-op
const say = (...parts: unknown[]) => void parts;
const line = (f: Finding) =>
  `${f.rule} ${f.status} ${f.subject}: ${f.message}${f.instance ? ` [${f.instance}]` : ""}`;
const bad = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);

const Item = kind("Item");
const Show = state("pane.show", bool, { instanceOf: "pane" });
const Items = state("pane.items", setOf(ref(Item)), { instanceOf: "pane" });
const Global = state("doc.global", bool);

function paneApp() {
  const views = new Map([
    ["A", { show: true, items: new Set(["i1", "i2"]) }],
    ["B", { show: false, items: new Set(["i3"]) }],
  ]);
  const doc = { global: true };
  const Pick = tool({ id: "pane.pick", name: "Pick", writes: [], run: () => {} });
  const Toggle = tool({
    id      : "pane.toggle",
    name    : "Toggle",
    requires: eq(Show, true),
    writes  : [],
    run     : () => {},
  });
  const pane = new Probe<unknown>("pane", [], (ux) => {
    ux.instanceState(Show, (id) => views.get(id)?.show);
    ux.instanceState(Items, (id) => views.get(id)?.items);
    ux.items(Item, Items, Pick, { present: eq(Show, true) });
    ux.toolbar().tool(Toggle, { present: eq(Show, true) });
  });
  (pane as unknown as { scope: object }).scope = { ...pane.scope, instanced: true };
  const app = appOf<unknown>(doc, pane);
  app.state(Global, () => doc.global);
  app.openInstance(pane, "A").openInstance(pane, "B");
  app.useInstance("A");
  return { app: app as App<unknown>, views, doc, pane };
}

const code = { protocols: [], terms: [] };

describe("review16: families and presence per instance", () => {
  it("an honest snapshot and trace", () => {
    const { app } = paneApp();
    app.click("pane/item:Item/i1");
    app.click("pane/cmd:pane.toggle");
    app.useInstance("B");
    app.click("pane/item:Item/i3");
    app.click("pane/cmd:pane.toggle");
    const inv: Rule = {
      kind : "invariant",
      id   : "probe.global-or-hidden",
      why  : "test",
      holds: or(eq(Global, true), not(eq(Show, true))),
    } as Rule;
    const r = rulesFor(app.model, "desktop", houseRules);
    const rules = { ...r, rules: [...r.rules, inv] };
    const snapshot = app.snapshot();
    const out = check(app.model, rules, { trace: app.trace, snapshot });
    say(
      "FAMILY",
      out
        .filter((f) => f.tier !== "static" && f.status !== "observed")
        .map(line)
        .join("\n")
    );
    say(
      "FAMILY observed",
      out
        .filter((f) => f.tier !== "static" && f.status === "observed")
        .map(line)
        .join("\n")
    );
    expect(bad(out)).toEqual([]);
    // read back through JSON
    const schema = schemaFromJSON(
      JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON,
      code
    );
    const trace = traceFromJSON(
      JSON.parse(JSON.stringify(traceToJSON(app.trace))) as TraceJSON,
      schema
    );
    const snap = snapshotFromJSON(
      JSON.parse(JSON.stringify(snapshotToJSON(snapshot))) as SnapshotJSON,
      schema
    );
    const back = check(
      schema.model,
      { ...rulesFor(schema.model, "desktop", houseRules) },
      {
        trace,
        snapshot: snap,
      }
    );
    const live = check(app.model, r, { trace: app.trace, snapshot });
    expect(back.map(line)).toEqual(live.map(line));
  });

  it("the shared invariant broken while instance B is in use", () => {
    const { app, doc } = paneApp();
    app.click("pane/item:Item/i1");
    doc.global = false;
    app.useInstance("B");
    app.click("pane/item:Item/i3");
    const inv: Rule = {
      kind : "invariant",
      id   : "probe.global-or-hidden",
      why  : "test",
      holds: or(eq(Global, true), not(eq(Show, true))),
    } as Rule;
    const r = rulesFor(app.model, "desktop", houseRules);
    const out = check(
      app.model,
      { ...r, rules: [...r.rules, inv] },
      {
        trace   : app.trace,
        snapshot: app.snapshot(),
      }
    );
    const about = out.filter((f) => f.rule === inv.id).map(line);
    say("INV", about.join("\n"));
    // A shows and global is false in every state after the change, so it is broken in A
    expect(about.some((l) => l.includes("violated") && l.includes("instance A"))).toBe(true);
  });
});
