// Review 9, item 1: a live model and the model read back from its JSON form give the same
// findings, for each mock app as it is and with one fault of every kind the model layer reports
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaCode } from "../../../scripts/uxmodel/json";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { machine, row } from "../../../scripts/uxmodel/machine";
import { makeDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram";
import { makeTouchDiagramApp } from "../../../scripts/uxmodel/mockapps/diagram_touch";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../../scripts/uxmodel/mockapps/notes";
import { Clipboard, Modal, Searchable } from "../../../scripts/uxmodel/mockapps/notes_protocols";
import { keymap, tool, type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Model, type NodeDef } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool, kind, str } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const code: SchemaCode = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};
const apps: Record<string, () => App<unknown>> = {
  diagram: () => makeDiagramApp().app as App<unknown>,
  notes  : () => makeNotesApp().app as App<unknown>,
  touch  : () => makeTouchDiagramApp().app as App<unknown>,
};
const findings = (model: Model) =>
  check(model, rulesFor(model, "desktop", houseRules))
    .map((f) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`)
    .sort();

function readBack(model: Model): Model {
  return schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))), code).model;
}

const flag = state("r9l.flag", bool);
const first = <T>(map: ReadonlyMap<string, T>) => [...map.values()][0]!;
// a fault on a table the app leaves empty is made on a declaration added for it
const someMachine = (m: Model) => {
  if (m.machines.size === 0) {
    m.addMachine(machine("r9l.k", "idle", [row("idle", "press", "idle")]));
  }
  return first(m.machines);
};

/** One fault of each kind the model layer reports, made on a model already built. */
const faults: Record<string, (model: Model) => void> = {
  "command clash"           : (m) => m.addCommand({ ...first(m.commands), name: "Another" }),
  "scope clash"             : (m) => m.addScope({ ...first(m.scopes), title: "Another" }),
  "node clash"              : (m) => m.addNode({ ...first(m.nodes), roles: ["r9l-other"] }),
  "repeated key"            : (m) => m.addNode({ ...first(m.nodes) }),
  "keymap clash"            : (m) => m.addKeymap({ ...first(m.keymaps), bindings: [] }),
  "chain clash"             : (m) => m.setChain({ ...first(m.chains), keymaps: ["r9l.none"] }),
  "machine clash"           : (m) => m.addMachine({ ...someMachine(m), initial: "r9l.elsewhere" }),
  // the notes app has no surface, and the two diagram apps cover this one
  "surface clash": (m) =>
    m.surfaces.size > 0 && m.setSurface({ ...first(m.surfaces), machines: [] }),
  "family clash": (m) => m.families[0] && m.addFamily({ ...m.families[0], roles: ["r9l-other"] }),
  "family repeated"         : (m) => m.families[0] && m.addFamily({ ...m.families[0] }),
  "family pattern": (m) =>
    m.addFamily({ ...first(m.nodes), pattern: "no-wildcard", members: flag }),
  "kind clash"              : (m) => m.addKind(kind(first(m.kinds).name, kind("R9LParent"))),
  "term clash": (m) =>
    m.addTerm(state(first(m.terms).path, first(m.terms).type.t === "string" ? bool : str)),
  "bound twice": (m) => {
    const [term, binding] = [...m.bindings][0]!;
    m.bind(term, binding.read, !binding.watched);
  },
  "undeclared scope": (m) => m.addNode({ scope: "r9l.nowhere", key: "x", roles: ["button"] }),
  "runs and writes": (m) =>
    m.addNode({
      ...first(m.nodes),
      key    : "r9l.both",
      command: first(m.commands).id,
      writes : [flag],
    }),
  "machine row": (m) => m.addMachine(machine("r9l.m", "idle", [row("idle", "key:X", "idle")])),
  "unknown start": (m) =>
    m.addMachine(machine("r9l.s", "idle", [row("idle", "command:r9l.none", "busy")])),
  "route without node": (m) =>
    m.addRoute({ command: first(m.commands).id, via: "button", scope: first(m.scopes).id }),
  "route to undeclared node": (m) =>
    m.addRoute({ command: first(m.commands).id, via: "menu", scope: "s", node: "r9l/none" }),
  "guarantee clash": (m) => {
    m.guarantee({ kind: "invariant", id: "r9l.g", why: "", holds: eq(flag, true) });
    m.guarantee({ kind: "invariant", id: "r9l.g", why: "", holds: eq(flag, false) });
  },
  "waiver clash": (m) => {
    m.waive({ rule: "r9l", subject: "x", why: "a" });
    m.waive({ rule: "r9l", subject: "x", why: "b" });
  },
  "definition clash": (m) => {
    m.define(flag, eq(flag, true));
    m.define(flag, eq(flag, false));
  },
  // review 10: presence conditions and routes through families
  "conditional node": (m) => {
    m.addTerm(flag);
    const [id, node] = [...m.nodes].find(([, n]) => n.command !== undefined)!;
    (m.nodes as Map<string, NodeDef>).set(id, { ...node, present: eq(flag, true) });
  },
  "conditional opener": (m) => {
    m.addTerm(flag);
    const found = [...m.nodes].find(([, n]) => n.opens !== undefined);
    if (found !== undefined) {
      (m.nodes as Map<string, NodeDef>).set(found[0], { ...found[1], present: eq(flag, true) });
    }
  },
  "presence clash": (m) => {
    m.addTerm(flag);
    m.addNode({ ...first(m.nodes), present: eq(flag, false) });
  },
  "requires clash": (m) => {
    m.addTerm(flag);
    const command = [...m.commands.values()].find((c) => c.requires === undefined);
    if (command !== undefined) {
      m.addCommand({ ...command, requires: eq(flag, true) });
    }
  },
  "conditional family": (m) => {
    m.addTerm(flag);
    if (m.families[0] !== undefined) {
      m.families[0] = { ...m.families[0], present: eq(flag, true) };
    }
  },
  "member route": (m) => {
    const family = m.families[0];
    if (family?.command !== undefined) {
      const node = `${family.scope}/${family.pattern.replace("*", "r9l-member")}`;
      m.addRoute({ command: family.command, via: "button", scope: family.scope, node });
    }
  },
  "pattern route": (m) => {
    const family = m.families[0];
    if (family?.command !== undefined) {
      const node = `${family.scope}/${family.pattern}`;
      m.addRoute({ command: family.command, via: "menu", scope: family.scope, node });
    }
  },
};

describe("review 9 item 1: live and read back", () => {
  it.each(Object.keys(apps))("give the same findings for the %s app as it is", (name) => {
    const app = apps[name]!();
    expect(findings(readBack(app.model))).toEqual(findings(app.model));
  });

  const cases = Object.keys(apps).flatMap((name) =>
    Object.keys(faults).map((fault) => [name, fault] as const)
  );
  it.each(cases)("give the same findings for the %s app with a %s", (name, fault) => {
    const app = apps[name]!();
    faults[fault]!(app.model);
    expect(findings(readBack(app.model))).toEqual(findings(app.model));
  });

  it("give the same findings for the faults only a host reports", () => {
    const A = tool({ id: "r9l.x", name: "A", run: () => {} });
    const B = tool({ id: "r9l.x", name: "A", run: () => 1 });
    const app = appOf(
      null,
      new Probe<null>("a", [keymap("a.k", [["X", A]]), keymap("a.k", [["X", B]])], (ux) => {
        ux.toolbar().tool(A).tool(B);
        ux.surface("v", {
          facts   : () => new Map(),
          machines: [
            [machine("r9l.h", "idle", [row("idle", "press", "idle", { does: "gone" })]), {}],
          ],
        });
      })
    );
    expect(app.model.dropped.length).toBeGreaterThanOrEqual(3);
    expect(findings(readBack(app.model))).toEqual(findings(app.model));
  });
});
