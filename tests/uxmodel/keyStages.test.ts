import { describe, expect, it } from "vitest";
import { check } from "../../scripts/uxmodel/check";
import { schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { keyOrderText, resolveKey } from "../../scripts/uxmodel/keys";
import {
  keymap,
  tool,
  type EditorBuilder,
  type KeymapSpec,
} from "../../scripts/uxmodel/mockhost/host";
import { Model, scope, type Rule } from "../../scripts/uxmodel/model";
import { eq, state } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { bool, enumOf } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";

const deadBindings: Rule = { kind: "no-dead-bindings", id: "dead", why: "A key must be usable." };

/** An editor whose own key handler takes the keys `own` lists, after every keymap. */
class OwnKeys<CTX> extends Probe<CTX> {
  constructor(
    id: string,
    maps: KeymapSpec<CTX>[],
    private readonly own: KeymapSpec<CTX>,
    builder: (ux: EditorBuilder<CTX>) => void = () => {}
  ) {
    super(id, maps, builder);
  }
  ownKeys() {
    return this.own;
  }
}

describe("a key that matches a binding is taken even when its command refuses", () => {
  const armed = state("probe.armed", bool);
  function make() {
    const ctx = { armed: false, second: 0 };
    const First = tool({
      id      : "probe.first",
      name    : "First",
      requires: eq(armed, true),
      refuse  : "Not armed.",
      run     : () => {},
    });
    const Second = tool({
      id  : "probe.second",
      name: "Second",
      run: (c: typeof ctx) => {
        c.second++;
      },
    });
    const app = appOf(
      ctx,
      new Probe<typeof ctx>("a", [keymap("a", [["X", First]])], (ux) => {
        ux.state(armed, () => ctx.armed);
      })
    );
    app.setScreenKeymap(keymap("screen", [["X", Second]]));
    return { app, ctx };
  }

  it("reports the later binding dead and its hotkey route as no route", () => {
    const { app } = make();
    const findings = run(app, [
      deadBindings,
      {
        kind    : "route",
        id      : "route",
        why     : "Reachable.",
        commands: { ids: ["probe.second"] },
        anyOf   : ["hotkey"],
      },
    ]);
    expect(listed(findings, "violated")).toEqual([
      "dead: probe.second in keymap screen can never run: keymap a binds X to probe.first first",
      "route: needs a route by hotkey; has none, and 1 route(s) that never work with desktop input",
    ]);
  });

  it("matches what the host does with a refused key", () => {
    const { app, ctx } = make();
    app.pressKey("X");
    expect(app.trace[0]).toMatchObject({ takenBy: "keymap a", ran: false, refusal: "Not armed." });
    expect(ctx.second).toBe(0);
    const findings = run(app, [], { trace: true });
    expect(statusOf(findings, "conformance.keys")).toEqual(["observed"]);
    expect(listed(findings, "violated")).toEqual([]);
  });
});

describe("the editor's own key handler is offered a key last", () => {
  const mode = state("probe.mode", enumOf("ProbeMode", "paint", "shape"));
  function make(screenSpace: boolean) {
    const ctx = { mode: "paint", log: [] as string[] };
    const say = (id: string) =>
      tool({
        id,
        name: id,
        run: (c: typeof ctx) => {
          c.log.push(id);
        },
      });
    const ShapeKey = say("probe.shape_key");
    const Pan = say("probe.pan");
    const Save = say("probe.save");
    const app = appOf(
      ctx,
      new OwnKeys<typeof ctx>(
        "a",
        [keymap("a.shape", [["Space", ShapeKey]], eq(mode, "shape"))],
        keymap("a.own", [["Space", Pan]]),
        (ux) => {
          ux.state(mode, () => ctx.mode);
        }
      )
    );
    app.setScreenKeymap(keymap("screen", screenSpace ? [["Space", Save]] : [["ctrl+S", Save]]));
    return { app, ctx };
  }

  it("places the handler after the screen keymap in the key order", () => {
    const { app } = make(false);
    expect(keyOrderText(app.model, "a")).toBe(
      "focused text input > gesture in progress > a.shape > screen > a.own (own handler)"
    );
    expect(resolveKey(app.model, "a", "Space", () => "paint")?.keymap).toBe("a.own");
    expect(resolveKey(app.model, "a", "Space", () => "shape")?.keymap).toBe("a.shape");
    expect(statusOf(run(app, [deadBindings]), "dead")).toEqual(["proved"]);
  });

  it("finds the handler's key dead behind the screen keymap", () => {
    const { app } = make(true);
    expect(listed(run(app, [deadBindings]), "violated")).toEqual([
      "dead: probe.pan in keymap a.own can never run: keymap a.shape binds Space to probe.shape_key, and keymap screen binds Space to probe.save first",
    ]);
  });

  it("agrees with the host on which stage took a key", () => {
    const { app, ctx } = make(false);
    app.pressKey("Space");
    ctx.mode = "shape";
    app.pressKey("Space");
    expect(app.trace.map((event) => event.takenBy)).toEqual(["keymap a.own", "keymap a.shape"]);
    expect(ctx.log).toEqual(["probe.pan", "probe.shape_key"]);
    const findings = run(app, [], { trace: true });
    expect(findings.find((finding) => finding.rule === "conformance.keys")).toMatchObject({
      status : "observed",
      message: "the declared key order decided in each of 2 recorded input(s)",
    });
  });
});

describe("a key the handler takes in code of its own, with no command", () => {
  function make(spaceFirst: "editor" | "other" | "none") {
    const model = new Model();
    model.addScope(scope("a", "A"));
    model.addScope(scope("b", "B"));
    model.addCommand({ id: "probe.reset", name: "Reset", opaque: false, reads: [] });
    model.addKeymap({
      id      : "a",
      bindings: spaceFirst === "editor" ? [{ chord: "Space", command: "probe.reset" }] : [],
    });
    model.addKeymap({
      id      : "b",
      bindings: spaceFirst === "other" ? [{ chord: "Space", command: "probe.reset" }] : [],
    });
    model.addKeymap({ id: "a.own", bindings: [{ chord: "Space" }] });
    model.setChain({ scope: "a", keymaps: ["a"], handler: "a.own" });
    model.setChain({ scope: "b", keymaps: ["b"] });
    model.keyFallbacks = { otherEditors: true };
    return model;
  }

  const rules = { name: "probe", rules: [deadBindings] };

  it("can be declared, and is live when nothing earlier binds it", () => {
    const model = make("none");
    expect(schemaText(model)).toContain("keymap a.own\n  Space -> code of its own");
    expect(check(model, rules).find((f) => f.subject === "a")?.status).toBe("proved");
  });

  it("is dead behind the editor's keymap and behind another editor's", () => {
    expect(listed(check(make("editor"), rules), "violated")).toEqual([
      "dead: Space in keymap a.own can never run: keymap a binds Space to probe.reset first",
    ]);
    expect(listed(check(make("other"), rules), "violated")).toEqual([
      "dead: Space in keymap a.own can never run: keymap b binds Space to probe.reset first",
    ]);
  });

  it("is checked against a recorded key, and survives the JSON form", () => {
    const model = make("none");
    const side = { values: new Map(), enabled: new Map<string, boolean>() };
    const event = (takenBy: string): TraceEvent => ({
      input: "key Space",
      scope: "a",
      takenBy,
      ran     : true,
      before  : side,
      after   : side,
      notified: [],
    });
    const keys = (trace: TraceEvent[]) =>
      check(model, { name: "probe", rules: [] }, { trace }).filter(
        (finding) => finding.rule === "conformance.keys"
      );
    expect(keys([event("keymap a.own")]).map((f) => f.status)).toEqual(["observed"]);
    expect(keys([event("nothing")]).map((f) => f.message)).toEqual([
      "input 0 (key Space): the model says keymap a.own takes it, and nothing did",
    ]);

    const back = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), {
      protocols: [],
      terms    : [],
    }).model;
    expect(back.chains.get("a")?.handler).toBe("a.own");
    expect(schemaText(back)).toBe(schemaText(model));
  });
});
