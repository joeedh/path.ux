import { describe, expect, test } from "vitest";

import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { judgeBindings, resolveKey } from "../../scripts/uxmodel/keys";
import { eq, predText, state } from "../../scripts/uxmodel/predicate";
import { str } from "../../scripts/uxmodel/types";
import { type AppRead, buildModel } from "../../scripts/uxadapter/build";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { screenBindings } from "../../scripts/uxadapter/build_screen_keys";
import type { BindingRead, Declarations, StateRead, TermRead } from "../../scripts/uxadapter/types";
import { appRead, goodDeclarations } from "./fixture";

// a screen keymap the app rebuilds on a change of mode: ctrl+S always, and [ in paint mode alone

const SAVE = { chord: "ctrl+S", command: "app.undo()" };
const SMALLER = { chord: "[", command: "app.undo()" };

/** `appRead` with a screen keymap that binds what `bindings` gives for each mode. */
function withScreen(bindings: (mode: string) => BindingRead[]): AppRead {
  const read = appRead();
  return {
    ...read,
    screenKeymap: "screen.keymap",
    states: read.states.map((s) => ({
      ...s,
      keymaps: [...s.keymaps, { id: "screen.keymap", bindings: bindings(s.name) }],
    })),
  };
}

const rebuilt = (mode: string) => (mode === "paint" ? [SAVE, SMALLER] : [SAVE]);
const declared: Declarations = { ...goodDeclarations(), screenKeysWhen: { "mode.paint": ["["] } };

describe("a screen keymap whose bindings differ between states", () => {
  test("is one keymap, whose binding held in some states takes its declared condition", () => {
    const check = new DeclarationCheck();
    const { model, side } = buildModel(withScreen(rebuilt), declared, check);
    expect(check.errors).toEqual([]);
    expect(side.issues).toEqual([]);

    const bindings = model.keymaps.get("screen.keymap")!.bindings;
    expect(bindings.map((b) => [b.chord, b.when && predText(b.when)])).toEqual([
      ["ctrl+S", undefined],
      ["[", "tools.mode = PAINT"],
    ]);
    // the condition survives the JSON form
    const json = JSON.parse(JSON.stringify(schemaToJSON(model))) as ReturnType<typeof schemaToJSON>;
    const again = schemaFromJSON(json, { protocols: [], terms: [] }).model.keymaps.get(
      "screen.keymap"
    )!.bindings;
    expect(again[1].when && predText(again[1].when)).toBe("tools.mode = PAINT");

    // [ is reached from the screen only in paint mode, and is no dead binding
    const mode = [...model.terms.values()].find((t) => t.path === "tools.mode")!;
    const env = (value: string) => (term: unknown) => (term === mode ? value : undefined);
    expect(resolveKey(model, "properties", "[", env("PAINT"))?.keymap).toBe("screen.keymap");
    expect(resolveKey(model, "properties", "[", env("SHAPE"))).toBeUndefined();
    const verdict = judgeBindings(model, "layers", []).find((v) => v.candidate.chord === "[");
    expect(verdict?.verdict).toBe("live");
  });

  test("with no condition for a binding held in some states, the build fails", () => {
    const check = new DeclarationCheck();
    buildModel(withScreen(rebuilt), goodDeclarations(), check);
    expect(check.errors).toEqual([
      "the screen keymap binds [ only in paint, and no condition says when",
    ]);
  });

  test("a condition that does not hold where the binding is fails", () => {
    const check = new DeclarationCheck();
    const wrong = { ...declared, screenKeysWhen: { "mode.shape": ["["] } };
    buildModel(withScreen(rebuilt), wrong, check);
    expect(check.errors).toEqual([
      "the screen keymap binds [ while the condition of mode.shape holds, which in paint is false, and the binding was there",
      "the screen keymap binds [ while the condition of mode.shape holds, which in shape is true, and the binding was not there",
    ]);
  });

  test("a screen keymap read alike in every state has no conditional binding", () => {
    const check = new DeclarationCheck();
    const { model } = buildModel(
      withScreen(() => [SAVE, SMALLER]),
      declared,
      check
    );
    expect(check.errors).toEqual([]);
    expect(model.keymaps.get("screen.keymap")!.bindings.every((b) => b.when === undefined)).toBe(
      true
    );
  });
});

describe("a hotkey that runs nothing", () => {
  const NOTHING = { chord: "ctrl+D" };
  const inertDecl: Declarations = {
    ...goodDeclarations(),
    inertKeys: [{ keymap: "screen.keymap", chords: ["ctrl+D"], why: "held from the browser" }],
  };

  test("declared inert, is an inert binding and no route", () => {
    const check = new DeclarationCheck();
    const { model, side } = buildModel(
      withScreen(() => [SAVE, NOTHING]),
      inertDecl,
      check
    );
    expect(check.errors).toEqual([]);
    expect(side.issues).toEqual([]);
    expect(model.keymaps.get("screen.keymap")!.bindings[1]).toEqual({
      chord: "ctrl+D",
      inert: true,
    });
    expect(model.routes.filter((r) => r.chord === "ctrl+D")).toEqual([]);
  });

  test("not declared, is a callback the issues name", () => {
    const { side } = buildModel(
      withScreen(() => [SAVE, NOTHING]),
      goodDeclarations(),
      new DeclarationCheck()
    );
    expect(side.issues).toEqual([
      "the hotkey ctrl+D in screen.keymap runs a callback and names no command",
    ]);
  });

  test("declared where no hotkey runs nothing, fails", () => {
    const check = new DeclarationCheck();
    buildModel(
      withScreen(() => [SAVE, { chord: "ctrl+D", command: "app.undo()" }]),
      inertDecl,
      check
    );
    expect(check.errors).toEqual([
      "the key ctrl+D is declared inert in screen.keymap, which has no hotkey for it that runs nothing",
    ]);
  });
});

// the reviewer's probe p5, on screenBindings alone
describe("the screen keymap read across states (p5)", () => {
  const mode = state("tools.mode", str);
  const conditions = { "toolmode.paint": eq(mode, "PAINT"), "toolmode.shape": eq(mode, "SHAPE") };
  const at = (name: string, m: string, bindings: BindingRead[]): StateRead => ({
    name,
    areas  : [],
    keymaps: [{ id: "screen", bindings }],
    values : { "tools.mode": m },
    issues : [],
  });
  const terms: TermRead[] = [
    { path: "tools.mode", prop: "StringProperty", type: str, keyed: false },
  ];
  const read = (states: StateRead[], screenKeysWhen?: Record<string, string[]>) => {
    const check = new DeclarationCheck();
    const issues: string[] = [];
    const out = screenBindings(
      { states, terms, screenKeymap: "screen" },
      { screenKeysWhen },
      check,
      conditions,
      issues
    );
    return { out, errors: check.errors, issues };
  };
  const runsA = { chord: "S", command: "a" };
  const nothing = { chord: "S" };

  test("bindings of one chord in another order in another state fail the read", () => {
    const { errors } = read([
      at("p", "PAINT", [runsA, nothing]),
      at("s", "SHAPE", [nothing, runsA]),
    ]);
    expect(errors).toEqual([
      "p and s try the screen keymap's bindings of S in different orders, which one keymap cannot state",
    ]);
  });

  // the reviewer's probes (review 29): only the order within one chord decides a key
  describe("an honest keymap reads", () => {
    const z = { chord: "Z", command: "z" };
    const q = { chord: "Q", command: "q" };
    const merged = (states: StateRead[], screenKeysWhen?: Record<string, string[]>) => {
      const { out, errors } = read(states, screenKeysWhen);
      expect(errors).toEqual([]);
      return out?.bindings.map((b) => `${b.chord}->${b.command ?? "-"}${b.when ? " when" : ""}`);
    };
    const paintS = { "toolmode.paint": ["S"] };

    test("another chord's binding moving past a chord's bindings (h4)", () => {
      expect(
        merged([at("s", "SHAPE", [nothing, q]), at("p", "PAINT", [runsA, q, nothing])], paintS)
      ).toEqual(["S->a when", "S->-", "Q->q"]);
    });

    test("one relative order, an extra key in one state (h1)", () => {
      expect(
        merged([at("p", "PAINT", [runsA, z, nothing]), at("s", "SHAPE", [runsA, nothing])], {
          "toolmode.paint": ["Z"],
        })
      ).toEqual(["S->a", "Z->z when", "S->-"]);
    });

    test("a binding in one state only, in either order of the states (h2, h3)", () => {
      const p = at("p", "PAINT", [z, runsA, nothing]);
      const sh = at("s", "SHAPE", [z, nothing]);
      expect(merged([p, sh], paintS)).toEqual(["Z->z", "S->a when", "S->-"]);
      expect(merged([sh, p], paintS)).toEqual(["Z->z", "S->a when", "S->-"]);
    });

    test("bindings each state holds a different part of, in one order (h5)", () => {
      // both bindings lack a condition, which is all the read refuses
      const { errors } = read(
        [at("x", "X", [nothing]), at("s", "SHAPE", [runsA]), at("p", "PAINT", [runsA, nothing])],
        {}
      );
      expect(errors.filter((e) => /order/.test(e))).toEqual([]);
    });
  });

  test("a chord screenKeysWhen names that every state binds alike is an issue", () => {
    const b = { chord: "B", command: "b" };
    const { errors, issues } = read([at("p", "PAINT", [runsA, b]), at("s", "SHAPE", [runsA])], {
      "toolmode.paint": ["B", "S"],
    });
    expect(errors).toEqual([]);
    expect(issues).toEqual([
      "screenKeysWhen names S, which the screen keymap binds alike in every state, or not at all",
    ]);
  });

  test("a binding present where its condition fails is refused", () => {
    const { errors } = read(
      [at("p", "PAINT", [runsA]), at("s", "SHAPE", [{ chord: "S", command: "c" }])],
      { "toolmode.paint": ["S"] }
    );
    expect(errors).toEqual([
      "the screen keymap binds S while the condition of toolmode.paint holds, which in p is true, and the binding was not there",
      "the screen keymap binds S while the condition of toolmode.paint holds, which in s is false, and the binding was there",
    ]);
  });

  test("screenKeysWhen with a screen keymap the same in every state is an issue", () => {
    const { out, issues } = read([at("p", "PAINT", [runsA]), at("s", "SHAPE", [runsA])], {
      "toolmode.paint": ["S"],
    });
    expect(out).toBeUndefined();
    expect(issues).toEqual([
      "screenKeysWhen names S, and the screen keymap binds the same keys in every state",
    ]);
  });
});
