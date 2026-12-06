// Review 10, C: honest sessions on the mock apps withdraw nothing
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeTouchDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram_touch";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../../scripts/uxmodel/mockapps/notes";
import { type App } from "../../../scripts/uxmodel/mockhost/host";

// a small seeded generator, so a failure repeats
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function session(app: App<unknown>, seed: number, steps: number) {
  const r = rng(seed);
  const choose = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]!;
  const chords = [
    ...new Set([...app.model.keymaps.values()].flatMap((k) => k.bindings.map((b) => b.chord))),
    "Escape",
    "Enter",
    "A",
  ];
  const surfaces = [...app.surfaces.keys()];
  for (let i = 0; i < steps; i++) {
    const roll = r();
    if (roll < 0.35) {
      const nodes = [...app.model.nodes.keys()].filter((id) => !id.includes("surface:"));
      const members = app.families.flatMap((f) => {
        const set = app.model.env(f.members);
        return set instanceof Set ? [...set].map((m) => `${f.prefix}${String(m)}`) : [];
      });
      app.click(choose([...nodes, ...members]));
    } else if (roll < 0.65) {
      app.pressKey(choose(chords));
    } else if (surfaces.length > 0) {
      const shapes = (app.ctx as { shapes?: Map<string, unknown> }).shapes;
      const shape = shapes && shapes.size > 0 && r() < 0.6 ? choose([...shapes.keys()]) : undefined;
      app.pointer(choose(surfaces), choose(["press", "move", "release", "hold", "cancel"]), {
        shape,
        button: choose(["left", "left", "right"]),
        shift : r() < 0.2,
        dx    : 3,
      });
    } else {
      app.pressKey(choose(chords));
    }
  }
}

const apps: Record<string, () => App<unknown>> = {
  diagram: () => makeDiagramApp().app as App<unknown>,
  notes  : () => makeNotesApp().app as App<unknown>,
  touch  : () => makeTouchDiagramApp().app as App<unknown>,
};

// static results decided without evidence and undecided with it, other than through a gesture the
// touch app really does let a toolbar click interrupt
const withdrawn = (bare: readonly Finding[], out: readonly Finding[]) => {
  const key = (f: Finding) => `${f.rule}|${f.subject}`;
  const before = new Map(bare.filter((f) => f.tier === "static").map((f) => [key(f), f.status]));
  return out
    .filter(
      (f) =>
        (f.tier === "static" &&
          f.status === "unverified" &&
          ["proved", "violated"].includes(before.get(key(f)) ?? "") &&
          !f.message.includes("given exclusive-gesture:")) ||
        (f.rule.startsWith("conformance") && f.status === "violated")
    )
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`);
};

describe("review 11 C: longer honest sessions", () => {
  for (const [name, make] of Object.entries(apps)) {
    for (const seed of Array.from({ length: 25 }, (_, i) => i + 101)) {
      it(`${name} seed ${seed}: trace and snapshot withdraw nothing`, () => {
        const app = make();
        try {
          session(app, seed, 200);
        } catch (error) {
          // the app's own code refused the input; the trace up to here stands
          void error;
        }
        const rules = rulesFor(app.model, "desktop", houseRules);
        const out = check(app.model, rules, { trace: app.trace, snapshot: app.snapshot() });
        const lost = withdrawn(check(app.model, rules), out);
        if (name === "touch" && brokenBy.has(seed)) {
          // the app's own fault, pinned below: only what rests on items-exist is withdrawn
          expect(lost.length).toBeGreaterThan(0);
          expect(lost.filter((line) => !line.includes(itemsExist))).toEqual([]);
        } else {
          expect(lost).toEqual([]);
        }
      });
    }
  }
});

// the touch app lets a pressed shape be deleted, and the release then picks the shape that is
// gone; a fault in the app that these seeds reach, and not fixed here
const brokenBy = new Set([111, 113]);
const itemsExist = "given Selection.items-exist@canvas, which the evidence breaks";

describe("review 11 C: the touch app breaks its own items-exist invariant", () => {
  for (const seed of brokenBy) {
    it(`PINNED: touch seed ${seed} ends with evidence that breaks Selection.items-exist`, () => {
      const app = apps.touch();
      try {
        session(app, seed, 200);
      } catch (error) {
        void error;
      }
      const out = check(app.model, rulesFor(app.model, "desktop", houseRules), {
        trace   : app.trace,
        snapshot: app.snapshot(),
      });
      expect(
        out.some(
          (f) =>
            f.rule === "Selection.items-exist@canvas" &&
            f.tier !== "static" &&
            f.status === "violated"
        )
      ).toBe(true);
    });
  }
});
