// controls-follow-commands: a drawn control against its command's answer, and pending answers
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { rulesText, snapshotText } from "../../../scripts/uxmodel/emit";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
  type SnapshotJSON,
} from "../../../scripts/uxmodel/json";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeTouchDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram_touch";
import { makeNotesApp } from "../../../scripts/uxmodel/mockapps/notes";
import { tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule, type Snapshot } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const follow: Rule = { kind: "controls-follow-commands", id: "cf", why: "" };
const pick = (out: readonly Finding[], ids: readonly string[] = ["cf"]) =>
  out.filter((f) => ids.includes(f.rule)).map((f) => `${f.status} ${f.subject}: ${f.message}`);

const flag = state("cf.flag", bool);
const doc = { flag: false };
const Save = tool<typeof doc>({
  id      : "cf.save",
  name    : "Save",
  requires: eq(flag, true),
  reads   : [flag],
  refuse  : "Nothing to save.",
  run     : () => {},
});
const make = (neverGreyed = false) =>
  appOf(
    doc,
    new Probe<typeof doc>("a", [], (ux) => {
      ux.state(flag, () => doc.flag);
      ux.toolbar().tool(Save, { neverGreyed });
      ux.menu("m", "M").tool(Save);
    })
  );
const button = "a/cmd:cf.save";
const row = "a.menu.m/cmd:cf.save";
const run = (app: ReturnType<typeof make>, snapshot?: Snapshot, rules: Rule[] = [follow]) =>
  check(app.model, rulesFor(app.model, "t", rules), snapshot === undefined ? {} : { snapshot });

describe("controls-follow-commands", () => {
  it("is unverified with no evidence, in one finding, and has no static tier", () => {
    const out = run(make());
    expect(pick(out)).toEqual([
      "unverified controls: no snapshot was supplied, so none of 2 control(s) that name a command was compared with it",
    ]);
    expect(out.filter((f) => f.rule === "cf").every((f) => f.tier === "snapshot")).toBe(true);
  });

  it("is observed where the drawn flag follows a refusal, and unverified where not shown", () => {
    doc.flag = false;
    const app = make();
    expect(pick(run(app, app.snapshot()))).toEqual([
      `observed ${button}: drawn disabled as cf.save refuses, in 1 recorded state`,
      `unverified ${row}: never compared with cf.save: the snapshot does not show the control`,
    ]);
  });

  it("is observed where the drawn flag follows a command that may run", () => {
    doc.flag = true;
    const app = make();
    expect(pick(run(app, app.snapshot()))[0]).toBe(
      `observed ${button}: drawn enabled as cf.save may run, in 1 recorded state`
    );
    doc.flag = false;
  });

  it("is violated for a button that never greys out, naming the refusal", () => {
    doc.flag = false;
    const app = make(true);
    expect(pick(run(app, app.snapshot()))[0]).toBe(
      `violated ${button}: in the snapshot, drawn enabled while cf.save refuses: Nothing to save.`
    );
  });

  it("is violated for a control drawn disabled while its command may run", () => {
    doc.flag = true;
    const app = make();
    const shot = app.snapshot();
    const nodes = new Map(shot.nodes);
    nodes.set(button, { present: true, enabled: false });
    expect(pick(run(app, { ...shot, nodes }))[0]).toBe(
      `violated ${button}: in the snapshot, drawn disabled while cf.save may run`
    );
    doc.flag = false;
  });

  it("is unverified where the command's answer is missing", () => {
    const app = make();
    const shot = app.snapshot();
    expect(pick(run(app, { ...shot, commands: new Map() }))[0]).toBe(
      `unverified ${button}: never compared with cf.save: the snapshot records no answer for cf.save`
    );
  });

  it("reads no requires: a model whose requires disagrees with the app changes nothing", () => {
    doc.flag = false;
    const app = make();
    const shot = app.snapshot();
    const commands = new Map([["cf.save", { enabled: true }]]);
    const nodes = new Map(shot.nodes);
    nodes.set(button, { present: true, enabled: true });
    // the app says Save may run although requires fails; the rule compares only the two flags
    expect(pick(run(app, { ...shot, commands, nodes }))[0]).toBe(
      `observed ${button}: drawn enabled as cf.save may run, in 1 recorded state`
    );
  });
});

describe("a pending answer", () => {
  const pendingShot = (app: ReturnType<typeof make>): Snapshot => ({
    ...app.snapshot(),
    commands: new Map([["cf.save", { enabled: false, pending: true }]]),
  });
  const enabled: Rule = {
    kind   : "enabled",
    id     : "en",
    why    : "",
    command: "cf.save",
    when   : eq(flag, false),
    expect : false,
  };

  it("is nothing tested for controls-follow-commands", () => {
    const app = make(true);
    expect(pick(run(app, pendingShot(app)))[0]).toBe(
      `unverified ${button}: never compared with cf.save: the app has asked whether cf.save may run and has no answer yet`
    );
  });

  it("is nothing tested for conformance.requires", () => {
    const app = make();
    expect(pick(run(app, pendingShot(app)), ["conformance.requires"])).toEqual([
      "unverified cf.save: the app has asked whether cf.save may run and has no answer yet, so its requires was not compared in the snapshot",
    ]);
  });

  it("is nothing tested for an opaque command's enabled rule", () => {
    const app = make();
    app.model.commands.set("cf.save", { ...app.model.commands.get("cf.save")!, opaque: true });
    expect(pick(run(app, pendingShot(app), [enabled]), ["en"])).toEqual([
      "unverified cf.save: the app has asked whether cf.save may run and has no answer yet, so nothing was compared",
    ]);
  });

  it("goes through the JSON form and the text view, and refuses a refusal beside it", () => {
    const app = make();
    const schema = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      terms    : [flag],
    });
    const json = JSON.parse(JSON.stringify(snapshotToJSON(pendingShot(app)))) as SnapshotJSON;
    expect(snapshotFromJSON(json, schema).commands.get("cf.save")).toEqual({
      enabled: false,
      pending: true,
    });
    expect(snapshotText(app.model, pendingShot(app))).toContain("command cf.save pending");
    const both = {
      ...json,
      commands: [{ id: "cf.save", enabled: false, pending: true, refusal: "No." }],
    };
    expect(() => snapshotFromJSON(both, schema)).toThrow(/pending and refused at once/);
  });
});

describe("controls-follow-commands as data", () => {
  it("goes through the JSON form and the text view", () => {
    const app = make();
    app.model.guarantee(follow);
    const back = schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(app.model))), {
      protocols: [],
      terms    : [flag],
    }).model;
    expect(back.guarantees).toEqual([follow]);
    expect(rulesText(rulesFor(back, "t", []))).toContain(
      "rule cf: require every drawn control to be enabled exactly while its command may run"
    );
  });
});

describe("controls-follow-commands on the mock apps", () => {
  // a small seeded generator, so a failure repeats
  const rng = (seed: number) => {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  };
  const apps: Record<string, () => App<unknown>> = {
    diagram: () => makeDiagramApp().app as App<unknown>,
    notes  : () => makeNotesApp().app as App<unknown>,
    touch  : () => makeTouchDiagramApp().app as App<unknown>,
  };
  for (const [name, build] of Object.entries(apps)) {
    it(`${name}: an honest session stays observed or unverified`, () => {
      const app = build();
      const r = rng(7);
      const chords = [
        ...new Set([...app.model.keymaps.values()].flatMap((k) => k.bindings.map((b) => b.chord))),
      ];
      const nodes = [...app.model.nodes.keys()].filter((id) => !id.includes("surface:"));
      for (let i = 0; i < 60; i++) {
        try {
          if (r() < 0.5) {
            app.click(nodes[Math.floor(r() * nodes.length)]!);
          } else {
            app.pressKey(chords[Math.floor(r() * chords.length)]!);
          }
        } catch (error) {
          void error;
        }
      }
      const out = pick(
        check(app.model, rulesFor(app.model, "t", [follow]), { snapshot: app.snapshot() })
      );
      expect(out.filter((line) => line.startsWith("violated"))).toEqual([]);
      expect(out.some((line) => line.startsWith("observed"))).toBe(true);
    });
  }
});
