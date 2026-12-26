import { describe, expect, test } from "vitest";

import { makeNotesApp } from "../../scripts/uxmodel/mockapps/notes";
import { Model } from "../../scripts/uxmodel/model";
import {
  UNBUILT_RULE,
  UNDECLARED_RULE,
  unbuiltIn,
  undeclaredIn,
  undeclaredText,
} from "../../scripts/uxmodel/undeclared";

// a model that declares only some of what the notes app has

/** The notes app's own model, which declares all of it. */
const read = () => makeNotesApp().app.model;

describe("undeclaredIn", () => {
  test("lists nothing when the model declares what the app has", () => {
    expect(undeclaredIn(read(), read())).toEqual([]);
  });

  test("lists each command, term, control and key an empty model lacks, by kind", () => {
    const found = undeclaredIn(new Model(), read());
    const kinds = new Set(found.map((u) => u.kind));
    expect(kinds).toEqual(new Set(["command", "term", "control", "key"]));
    expect(found.map((u) => `${u.kind} ${u.id}`)).toEqual(
      [...found.map((u) => `${u.kind} ${u.id}`)].sort((a, b) => a.localeCompare(b))
    );
  });

  test("a waiver naming undeclared and kind:id excuses that one only", () => {
    const all = undeclaredIn(new Model(), read());
    const first = all[0];
    const waiver = { rule: UNDECLARED_RULE, subject: `${first.kind}:${first.id}`, why: "a reason" };
    const rest = undeclaredIn(new Model(), read(), [waiver]);
    expect(rest).toEqual(all.slice(1));
  });
});

describe("unbuiltIn", () => {
  test("lists what the model declares and the app lacks, the other way round", () => {
    expect(unbuiltIn(read(), read())).toEqual([]);
    const lacking = unbuiltIn(read(), new Model());
    expect(lacking).toEqual(undeclaredIn(new Model(), read()));
    const waiver = {
      rule: UNBUILT_RULE,
      subject: `${lacking[0].kind}:${lacking[0].id}`,
      why: "later",
    };
    expect(unbuiltIn(read(), new Model(), [waiver])).toEqual(lacking.slice(1));
  });

  test("an undeclared waiver does not excuse an unbuilt one", () => {
    const [first] = undeclaredIn(new Model(), read());
    const waiver = { rule: UNDECLARED_RULE, subject: `${first.kind}:${first.id}`, why: "x" };
    expect(unbuiltIn(read(), new Model(), [waiver])).toContainEqual(first);
  });
});

describe("undeclaredText", () => {
  test("leads with a count by kind and then lists each", () => {
    const text = undeclaredText([
      { kind: "command", id: "a()" },
      { kind: "command", id: "b()" },
      { kind: "term", id: "x.y" },
    ]);
    expect(text.split("\n")).toEqual([
      "undeclared: 2 commands, 1 term",
      "  command a()",
      "  command b()",
      "  term x.y",
    ]);
  });

  test("names the direction", () => {
    expect(undeclaredText([{ kind: "key", id: "k: a" }], false, "unbuilt")).toBe("unbuilt: 1 key");
  });

  test("says so when there is nothing", () => {
    expect(undeclaredText([])).toBe("nothing undeclared");
  });
});
