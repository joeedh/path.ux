import { type Model, type NodeDef } from "../uxmodel/model";
import { type Pred, type Term } from "../uxmodel/predicate";
import { type DeclarationCheck } from "./declare";
import { runsCommand, type MergedControl } from "./merge";
import { addRoute, record, type SideTables, type WriteMode } from "./side";
import { writtenPath } from "./terms";
import {
  type CommandFacts,
  type ControlWritesDecl,
  type Declarations,
  type StateRead,
  type TermRead,
} from "./types";

const WIDGET_UNDO =
  "the widget's useDataPathUndo, cleared for a property without undo (scripts/core/utils/container_prop.ts:54), read at scripts/core/base/ui_base_datapath.ts:298";
const LISTBOX_UNDO = "the list box's useActiveUndo (scripts/widgets/ui_listbox.ts:658)";

/** The terms each declared view widens a write of its selecting term to. */
function viewTerms(
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  read: readonly TermRead[],
  check: DeclarationCheck,
  side: SideTables
): Map<string, Term[]> {
  const out = new Map<string, Term[]>();
  for (const view of decl.views ?? []) {
    for (const prefix of view.views) {
      if (!read.some((term) => term.path.startsWith(prefix))) {
        check.fail(`the view ${prefix} names no path of the data API`);
      }
    }
    if (view.through !== undefined && !terms.has(view.through)) {
      check.fail(`a view is read through ${view.through}, which is no term of the model`);
    }
    const viewed = [...terms.values()].filter((term) =>
      view.views.some((prefix) => term.path.startsWith(prefix))
    );
    side.views.push({
      ...(view.through === undefined ? {} : { through: view.through }),
      terms: viewed.map((term) => term.path),
      note : view.note,
    });
    if (view.through !== undefined) {
      out.set(view.through, [...(out.get(view.through) ?? []), ...viewed]);
    }
  }
  return out;
}

/**
 * Adds a node per merged control, with its presence condition when it has one. A tool button gets
 * a route to its command. A bound control writes its own term unless the term is read-only, and a
 * write of a selecting term also writes the terms read through it.
 */
export function addControls(
  controls: readonly MergedControl[],
  presence: ReadonlyMap<string, Pred>,
  terms: ReadonlyMap<string, Term>,
  termReads: readonly TermRead[],
  decl: Declarations,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
) {
  const readOnly = new Set(termReads.filter((t) => t.readOnly).map((t) => t.path));
  side.readOnlyTerms.push(...[...readOnly].sort());
  const views = viewTerms(decl, terms, termReads, check, side);
  const handWrites = new Map((decl.controlWrites ?? []).map((d) => [d.node, d]));
  const opened = new Map(
    (decl.shell?.parts ?? []).flatMap((part) => (part.openedBy ?? []).map((id) => [id, part.scope]))
  );
  const sideWrites: Term[] = [];
  for (const path of decl.controlSideWrites?.terms ?? []) {
    const named = terms.get(path);
    if (named === undefined) {
      check.fail(`every control is declared to write ${path} too, which is no term of the model`);
    } else {
      sideWrites.push(named);
    }
  }
  // the terms a control's declaration names: those it writes, then those its write moves
  const declaredTerms = (id: string, hand: ControlWritesDecl): Term[] => {
    const writes: Term[] = [];
    for (const path of hand.writes) {
      const named = terms.get(path);
      if (named === undefined) {
        check.fail(`the control ${id} is declared to write ${path}, which is no term of the model`);
      } else if (readOnly.has(path)) {
        check.fail(`the control ${id} is declared to write ${path}, which is read-only`);
      } else {
        writes.push(named);
      }
    }
    for (const path of hand.consequences ?? []) {
      const named = terms.get(path);
      if (named === undefined) {
        check.fail(`the control ${id} is declared to move ${path}, which is no term of the model`);
      } else if (!writes.includes(named)) {
        writes.push(named);
      }
    }
    return writes;
  };
  for (const control of controls) {
    const { read } = control;
    const id = `${control.scope}/${control.key}`;
    const datapath = [...control.datapaths][0];
    let node: NodeDef;
    if (runsCommand(read)) {
      node = {
        scope  : control.scope,
        key    : control.key,
        roles  : [read.kind],
        command: read.command,
        ...(read.label === undefined ? {} : { label: read.label }),
      };
      record(side, `node:${id}`, "meta-record", `${read.tag} in ${control.scope}`);
    } else if (read.opener !== undefined) {
      const { does, scope } = read.opener;
      const hand = handWrites.get(id);
      if (!model.scopes.has(scope)) {
        check.fail(`the control ${id} ${does} ${scope}, which is no scope of the model`);
      }
      node = {
        scope: control.scope,
        key  : control.key,
        roles: [does === "opens" ? "menu-opener" : "chrome"],
        ...(does === "opens" && model.scopes.has(scope) ? { opens: scope } : {}),
        ...(read.label === undefined ? {} : { label: read.label }),
        writes: hand === undefined ? [] : declaredTerms(id, hand),
      };
      record(side, `node:${id}`, "meta-record", `${read.tag} in ${control.scope}`);
      if (hand !== undefined) {
        record(side, `writes:${id}`, "declared", hand.note);
      }
    } else {
      const hand = handWrites.get(id);
      const written = writtenPath(datapath ?? "");
      const term = read.kind === "bound" ? terms.get(written.path) : undefined;
      const writes: Term[] = [];
      if (hand !== undefined) {
        writes.push(...declaredTerms(id, hand));
        record(side, `writes:${id}`, "declared", hand.note);
      } else if (term !== undefined && readOnly.has(term.path)) {
        record(
          side,
          `writes:${id}`,
          "data-api",
          `${term.path} is read-only, so the control only shows it`
        );
      } else if (term !== undefined) {
        writes.push(term);
        record(side, `writes:${id}`, "datapath", datapath ?? "");
      } else {
        side.unfit.push({
          fact   : "a bound control's term",
          example: `${id} bound to ${datapath ?? ""}`,
          why: written.keyed
            ? "it writes a field of one list member, and the model has no keyed state"
            : read.kind === "list-box"
              ? "it writes the list's active member through code the adapter cannot read"
              : "no term of the model holds the property it writes",
        });
      }
      for (const selecting of [...writes]) {
        for (const viewed of views.get(selecting.path) ?? []) {
          if (!writes.includes(viewed)) {
            writes.push(viewed);
          }
        }
      }
      if (writes.length > 0) {
        writes.push(...sideWrites.filter((term) => !writes.includes(term)));
      }
      const shows = term !== undefined && readOnly.has(term.path) && hand === undefined;
      if (!shows) {
        const mode: WriteMode =
          read.kind === "list-box"
            ? { undoable: read.undoable === true, decidedBy: LISTBOX_UNDO }
            : { undoable: read.undoable === true, decidedBy: WIDGET_UNDO };
        side.writeMode[id] = mode.undoable
          ? { ...mode, runs: read.kind === "list-box" ? "listbox.set_active" : "app.prop_set" }
          : mode;
      }
      node = {
        scope: control.scope,
        key  : control.key,
        roles: [read.kind === "list-box" ? "list-box" : shows ? "display" : "bound-control"],
        ...(read.label === undefined ? {} : { label: read.label }),
        // an empty list, declared by hand or for a control that only shows a read-only term,
        // means the control writes nothing, unlike no list at all
        ...(writes.length > 0 || hand !== undefined || shows ? { writes } : {}),
      };
      record(side, `node:${id}`, "datapath", datapath ?? "");
      side.boundPaths[id] = [...control.datapaths].sort();
    }
    const present = presence.get(id);
    const opens = opened.get(id);
    model.addNode({
      ...node,
      ...(opens === undefined ? {} : { opens }),
      ...(present === undefined ? {} : { present }),
    });
    if (node.command !== undefined) {
      addRoute(
        model,
        side,
        {
          command: node.command,
          via    : read.kind === "menu-row" ? "menu" : "button",
          scope  : control.scope,
          node   : id,
        },
        { from: "meta-record", where: `${read.tag} in ${control.scope}` }
      );
    }
    side.text[id] = {
      ...(read.label === undefined ? {} : { label: read.label }),
      ...(read.tooltip === undefined ? {} : { tooltip: read.tooltip }),
      ...(read.hotkey === undefined ? {} : { hotkey: read.hotkey }),
    };
    side.tags[id] = read.tag;
    side.presence[id] = {
      builtIn  : [...control.builtIn],
      shownIn  : [...control.shownIn],
      presentIn: [...control.presentIn],
      drawn    : Object.fromEntries(control.drawn),
    };
    side.areaIds[id] = [...control.areaIds].sort((a, b) => a - b);
  }
  for (const [id, scopeId] of opened) {
    if (!model.nodes.has(id)) {
      check.fail(
        `the part ${scopeId} is declared opened by the control ${id}, which the app does not build`
      );
    }
  }
  for (const [id, hand] of handWrites) {
    const node = model.nodes.get(id);
    if (node === undefined) {
      check.fail(`writes are declared for the control ${id}, which the app does not build`);
    } else if (node.command !== undefined || node.writes === undefined) {
      check.fail(
        `writes are declared for the control ${id}, which is neither a bound control nor an opener (${hand.note})`
      );
    }
  }
}

function matchesByState(states: readonly StateRead[], scope: string, name: string) {
  const matches: Record<string, number> = {};
  for (const s of states) {
    matches[s.name] = s.areas
      .filter((area) => area.scope === scope)
      .reduce((sum, area) => sum + (area.familyMatches[name] ?? 0), 0);
  }
  return matches;
}

/** A family has one element per member in each area of its scope, in every state. */
function checkMemberCounts(
  states: readonly StateRead[],
  family: NonNullable<Declarations["families"]>[number],
  name: string,
  matches: Readonly<Record<string, number>>,
  check: DeclarationCheck
) {
  for (const s of states) {
    const members = s.values[family.members];
    if (!Array.isArray(members)) {
      check.fail(
        `the family ${name} has the members ${family.members}, which ${s.name} did not record as a list`
      );
      continue;
    }
    const areas = s.areas.filter((area) => area.scope === family.scope).length;
    const expected = members.length * areas;
    if (matches[s.name] !== expected) {
      check.fail(
        `the family ${name} selects ${family.selector}, which matched ${matches[s.name]} in ${s.name}, where ${family.members} has ${members.length} members in ${areas} areas`
      );
    }
  }
}

/** The kind a family pattern such as `item:Layer/*` names. */
function patternKind(pattern: string): string | undefined {
  return /^[^:/]+:([^/]+)\/\*$/.exec(pattern)?.[1];
}

/**
 * Adds the families the caller declares. Each must sit in a scope the app has, range over a
 * list of the kind its pattern names, select something in some state, and run a registered
 * tool by class path with an input that names the member.
 */
export function addFamilies(
  read: { states: readonly StateRead[]; facts: (id: string) => CommandFacts },
  decl: Declarations,
  check: DeclarationCheck,
  terms: ReadonlyMap<string, Term>,
  model: Model,
  side: SideTables
) {
  for (const family of decl.families ?? []) {
    const name = `${family.scope}/${family.pattern}`;
    const members = terms.get(family.members);
    if (!model.scopes.has(family.scope)) {
      check.fail(`the family ${name} names the scope ${family.scope}, which no editor has`);
    }
    const kindName = patternKind(family.pattern);
    if (members === undefined) {
      check.fail(
        `the family ${name} has the members ${family.members}, which is no term of the model`
      );
    } else {
      const type = members.type;
      const memberKind = type.t === "set" && type.of.t === "ref" ? type.of.kind.name : undefined;
      if (memberKind === undefined || memberKind !== kindName) {
        check.fail(
          `the family ${name} names the kind ${String(kindName)}, and its members ${family.members} are ${memberKind === undefined ? "not a list of references" : `of the kind ${memberKind}`}`
        );
      }
    }
    if (family.command !== undefined) {
      const facts = read.facts(family.command);
      if (family.command.includes("(")) {
        check.fail(
          `the family ${name} runs ${family.command}; a family's command is a tool class path with no arguments`
        );
      } else if (!facts.registered) {
        check.fail(`the family ${name} runs ${family.command}, which no registry holds`);
      } else if (family.memberArg === undefined) {
        check.fail(`the family ${name} runs ${family.command} and names no input for the member`);
      } else if (!(facts.inputs ?? []).includes(family.memberArg)) {
        check.fail(
          `the family ${name} passes the member as ${family.memberArg}, which ${family.command} has no input for`
        );
      } else {
        side.familyCommands[name] = { command: family.command, memberArg: family.memberArg };
      }
    }
    if (family.requiresLater !== undefined) {
      side.requiresLater[name] = family.requiresLater;
    }
    const matches = matchesByState(read.states, family.scope, name);
    side.familyMatches[name] = matches;
    if (Object.values(matches).every((n) => n === 0)) {
      check.fail(
        `the family ${name} selects ${family.selector}, which matched nothing in any state`
      );
    }
    if (members === undefined) {
      continue;
    }
    checkMemberCounts(read.states, family, name, matches, check);
    // a press with a condition the model cannot hold would read as running the command always
    const command = family.requiresLater === undefined ? family.command : undefined;
    model.addFamily({
      scope  : family.scope,
      pattern: family.pattern,
      roles  : family.roles,
      members,
      ...(command === undefined ? {} : { command }),
    });
    record(side, `family:${name}`, "declared", family.note);
    if (command !== undefined) {
      addRoute(
        model,
        side,
        { command, via: "button", scope: family.scope, node: name },
        { from: "declared", where: family.note }
      );
    }
  }

  for (const control of decl.undescribed ?? []) {
    const name = `${control.scope}/${control.name}`;
    if (!model.scopes.has(control.scope)) {
      check.fail(
        `the undescribed control ${name} names the scope ${control.scope}, which no editor has`
      );
    }
    const matches = matchesByState(read.states, control.scope, name);
    side.familyMatches[name] = matches;
    if (Object.values(matches).every((n) => n === 0)) {
      check.fail(
        `the undescribed control ${name} selects ${control.selector}, which matched nothing in any state`
      );
    }
    side.undescribed.push({ control: name, selector: control.selector, why: control.why });
  }
}
