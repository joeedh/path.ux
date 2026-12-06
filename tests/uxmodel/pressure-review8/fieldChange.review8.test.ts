// Review 8, item 9: a form one naming field away from a real one is refused, or read to the
// findings an in-memory model built from it gives, in both directions. Where the live mock host
// runs another command than a route of the form names, nothing is proved
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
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
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Model } from "../../../scripts/uxmodel/model";
import { and, memberOf, not, state } from "../../../scripts/uxmodel/predicate";
import { kind, optional, orderedSet, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";
import { replay } from "../pressure-review7/replay";
import { fieldChanges } from "./fieldMutations";

const code: SchemaCode = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};
const apps: Record<string, () => App<unknown>> = {
  diagram: () => makeDiagramApp().app as App<unknown>,
  notes  : () => makeNotesApp().app as App<unknown>,
  touch  : () => makeTouchDiagramApp().app as App<unknown>,
};
const decided = (model: Model) =>
  new Set(
    check(model, rulesFor(model, "desktop", houseRules))
      .filter((f) => f.status === "proved" || f.status === "violated")
      .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`)
  );

/** The command a press on a node runs in the live host, if the host has such a control. */
function liveCommand(app: App<unknown>, node: string): string | undefined {
  return (
    app.controls.get(node)?.tool.id ??
    app.families.find((family) => `${family.prefix}*` === node)?.tool?.id
  );
}

type Tally = Record<string, { forms: number; refused: number; agreeing: number; host: number }>;
/** Per app, the forms read and how many of them keep at least ten decided results. */
type Kept = Record<string, { read: number; decided10: number }>;

/** Reads every field change of an app's form, and lists each form that breaks the agreement. */
function examine(name: string, app: App<unknown>, tally: Tally, faults: string[], kept: Kept = {}) {
  const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
  // review 9: a route problem withdraws only the results that read the route, so a result the
  // host contradicts is one proved here and not on the form the host itself wrote
  const truth = decided(schemaFromJSON(json, code).model);
  for (const mutated of fieldChanges(json)) {
    const count = (tally[mutated.sort] ??= { forms: 0, refused: 0, agreeing: 0, host: 0 });
    count.forms++;
    let read: Model;
    try {
      read = schemaFromJSON(mutated.form, code).model;
    } catch {
      count.refused++;
      continue;
    }
    const found = decided(read);
    const keeps = (kept[name] ??= { read: 0, decided10: 0 });
    keeps.read++;
    keeps.decided10 += found.size >= 10 ? 1 : 0;
    let own: Set<string>;
    try {
      own = decided(replay(mutated.form, code));
    } catch (error) {
      faults.push(`${name} ${mutated.what}: read, and the in-memory build threw ${String(error)}`);
      continue;
    }
    const more = [...found].filter((f) => !own.has(f));
    const fewer = [...own].filter((f) => !found.has(f));
    // a route whose node the live host would answer with another command, or not at all
    const contradicted = read.routes.some(
      (route) =>
        (route.via === "button" || route.via === "menu") &&
        route.node !== undefined &&
        liveCommand(app, route.node) !== route.command
    );
    const proved = [...found].filter((f) => f.includes(" proved ") && !truth.has(f));
    if (more.length + fewer.length > 0) {
      faults.push(`${name} ${mutated.what}: +${more.join("; ")} -${fewer.join("; ")}`);
    } else if (contradicted && proved.length > 0) {
      faults.push(`${name} ${mutated.what}: the live host contradicts ${proved.join("; ")}`);
    } else {
      count.agreeing++;
      count.host += contradicted ? 1 : 0;
    }
  }
}

describe("review 8 item 9: forms one naming field away from a real one", () => {
  it("are refused, or agree with the in-memory model and with the live host", () => {
    const tally: Tally = {};
    const faults: string[] = [];
    const kept: Kept = {};
    for (const [name, make] of Object.entries(apps)) {
      examine(name, make(), tally, faults, kept);
    }
    expect(faults).toEqual([]);
    // review 9: the comparisons are between sets that still hold decided results
    expect(kept).toEqual({
      diagram: { read: 1976, decided10: 1961 },
      notes  : { read: 728, decided10: 726 },
      touch  : { read: 2215, decided10: 2199 },
    });
    expect(tally).toEqual({
      command   : { forms: 1992, refused: 0, agreeing: 1992, host: 480 },
      scope     : { forms: 771, refused: 45, agreeing: 726, host: 0 },
      node      : { forms: 873, refused: 0, agreeing: 873, host: 802 },
      machine   : { forms: 8, refused: 0, agreeing: 8, host: 0 },
      keymap    : { forms: 130, refused: 0, agreeing: 130, host: 0 },
      state     : { forms: 227, refused: 0, agreeing: 227, host: 0 },
      term      : { forms: 284, refused: 0, agreeing: 284, host: 0 },
      // review 9: a route's way, a node key's parts, a parent scope and a family pattern
      via       : { forms: 332, refused: 0, agreeing: 332, host: 8 },
      "node key": { forms: 313, refused: 50, agreeing: 263, host: 0 },
      parent    : { forms: 75, refused: 0, agreeing: 75, host: 0 },
      pattern   : { forms: 9, refused: 0, agreeing: 9, host: 0 },
    });
  }, 600_000);

  it("are refused, or agree, when the field is a kind's parent or a claim's kind", () => {
    const Shape = kind("R8FShape");
    const Rect = kind("R8FRect", Shape);
    const Oval = kind("R8FOval", Shape);
    const Layer = kind("R8FLayer");
    const rects = state("r8f.rects", orderedSet(ref(Rect)));
    const ovals = state("r8f.ovals", setOf(ref(Oval)));
    const picked = state("r8f.picked", optional(ref(Shape)));
    const layers = state("r8f.layers", setOf(ref(Layer)));
    const All = tool({ id: "r8f.all", name: "All", writes: [], run: () => {} });
    const None = tool({ id: "r8f.none", name: "None", writes: [], run: () => {} });
    const Drop = tool({
      id      : "r8f.drop",
      name    : "Drop",
      requires: and(memberOf(picked, rects), not(memberOf(picked, ovals))),
      reads   : [picked, rects, ovals],
      writes  : [],
      run     : () => {},
    });
    const app = appOf(
      null,
      new Probe<null>("a", [keymap("a.keys", [["D", Drop]])], (ux) => {
        ux.state(rects, () => new Set());
        ux.state(ovals, () => new Set());
        ux.state(picked, () => undefined);
        ux.state(layers, () => new Set());
        ux.toolbar().tool(All).tool(None);
        ux.implement(Selection, {
          kind   : Rect,
          state  : { items: rects },
          actions: { selectAll: All, selectNone: None },
        });
      })
    ) as App<unknown>;
    const tally: Tally = {};
    const faults: string[] = [];
    examine("kinds", app, tally, faults);
    expect(faults).toEqual([]);
    expect(tally).toEqual({
      command   : { forms: 16, refused: 0, agreeing: 16, host: 4 },
      kind      : { forms: 9, refused: 5, agreeing: 4, host: 0 },
      node      : { forms: 2, refused: 0, agreeing: 2, host: 2 },
      term      : { forms: 24, refused: 0, agreeing: 24, host: 0 },
      via       : { forms: 12, refused: 0, agreeing: 12, host: 0 },
      "node key": { forms: 4, refused: 4, agreeing: 0, host: 0 },
    });
  });
});
