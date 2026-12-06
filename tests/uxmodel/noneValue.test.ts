import { describe, expect, it } from "vitest";
import { schemaText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON } from "../../scripts/uxmodel/json";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../scripts/uxmodel/model";
import {
  eq,
  evalPred,
  isEmpty,
  memberOf,
  nonEmpty,
  or,
  state,
  type Term,
} from "../../scripts/uxmodel/predicate";
import { implies, satisfiable } from "../../scripts/uxmodel/solve";
import { canonical } from "../../scripts/uxmodel/trace";
import { kind, optional, ref, setOf } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run, statusOf } from "./probe";

const Shape = kind("Shape");
const active = state("doc.activeShape", optional(ref(Shape)), { none: -1 });
const shapes = state("doc.shapes", setOf(ref(Shape)));
// a host may declare such a term without `optional`, and it can still be unset
const layer = state("doc.activeLayer", ref(kind("Layer")), { none: -1 });

const envOf =
  (values: ReadonlyMap<Term, unknown>) =>
  (term: Term): unknown =>
    values.get(term);

describe("a term's value for none", () => {
  it("reads as unset in the predicate evaluator", () => {
    const env = envOf(
      new Map<Term, unknown>([
        [active, -1],
        [shapes, new Set([-1, 3])],
      ])
    );
    expect(evalPred(isEmpty(active), env)).toBe(true);
    expect(evalPred(memberOf(active, shapes), env)).toBe(false);
    expect(evalPred(eq(active, -1), env)).toBe(true);
    expect(evalPred(eq(active, -1), envOf(new Map()))).toBe(true);
    expect(evalPred(isEmpty(active), envOf(new Map([[active, 3]])))).toBe(false);
    expect(canonical(active, -1)).toBe(canonical(active, undefined));
  });

  it("reads as unset in the solver, which agrees with the evaluator", () => {
    expect(implies(isEmpty(active), eq(active, -1)).status).toBe("holds");
    expect(implies(eq(active, -1), isEmpty(active)).status).toBe("holds");
    expect(satisfiable(isEmpty(layer)).status).toBe("yes");
    expect(satisfiable(nonEmpty(layer)).status).toBe("yes");
    // without a value for none, a term of a plain ref type is never unset
    expect(satisfiable(isEmpty(state("doc.layer", ref(kind("Layer"))))).status).toBe("no");
  });

  it("is read alike by a snapshot, a trace and a static proof", () => {
    const doc = { active: -1, shapes: new Set<number>([1, 2]) };
    const Delete = tool({
      id      : "shape.delete",
      name    : "Delete",
      requires: nonEmpty(active),
      writes  : [active, shapes],
      run: (d: typeof doc) => {
        d.shapes.delete(d.active);
        d.active = -1;
      },
    });
    const Pick = tool({
      id    : "shape.pick",
      name  : "Pick",
      writes: [active],
      run: (d: typeof doc) => {
        d.active = 1;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>(
        "canvas",
        [
          keymap("canvas", [
            ["Delete", Delete],
            ["P", Pick],
          ]),
        ],
        (ux) => {
          ux.state(active, () => doc.active).state(shapes, () => new Set(doc.shapes));
          ux.toolbar().tool(Delete).tool(Pick);
        }
      )
    );
    const rules: Rule[] = [
      {
        kind   : "enabled",
        id     : "no-delete-without-a-shape",
        why    : "Delete needs a shape.",
        command: Delete.id,
        when   : isEmpty(active),
        expect : false,
      },
      {
        kind : "invariant",
        id   : "active-is-a-shape",
        why  : "The active shape exists.",
        holds: or(isEmpty(active), memberOf(active, shapes)),
      },
      { kind: "valid-state", id: "valid", why: "Values fit." },
    ];

    expect(statusOf(run(app, rules), "no-delete-without-a-shape")).toEqual(["proved"]);
    const snapshot = run(app, rules, { snapshot: true });
    expect(listed(snapshot, "violated")).toEqual([]);
    expect(statusOf(snapshot, "active-is-a-shape")).toEqual(["observed"]);
    expect(app.snapshot().commands.get(Delete.id)?.enabled).toBe(false);

    app.pressKey("Delete");
    app.pressKey("P");
    app.pressKey("Delete");
    expect(app.trace.map((event) => event.ran)).toEqual([false, true, true]);
    const traced = run(app, rules, { trace: true });
    expect(listed(traced, "violated")).toEqual([]);
    expect(statusOf(traced, "active-is-a-shape")).toEqual(["observed"]);
  });

  it("is printed in the schema and carried by the JSON form", () => {
    const app = appOf(
      null,
      new Probe<null>("canvas", [], (ux) => {
        ux.state(active, () => -1);
      })
    );
    expect(schemaText(app.model)).toContain("state doc.activeShape: ref Shape? none -1 (polled)");
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model)));
    const { terms } = schemaFromJSON(json, { protocols: [], terms: [] });
    expect(terms.get(active.path)?.none).toBe(-1);
  });
});
