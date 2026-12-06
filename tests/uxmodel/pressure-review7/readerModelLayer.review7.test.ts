// Review 7, item A: the JSON reader builds its model through the `Model` methods, so the model
// derives every problem from what the form holds, and a form the model layer could not hold is
// refused
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  type SchemaCode,
  type SchemaJSON,
} from "../../../scripts/uxmodel/json";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeTouchDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram_touch";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../../scripts/uxmodel/mockapps/notes";
import { Clipboard, Modal, Searchable } from "../../../scripts/uxmodel/mockapps/notes_protocols";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Model, type Rule } from "../../../scripts/uxmodel/model";
import { state } from "../../../scripts/uxmodel/predicate";
import { kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { replay } from "./replay";

const code: SchemaCode = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};
const bare: SchemaCode = { protocols: [], terms: [] };
const formOf = (model: Model) => JSON.parse(JSON.stringify(schemaToJSON(model))) as SchemaJSON;
const show = (out: readonly Finding[], rule: string) =>
  out.filter((f) => f.rule === rule).map((f) => `${f.status}: ${f.message}`);

function refusal(json: SchemaJSON, with_ = bare): string {
  try {
    schemaFromJSON(json, with_);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "read without a problem";
}

const apps = {
  diagram: () => makeDiagramApp().app.model,
  notes  : () => makeNotesApp().app.model,
  touch  : () => makeTouchDiagramApp().app.model,
};

describe("review 7 A: a form whose content the model layer would object to", () => {
  const saveOpen = () => {
    const Save = tool({ id: "r7.save", name: "Save", run: () => {} });
    const Open = tool({ id: "r7.open", name: "Open", run: () => {} });
    return appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(Save).tool(Open);
      })
    ).model;
  };

  it("refuses two nodes of one id", () => {
    const json = formOf(saveOpen());
    const bad = { ...json, nodes: [...json.nodes, { ...json.nodes[0], command: "r7.open" }] };
    expect(refusal(bad)).toContain("declares the node a/cmd:r7.save a second time");
  });

  // review 9: the model layer reports these itself, so the reader derives the same problems
  // rather than refusing the form, and a live model and its read-back agree
  it("derives the problems of a route and nodes in undeclared scopes", () => {
    const json = formOf(saveOpen());
    const bad = {
      ...json,
      routes: [{ command: "r7.save", via: "menu" as const, scope: "ghost" }],
      nodes : json.nodes.map((n) => ({ ...n, id: { ...n.id, scope: "ghost2" } })),
    };
    const read = schemaFromJSON(bad, bare).model;
    const problems = [...read.problems, ...read.routeProblems()];
    expect(problems).toContain("the menu route to r7.save is in the undeclared scope ghost");
    expect(problems.some((p) => p.endsWith("names the undeclared scope ghost2"))).toBe(true);
  });

  it("refuses a second command, keymap or machine of one id", () => {
    const json = formOf(makeDiagramApp().app.model);
    for (const key of ["commands", "keymaps", "machines"] as const) {
      const list = json[key] as readonly unknown[];
      expect(refusal({ ...json, [key]: [...list, list[0]] }, code)).toContain("a second time");
    }
  });

  it("derives the problem of a family listed twice, as the model layer does", () => {
    const Item = kind("R7Item");
    const items = state("r7.items", setOf(ref(Item)));
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(items, () => new Set(["x"]));
        ux.items(Item, items);
      })
    );
    const json = formOf(app.model);
    const bad = { ...json, families: [...json.families, json.families[0]], problems: [] };
    const read = schemaFromJSON(bad, bare).model;
    const rules: Rule[] = [{ kind: "unique-keys", id: "uk", why: "x" }];
    expect(show(check(read, rulesFor(read, "t", rules)), "uk")).toEqual([
      "violated: the key pattern item:R7Item/* appears twice in the scope a",
    ]);
  });

  it("does not take a problem from the form as a finding", () => {
    const json = { ...formOf(saveOpen()), problems: ["an invented fault"] };
    const read = schemaFromJSON(json, bare).model;
    expect(read.problems).toEqual([]);
    expect(read.formProblems).toEqual(["an invented fault"]);
    expect(show(check(read, { name: "t", rules: [] }), "well-formed")).toEqual([]);
  });
});

describe("review 7 A: the reader against the model layer on the mock apps", () => {
  it.each(Object.entries(apps))("derives the live problems of the %s app", (_name, make) => {
    const live = make();
    const read = schemaFromJSON(formOf(live), code).model;
    expect([...read.problems].sort()).toEqual([...live.problems].sort());
    expect(read.formProblems).toEqual([]);
  });

  it("refuses, or agrees with the model layer on, every form one deletion or duplication away", () => {
    const decided = (model: Model) =>
      new Set(
        check(model, rulesFor(model, "desktop", houseRules))
          .filter((f) => f.status === "proved" || f.status === "violated")
          .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`)
      );
    const tally = { forms: 0, refused: 0, agreeing: 0 };
    const extra: string[] = [];
    for (const [name, make] of Object.entries(apps)) {
      const json = formOf(make());
      for (const mutated of mutations(json)) {
        tally.forms++;
        let read: Model;
        try {
          read = schemaFromJSON(mutated.form as SchemaJSON, code).model;
        } catch {
          tally.refused++;
          continue;
        }
        const own = decided(replay(mutated.form as SchemaJSON, code));
        const found = decided(read);
        // review 8: the agreement is checked in both directions
        const more = [...found].filter((f) => !own.has(f));
        const fewer = [...own].filter((f) => !found.has(f));
        if (more.length + fewer.length === 0) {
          tally.agreeing++;
        } else {
          extra.push(`${name} ${mutated.what}: +${more.join("; ")} -${fewer.join("; ")}`);
        }
      }
    }
    expect(extra).toEqual([]);
    expect(tally).toEqual({ forms: 1050, refused: 261, agreeing: 789 });
  }, 600_000);
});

/** Every form made by deleting or duplicating one entry of one array, at any depth. */
function* mutations(json: unknown): Generator<{ form: unknown; what: string }> {
  const arrays: (string | number)[][] = [];
  const walk = (value: unknown, at: (string | number)[]) => {
    if (Array.isArray(value)) {
      arrays.push(at);
      value.forEach((item, i) => walk(item, [...at, i]));
    } else if (typeof value === "object" && value !== null) {
      Object.entries(value).forEach(([key, item]) => walk(item, [...at, key]));
    }
  };
  walk(json, []);
  for (const at of arrays) {
    const length = (dig(json, at) as unknown[]).length;
    for (let i = 0; i < length; i++) {
      for (const op of ["delete", "duplicate"] as const) {
        const form = structuredClone(json);
        const list = dig(form, at) as unknown[];
        if (op === "delete") {
          list.splice(i, 1);
        } else {
          list.splice(i, 0, structuredClone(list[i]));
        }
        yield { form, what: `${op} ${at.join(".")}[${i}]` };
      }
    }
  }
}

function dig(value: unknown, at: readonly (string | number)[]): unknown {
  return at.reduce<unknown>((v, key) => (v as Record<string | number, unknown>)[key], value);
}
