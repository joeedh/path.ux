import { describe, expect, test } from "vitest";

import {
  boundKeysHeld,
  distinctNames,
  hotkeyText,
  houseReviewRules,
  refusalText,
  removalsUndoable,
  tooltipNamesHotkey,
  type TraceEvent,
} from "../../scripts/uxmodel/index";
import { makeNotesApp } from "../../scripts/uxmodel/mockapps/notes";
import type { CustomResult, Model, Rule } from "../../scripts/uxmodel/model";

// The review rules an app opts into: each is run on the notes mock app's model with the text or the
// trace that makes it pass, and with the one that makes it fail

type CustomRule = Extract<Rule, { kind: "custom" }>;

const NEW = "list/cmd:notes.new";
const DELETE = "list/cmd:notes.delete";

const model = (): Model => makeNotesApp().app.model;

function run(rule: CustomRule, m: Model, trace?: readonly TraceEvent[]): readonly CustomResult[] {
  return rule.check(m, { trace } as Parameters<CustomRule["check"]>[1]);
}

const event = (input: string, takenBy: string) => ({ input, takenBy }) as unknown as TraceEvent;

describe("distinctNames", () => {
  test("passes when controls that run different commands read differently", () => {
    const text = { [NEW]: { label: "New" }, [DELETE]: { label: "Delete" } };
    expect(run(distinctNames(text), model()).every((r) => r.ok)).toBe(true);
  });

  test("fails when two controls in one scope share a label and run different commands", () => {
    const text = { [NEW]: { label: "Go" }, [DELETE]: { label: "Go" } };
    expect(run(distinctNames(text), model()).some((r) => !r.ok)).toBe(true);
  });
});

describe("hotkeyText", () => {
  test("passes when every text joins and names its key alike", () => {
    const text = { a: { hotkey: "Ctrl+N" }, b: { hotkey: "Ctrl+A" } };
    expect(run(hotkeyText(text), model()).every((r) => r.ok)).toBe(true);
  });

  test("fails the text that joins its parts another way", () => {
    const text = { a: { hotkey: "Ctrl+N" }, b: { hotkey: "Ctrl+A" }, c: { hotkey: "Ctrl + S" } };
    const failed = run(hotkeyText(text), model()).filter((r) => !r.ok);
    expect(failed.map((r) => r.subject)).toEqual(["c"]);
  });
});

describe("tooltipNamesHotkey", () => {
  test("passes a tooltip that names the key, and fails one that does not", () => {
    const named = { [NEW]: { tooltip: "New note (Ctrl+N)" } };
    const silent = { [NEW]: { tooltip: "New note" } };
    expect(run(tooltipNamesHotkey(named), model()).map((r) => r.ok)).toEqual([true]);
    expect(run(tooltipNamesHotkey(silent), model()).map((r) => r.ok)).toEqual([false]);
  });
});

describe("removalsUndoable", () => {
  test("names the command that is not undoable, and the one the model lacks", () => {
    const results = run(removalsUndoable(["notes.delete", "notes.nothing"]), model());
    expect(results.map((r) => r.ok)).toEqual([false, false]);
    expect(results[1].message).toBe("the model has no such command");
  });
});

describe("boundKeysHeld", () => {
  test("fails a bound key that was seen and not prevented", () => {
    const seen = event("key ctrl+N", "list saw the key and did not prevent it");
    const held = event("key ctrl+N", "list");
    const rule = boundKeysHeld(model());
    expect(run(rule, model(), [seen]).map((r) => r.ok)).toEqual([false]);
    expect(run(rule, model(), [held]).map((r) => r.ok)).toEqual([true]);
  });

  test("leaves a key no keymap binds alone", () => {
    const rule = boundKeysHeld(model());
    expect(run(rule, model(), [event("key F13", "saw the key and did not prevent it")])).toEqual(
      []
    );
  });
});

describe("ids", () => {
  test("a rule is named house.<name> unless the app gives its own id", () => {
    expect(hotkeyText({}).id).toBe("house.hotkey-text");
    expect(hotkeyText({}, { id: "app.hotkey-text" }).id).toBe("app.hotkey-text");
    expect(removalsUndoable([], { id: "app.removals" }).id).toBe("app.removals");
  });
});

describe("refusal rules", () => {
  test("fail to build without the term they read", () => {
    expect(() => refusalText(model(), { refusal: "lastRefusal" })).toThrow(/no term lastRefusal/);
  });
});

describe("houseReviewRules", () => {
  const ids = (options: Parameters<typeof houseReviewRules>[1]) =>
    houseReviewRules(model(), options).map((r) => r.id);

  test("lists only the rules the options let it run", () => {
    expect(ids({})).toEqual(["house.bound-keys-held"]);
    expect(ids({ text: {}, removals: ["notes.delete"], refusal: "lastRefusal" })).toEqual([
      "house.distinct-names",
      "house.hotkey-text",
      "house.tooltip-names-hotkey",
      "house.bound-keys-held",
      "house.removals-undoable",
    ]);
  });
});
