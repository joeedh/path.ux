// Review 17 probes: neighbours of the review 16 fixes
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { makeSplitApp, V } from "../../../scripts/uxmodel/mockapps/diagram_split";
import { CanvasEditor, makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, state, type Term } from "../../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";
import { bool } from "../../../scripts/uxmodel/types";
import { session } from "../instances/session";
import { appOf, Probe } from "../probe";

// the reviewer's log of what each probe saw, kept as a no-op
const say = (...parts: unknown[]) => void parts;
const line = (f: Finding) =>
  `${f.rule} ${f.status} ${f.subject}: ${f.message}${f.instance ? ` [${f.instance}]` : ""}`;
const bad = (out: readonly Finding[]) =>
  out.filter((f) => f.status === "violated" && f.tier !== "static").map(line);
const desk = (app: App<unknown>, extra: Rule[] = []) => {
  const r = rulesFor(app.model, "desktop", houseRules);
  return { ...r, rules: [...r.rules, ...extra] };
};

function split(options: { readonly honest?: boolean } = {}) {
  const made = makeSplitApp(options);
  return { ...made, app: made.app as App<unknown> };
}

describe("review17: item 1 neighbours", () => {
  it("a derived state over an instance term, and a command that requires it", () => {
    const { app } = split();
    // shared by declaration, but computed from the zoom of the instance in use
    const Zoomed = state("view.zoomed", bool);
    app.derive(Zoomed, eq(V.zoom, "2"));
    const Unzoom = tool({
      id      : "view.unzoom",
      name    : "Unzoom",
      requires: eq(Zoomed, true),
      writes  : [V.zoom],
      run     : () => {},
    });
    app.setScreenKeymap(keymap("screen2", [["F8", Unzoom]]) as never);
    app.pressKey("=");
    app.useInstance("B");
    app.pressKey("F8");
    const snapshot = app.snapshot();
    const out = check(app.model, desk(app), { snapshot, trace: app.trace });
    say("DERIVED", bad(out).join(" | "));
    expect(bad(out)).toEqual([]);
  });
});

// the split app with the other-editors fallback on, and one or two canvases open
function keyCounts(instances: number, fallback: boolean, seed: number) {
  const { app, doc, canvas } = split();
  if (instances === 1) {
    app.instances.delete("B");
    doc.views.delete("B");
    app.useInstance("A");
  }
  app.setTryOtherEditors(fallback);
  void canvas;
  try {
    session(app, seed, 200);
  } catch {
    return { status: "crash", doubts: 0, violated: [] as string[] };
  }
  const out = check(app.model, desk(app), { trace: app.trace });
  const keys = out.filter((f) => f.rule === "conformance.keys");
  return {
    status  : keys.map((f) => f.status).join(","),
    doubts  : keys.filter((f) => f.message.includes("fallback to other editors")).length,
    violated: keys.filter((f) => f.status === "violated").map((f) => f.message),
  };
}

describe("review17: item 1, a derived state declared per instance", () => {
  it("derive over an instance term with the derived term instanceOf canvas", () => {
    const { app } = split();
    const Zoomed = state("view.zoomed2", bool, { instanceOf: "canvas" });
    app.derive(Zoomed, eq(V.zoom, "2"));
    app.pressKey("=");
    const out = check(app.model, desk(app), { snapshot: app.snapshot(), trace: app.trace });
    say(
      "DERIVED-INST problems:",
      app.model.problems.join(" / "),
      app.model.scopeProblems().join(" / ")
    );
    say(
      "DERIVED-INST",
      out
        .filter((f) => f.subject.includes("zoomed2") || f.rule.includes("zoomed2"))
        .map(line)
        .join(" | ")
    );
  });
});

describe("review17: item 2, the fallback doubt", () => {
  it(
    "counts key results doubted for the fallback, one and two canvases, fallback on and off",
    { timeout: 600000 },
    () => {
      const rows: string[] = [];
      for (const instances of [1, 2]) {
        for (const fallback of [true, false]) {
          let doubts = 0;
          const statuses = new Map<string, number>();
          const violated: string[] = [];
          for (let seed = 1; seed <= 20; seed++) {
            const c = keyCounts(instances, fallback, seed);
            doubts += c.doubts;
            statuses.set(c.status, (statuses.get(c.status) ?? 0) + 1);
            violated.push(...c.violated);
          }
          rows.push(
            `instances=${instances} fallback=${fallback}: doubts=${doubts} statuses=${JSON.stringify([...statuses])} violated=${violated.length} ${violated.slice(0, 2).join(" / ")}`
          );
        }
      }
      say(rows.join("\n"));
    }
  );

  it("a dishonest host with one canvas open: a key the fallback hands to the wrong taker", () => {
    // the plain diagram app has no instances: a wrong taker there is violated
    const plain = makeDiagramApp().app as App<unknown>;
    plain.setTryOtherEditors(true);
    plain.active = plain.editors.find((e) => e.scope.id === "outline");
    plain.pressKey("ctrl+A");
    const one = split();
    one.app.instances.delete("B");
    one.doc.views.delete("B");
    one.app.useInstance("A");
    one.app.setTryOtherEditors(true);
    one.app.active = one.app.editors.find((e) => e.scope.id === "outline");
    one.app.pressKey("ctrl+A");
    const lie = (trace: readonly TraceEvent[]) =>
      trace.map((e) => ({ ...e, takenBy: "keymap canvas", command: "diagram.select_all" }));
    const p = check(plain.model, desk(plain), { trace: lie(plain.trace) });
    const s = check(one.app.model, desk(one.app), { trace: lie(one.app.trace) });
    const keys = (out: readonly Finding[]) =>
      out.filter((f) => f.rule === "conformance.keys").map(line);
    say("ONE-CANVAS plain:", keys(p).join(" | "));
    say("ONE-CANVAS split:", keys(s).join(" | "));
    say("takers", plain.trace[0]!.takenBy, one.app.trace[0]!.takenBy);
  });
});

describe("review17: item 4 neighbours", () => {
  it("an input whose own instance is closed by it, and one whose instance it opened", () => {
    const { app, doc } = split();
    app.useInstance("B");
    app.pressKey("=");
    // the input closes B: B is listed before it and not after it
    const [zoom] = app.trace;
    const closed: TraceEvent = {
      ...zoom!,
      after: {
        ...zoom!.after,
        instances     : zoom!.after.instances!.filter((r) => r.id !== "B"),
        activeInstance: "A",
      },
    };
    // the input opens C: C is listed after it only, and the input names C
    const opened: TraceEvent = {
      ...zoom!,
      before  : { ...zoom!.after, activeInstance: "A" },
      after: {
        ...zoom!.after,
        instances: [
          ...zoom!.after.instances!,
          {
            id    : "C",
            scope : "canvas",
            values: new Map<Term, unknown>([
              [V.zoom, "1"],
              [V.grid, false],
            ]),
          },
        ],
        activeInstance: "C",
      },
      instance: "C",
    };
    void doc;
    for (const [name, trace] of [
      ["closed", [closed]],
      ["opened", [opened]],
    ] as const) {
      const out = check(app.model, desk(app), { trace });
      say(
        `ITEM4 ${name}:`,
        out
          .filter((f) => f.tier === "trace" && f.status !== "observed")
          .map(line)
          .join(" | ")
      );
      say(
        `ITEM4 ${name} observed:`,
        out
          .filter((f) => f.tier === "trace" && f.status === "observed")
          .map(line)
          .join(" | ")
      );
      expect(bad(out)).toEqual([]);
    }
  });
});

describe("review17: item 7 neighbour", () => {
  it("a custom rule that reads only the state before each input", () => {
    const Loaded = state("s.loaded", bool);
    const doc = { loaded: false };
    const Load = tool({
      id          : "s.load",
      name        : "Load",
      writes      : [Loaded],
      asynchronous: true,
      run         : () => void (doc.loaded = true),
    });
    const app = appOf<unknown>(
      doc,
      new Probe<unknown>("pane", [keymap("pane", [["L", Load]])], () => {})
    );
    app.state(Loaded, () => doc.loaded);
    app.pressKey("L");
    app.settle();
    app.pressKey("L");
    app.settle();
    const custom = {
      kind : "custom",
      id   : "s.before-only",
      why  : "test",
      check: (_m: unknown, evidence: { trace?: readonly TraceEvent[] }) => [
        {
          ok: (evidence.trace ?? []).every((e) => typeof e.before.values.get(Loaded) === "boolean"),
          subject: "s.loaded",
          message: "recorded before every input",
          tier   : "trace" as const,
        },
      ],
    } as unknown as Rule;
    const staticRule = {
      kind : "custom",
      id   : "s.static",
      why  : "test",
      check: () => [{ ok: false, subject: "model", message: "a model-only fault" }],
    } as unknown as Rule;
    const out = check(app.model, desk(app, [custom, staticRule]), { trace: app.trace });
    say(
      "CUSTOM-BEFORE",
      out
        .filter((f) => f.rule.startsWith("s."))
        .map(line)
        .join(" | ")
    );
  });
});

describe("review17: item 6, exclusive-gesture on master's diagram app", () => {
  it(
    "the plain diagram app breaks exclusive-gesture under the same driver",
    { timeout: 600000 },
    () => {
      let seeds = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const app = makeDiagramApp().app as App<unknown>;
        try {
          session(app, seed, 120);
        } catch {
          continue;
        }
        const out = check(app.model, desk(app), { trace: app.trace });
        if (
          out.some((f) => f.rule === "exclusive-gesture:canvas.pick" && f.status === "violated")
        ) {
          seeds++;
        }
      }
      say("PLAIN exclusive-gesture violated on seeds:", seeds, "of 20");
      void CanvasEditor;
    }
  );
});

describe("review17: item 6 tally", () => {
  it("violated on the honest split app over 20 seeds, by rule", { timeout: 600000 }, () => {
    const tally = new Map<string, number>();
    const sample = new Map<string, string>();
    for (let seed = 1; seed <= 20; seed++) {
      const app = makeSplitApp().app as App<unknown>;
      try {
        session(app, seed, 120);
      } catch {
        tally.set("CRASH", (tally.get("CRASH") ?? 0) + 1);
        continue;
      }
      const out = check(app.model, desk(app), { trace: app.trace, snapshot: app.snapshot() });
      for (const f of out.filter((x) => x.status === "violated")) {
        const k = `${f.tier} ${f.rule}`;
        tally.set(k, (tally.get(k) ?? 0) + 1);
        if (!sample.has(k)) sample.set(k, `seed ${seed}: ${line(f)}`);
      }
    }
    say("TALLY", JSON.stringify([...tally]));
    say([...sample.values()].join("\n"));
  });
});
