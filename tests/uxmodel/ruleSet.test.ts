import { describe, expect, test } from "vitest";

import { DESKTOP, TOUCH } from "../../scripts/uxmodel/index";
import { makeNotesApp } from "../../scripts/uxmodel/mockapps/notes";
import type { Rule } from "../../scripts/uxmodel/model";
import { defineUxRules, ruleSetOf } from "../../scripts/uxmodel/rule_set";

const ALWAYS: Rule = {
  kind : "custom",
  id   : "test.always",
  why  : "a rule an app adds",
  text : "holds",
  reads: {},
  check: () => [{ ok: true, subject: "x", message: "" }],
};

describe("ruleSetOf", () => {
  test("gives the house rules alone for an app that adds nothing, under the desktop profile", () => {
    const { model } = makeNotesApp().app;
    const set = ruleSetOf(model, "notes");
    expect(set.name).toBe("notes");
    expect(set.profile).toBe(DESKTOP);
    expect(set.rules.some((r) => r.id === "test.always")).toBe(false);
  });

  test("adds the app's rules after the house rules, and takes its profile", () => {
    const { model } = makeNotesApp().app;
    const bare = ruleSetOf(model, "notes");
    const set = ruleSetOf(model, "notes", defineUxRules({ rules: () => [ALWAYS], profile: TOUCH }));
    expect(set.rules.slice(0, bare.rules.length)).toEqual(bare.rules);
    expect(set.rules.at(-1)).toBe(ALWAYS);
    expect(set.profile).toBe(TOUCH);
  });

  test("puts the app's waivers on the model, where the checker reads them", () => {
    const { model } = makeNotesApp().app;
    const waiver = { rule: "house.every-command-is-visible", subject: "x()", why: "a reason" };
    const set = ruleSetOf(model, "notes", { waivers: [waiver] });
    expect(set.waivers).toContainEqual(waiver);
    expect(model.waivers).toContainEqual(waiver);
  });
});

describe("ruleSetOf with what the app showed", () => {
  test("hands the app's rules the control texts, and an empty set where there are none", () => {
    const { model } = makeNotesApp().app;
    const seen: unknown[] = [];
    const own = defineUxRules({
      rules: (_m, side) => {
        seen.push(side.text);
        return [];
      },
    });
    ruleSetOf(model, "notes", own);
    ruleSetOf(model, "notes", own, { text: { a: { label: "A" } } });
    expect(seen).toEqual([{}, { a: { label: "A" } }]);
  });
});
