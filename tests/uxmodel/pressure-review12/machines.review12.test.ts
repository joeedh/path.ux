// Review 12, B: machine starts and press coverage on a surface in a popup with a conditional opener
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON } from "../../../scripts/uxmodel/json";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { Model, scope, type Rule } from "../../../scripts/uxmodel/model";
import { always, eq, never, state, type Pred } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";

const pick = (out: readonly Finding[], ids: readonly string[]) =>
  out
    .filter((f) => ids.includes(f.rule))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message} [${(f.given ?? []).join(",")}]`);

const a = state("r12m.a", bool);

interface Opts {
  readonly opener?: Pred;
  readonly popup?: boolean;
  readonly surfacePresent?: Pred;
  readonly pressWhen?: Pred;
}

function build(o: Opts): Model {
  const m = new Model();
  m.addTerm(a);
  m.addScope(scope("ed", "ed"));
  const host = o.popup === false ? "ed" : "p";
  if (host === "p") {
    m.addScope(scope("p", "p", "popup", "ed"));
    m.addNode({
      scope: "ed",
      key  : "open:p",
      roles: ["opener"],
      opens: "p",
      ...(o.opener === undefined ? {} : { present: o.opener }),
    });
  }
  m.addCommand({ id: "arm", name: "Arm", opaque: false, reads: [], writes: [] });
  m.addCommand({ id: "act", name: "Act", opaque: false, reads: [], writes: [] });
  m.addNode({ scope: host, key: "cmd:arm", roles: ["menu-row"], command: "arm" });
  m.addRoute({ command: "arm", via: "menu", scope: host, node: `${host}/cmd:arm` });
  m.addNode({
    scope: host,
    key  : "surface:s",
    roles: ["pointer-surface"],
    ...(o.surfacePresent === undefined ? {} : { present: o.surfacePresent }),
  });
  m.addMachine(
    machine("k", "idle", [
      row("idle", "command:arm", "armed"),
      row("armed", "press", "idle", {
        command: "act",
        ...(o.pressWhen ? { when: o.pressWhen } : {}),
      }),
      row("armed", "key:Escape", "idle", { restores: true }),
      row("idle", "press", "idle", o.pressWhen ? { when: o.pressWhen } : {}),
    ])
  );
  m.setSurface({ node: `${host}/surface:s`, scope: host, machines: ["k"], rawHandlers: 0 });
  return m;
}

const rules: Rule[] = [
  { kind: "machines-sound", id: "ms", why: "" },
  { kind: "quiet-press", id: "qp", why: "" },
  { kind: "press-covered", id: "pc", why: "", within: always },
];
const run = (m: Model) => pick(check(m, rulesFor(m, "t", rules)), ["ms", "qp", "pc"]);

describe("review 12 B: machine starts", () => {
  it("no popup: baseline", () => {
    console.log("no popup", run(build({ popup: false })));
  });
  it("unconditional opener: same as no popup apart from the scope", () => {
    const base = run(build({ popup: false })).map((l) =>
      l.replace(/ed\//g, "p/").replace(/\bed\b/g, "p")
    );
    const popup = run(build({}));
    console.log("unconditional opener", popup);
    expect(popup.map((l) => l.split(":")[0])).toEqual(base.map((l) => l.split(":")[0]));
  });
  it("conditional opener: nothing decided wrongly", () => {
    const out = run(build({ opener: eq(a, true) }));
    console.log("conditional opener", out);
    expect(out.filter((l) => / violated /.test(l))).toEqual([]);
  });
  it("conditional opener, presses covered only while the opener is there", () => {
    const out = run(build({ opener: eq(a, true), pressWhen: eq(a, true) }));
    console.log("press when a", out);
    expect(out.find((l) => l.startsWith("pc"))).toMatch(/^pc unverified/);
  });
  it("popup no opener can ever show: press-covered", () => {
    const out = run(build({ opener: never }));
    console.log("never opener", out);
  });
  it("live and JSON read-back agree", () => {
    for (const o of [
      { opener: eq(a, true) },
      { opener: eq(a, true), pressWhen: eq(a, true) },
      {},
    ]) {
      const m = build(o);
      const back = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(m))), {
        protocols: [],
        terms    : [a],
      }).model;
      expect(run(back)).toEqual(run(m));
    }
  });
});

describe("review 12 B: a press-covered violation that rests on the opener's condition", () => {
  it("is withdrawn when the evidence breaks the opener's condition", () => {
    const m = build({ opener: eq(a, true), pressWhen: eq(a, false) });
    const bare = run(m).filter((l) => l.startsWith("pc"));
    console.log("bare", bare);
    expect(bare[0]).toMatch(/^pc violated/);
    const snapshot = {
      values    : new Map([[a, false]]),
      commands  : new Map(),
      nodes     : new Map([["ed/open:p", { present: true, enabled: true }]]),
      openScopes: ["ed"],
    };
    const out = pick(check(m, rulesFor(m, "t", rules), { snapshot }), [
      "pc",
      "conformance.presence",
    ]);
    console.log("evidence", out);
    expect(out.find((l) => l.startsWith("conformance"))).toMatch(/violated/);
    expect(out.find((l) => l.startsWith("pc"))).not.toMatch(/^pc violated/);
  });
});
