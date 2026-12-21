import { commandKey, Model, nodeId, scope, type NodeDef } from "../uxmodel/model";
import { state, type Term } from "../uxmodel/predicate";
import { typeText, type Kind } from "../uxmodel/types";
import { addClaims, addCommands } from "./build_commands";
import { addControls, addFamilies } from "./build_controls";
import { addKeys, SCREEN } from "./build_keys";
import { addMachines } from "./build_machines";
import {
  addInvariants,
  checkConditionTerms,
  checkIdValues,
  presenceConditions,
} from "./build_state";
import { declaredType, type DeclarationCheck } from "./declare";
import { mergeControls } from "./merge";
import { pathPreds } from "./path_preds";
import { addRoute, record, type SideTables } from "./side";
import {
  type ChromeCount,
  type CommandFacts,
  type Declarations,
  type InstanceDecl,
  type KindDecl,
  type MenuRead,
  type StateRead,
  type TermRead,
} from "./types";

export type { ControlText, SideTables, WriteMode } from "./side";

/** Everything the in-page readers took from the app, as plain data. */
export interface AppRead {
  readonly states: readonly StateRead[];
  readonly menus: readonly MenuRead[];
  readonly terms: readonly TermRead[];
  readonly kinds: ReadonlyMap<string, Kind>;
  /** What the registry holds about a command. */
  readonly facts: (id: string) => CommandFacts;
  /** The class path of every tool the api's registries hold. */
  readonly registered: readonly string[];
  /** The name of every struct the data API maps. */
  readonly structNames: ReadonlySet<string>;
  /** The screen keymap's id, when the screen has one. */
  readonly screenKeymap?: string;
  /** True when the screen offers a key no editor took to every other editor's keymaps. */
  readonly otherEditors: boolean;
  readonly hostNotes: readonly string[];
}

export const MENU_BAR = "menu";

export function popupId(title: string): string {
  return `${MENU_BAR}.${title}`;
}

/** The structs a kind and every kind declared under it stand for. */
function subtreeStructs(name: string, decls: readonly KindDecl[]): Set<string> {
  const out = new Set<string>();
  const visit = (kind: string) => {
    for (const decl of decls) {
      if (decl.name === kind && decl.struct !== undefined) {
        out.add(decl.struct);
      }
      if (decl.parent === kind) {
        visit(decl.name);
      }
    }
  };
  visit(name);
  return out;
}

function checkKinds(read: AppRead, decl: Declarations, check: DeclarationCheck) {
  const decls = decl.kinds ?? [];
  for (const k of decls) {
    if (k.struct !== undefined && !read.structNames.has(k.struct)) {
      check.fail(
        `the kind ${k.name} names the struct ${k.struct}, which the data API does not map`
      );
    }
    const structs = subtreeStructs(k.name, decls);
    for (const list of k.lists ?? []) {
      const term = read.terms.find((t) => t.path === list && t.prop === "list");
      if (term === undefined) {
        check.fail(`the kind ${k.name} names the list ${list}, which the data API does not have`);
        continue;
      }
      const stray = (term.memberStructs ?? []).filter((name) => !structs.has(name));
      if (structs.size > 0 && stray.length > 0) {
        check.fail(
          `the kind ${k.name} names the list ${list}, whose members can be ${stray.join(", ")}, which no kind under ${k.name} stands for`
        );
      }
    }
  }
}

/** Builds the model of the app from what the readers took from it, with the side tables. */
export function buildModel(
  read: AppRead,
  decl: Declarations,
  check: DeclarationCheck
): { model: Model; side: SideTables; terms: ReadonlyMap<string, Term> } {
  const model = new Model();
  const side: SideTables = {
    states         : read.states.map((s) => s.name),
    text           : {},
    tags           : {},
    presence       : {},
    chainsByState  : {},
    invariants     : [],
    notModelled    : [],
    untoldTies     : [],
    finishesLater  : {},
    stateExtras    : Object.fromEntries(read.states.map((s) => [s.name, { ...s.extras }])),
    areaIds        : {},
    boundPaths     : {},
    writeMode      : {},
    readOnlyTerms  : [],
    views          : [],
    keymapPresence : {},
    commandFacts   : {},
    opaque         : {},
    claims         : [],
    notClaimed     : (decl.notClaimed ?? []).map((n) => ({ protocol: n.protocol, why: n.why })),
    brokenByLoading: {},
    unrouted       : [],
    familyCommands : {},
    requiresLater  : {},
    undescribed    : [],
    chrome         : {},
    provenance     : {},
    keyedTerms     : [],
    enumValues     : {},
    unfit          : [],
    unreadable     : [],
    issues         : [],
    declared: {
      kinds           : decl.kinds?.length ?? 0,
      terms           : decl.terms?.length ?? 0,
      families        : decl.families?.length ?? 0,
      undescribed     : decl.undescribed?.length ?? 0,
      handlers        : decl.handlers?.length ?? 0,
      controlWrites   : decl.controlWrites?.length ?? 0,
      views           : decl.views?.length ?? 0,
      toolSorts       : decl.toolSorts?.length ?? 0,
      notModelled     : decl.notModelled?.length ?? 0,
      untoldTies      : decl.untoldTies?.length ?? 0,
      finishesLater   : decl.finishesLater?.length ?? 0,
      availability    : Object.keys(decl.availability ?? {}).length,
      claims          : decl.claims?.length ?? 0,
      keymapConditions: 0,
    },
    familyMatches  : {},
  };
  for (const k of read.kinds.values()) {
    model.addKind(k);
    record(side, `kind:${k.name}`, "declared", "kinds");
  }
  checkKinds(read, decl, check);

  const terms = readStateTerms(read, decl, check, model, side);
  addScopes(read, decl, check, model, side);
  const conditions = decl.keymapConditions?.(pathPreds(terms, check, "a keymap condition")) ?? {};
  side.declared.keymapConditions = Object.keys(conditions).length;
  addKeys(read, decl, check, conditions, model, side);
  addMenus(read, model, side);
  const controls = mergeControls(read.states);
  const presence = presenceConditions(controls, read.states, read.terms, decl, terms, model, check);
  addControls(controls, presence, terms, read.terms, decl, check, model, side);
  addFamilies(read, decl, check, terms, model, side);
  addMachines(read, decl, terms, check, model, side);
  addCommands(read, decl, terms, check, model, side);
  addClaims(decl, terms, check, model, side);
  addInvariants(read.states, read.terms, decl, terms, model, check, side);
  checkIdValues(read.states, read.terms, decl, check);
  addChrome(read, side);

  for (const tie of decl.untoldTies ?? []) {
    for (const path of tie.terms) {
      if (!read.terms.some((term) => term.path === path)) {
        check.fail(`an untold tie names ${path}, which the data API does not have`);
      }
    }
    side.untoldTies.push({ terms: [...tie.terms], why: tie.why });
  }
  for (const path of decl.refusalWrites ?? []) {
    const term = terms.get(path);
    if (term === undefined) {
      check.fail(`the refusal writes name ${path}, which the model does not have`);
    } else {
      model.refusalWrites.push(term);
    }
  }

  for (const [id, pred] of Object.entries(conditions)) {
    if (!model.keymaps.has(id)) {
      check.fail(`a keymap condition names the keymap ${id}, which the app does not have`);
    }
    checkConditionTerms("keymap", id, pred, decl, model, check);
  }

  model.keyFallbacks = {
    otherEditors: read.otherEditors,
    ...(read.screenKeymap === undefined ? {} : { screenKeymap: read.screenKeymap }),
  };
  model.hostNotes.push(...read.hostNotes);
  return { model, side, terms };
}

/** Checks a hand declaration against the property it types, and gives the type it declares. */
function handType(
  hand: NonNullable<Declarations["terms"]>[number],
  term: TermRead,
  read: AppRead,
  check: DeclarationCheck
) {
  if ((hand.kind === undefined) !== (hand.shape === undefined)) {
    check.fail(
      `the term ${hand.path} names ${hand.kind === undefined ? "a shape and no kind" : "a kind and no shape"}`
    );
    return term.type;
  }
  const scalar = hand.shape === "ref" || hand.shape === "optional" || hand.none !== undefined;
  if (
    scalar &&
    hand.shape !== "set" &&
    hand.shape !== "ordered-set" &&
    term.prop !== "IntProperty"
  ) {
    check.fail(
      `the term ${hand.path} is declared as an id, and its property is a ${term.prop}, not an int`
    );
  }
  if ((hand.shape === "set" || hand.shape === "ordered-set") && term.prop !== "list") {
    check.fail(
      `the term ${hand.path} is declared as a set, and its property is a ${term.prop}, not a list`
    );
  }
  if (hand.kind === undefined) {
    return term.type;
  }
  const type = declaredType(hand, read.kinds);
  if (type === undefined) {
    check.fail(`the term ${hand.path} names the kind ${hand.kind}, which no kind declares`);
  }
  return type;
}

function readStateTerms(
  read: AppRead,
  decl: Declarations,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
): Map<string, Term> {
  const declared = new Map((decl.terms ?? []).map((d) => [d.path, d]));
  const terms = new Map<string, Term>();
  const left = decl.notModelled ?? [];
  const leftOut = (path: string) =>
    left.find((d) => (d.path.endsWith(".") ? path.startsWith(d.path) : path === d.path));
  for (const d of left) {
    if (!read.terms.some((term) => leftOut(term.path) === d)) {
      check.fail(`${d.path} is declared not modelled, and the data API has no such path`);
    }
  }
  for (const term of read.terms) {
    const out = leftOut(term.path);
    if (out !== undefined) {
      if (declared.has(term.path)) {
        check.fail(`the term ${term.path} is declared by hand and declared not modelled`);
      }
      const values = Object.fromEntries(
        read.states.flatMap((s) => (term.path in s.values ? [[s.name, s.values[term.path]]] : []))
      );
      side.notModelled.push({ path: term.path, why: out.why, values });
      continue;
    }
    const hand = declared.get(term.path);
    const type = hand === undefined ? term.type : handType(hand, term, read, check);
    if (type === undefined) {
      side.unfit.push({
        fact   : "state",
        example: term.path,
        why    : term.why ?? "no state type holds it",
      });
      continue;
    }
    const none = hand?.none === undefined ? {} : { none: hand.none };
    const instance = instanceOfPath(decl, term.path);
    if (instance !== undefined) {
      // one value for each open editor of the scope, read through its member of the list
      const made = state(term.path, type, { ...none, instanceOf: instance.scope });
      terms.set(term.path, made);
      model.addTerm(made);
      record(side, `term:${term.path}`, "declared", `an instance of ${instance.scope}`);
      continue;
    }
    if (term.keyed) {
      side.keyedTerms.push({ path: term.path, type: typeText(type), ...none });
      continue;
    }
    const made = state(term.path, type, none);
    terms.set(term.path, made);
    model.addTerm(made);
    record(side, `term:${term.path}`, hand === undefined ? "data-api" : "declared", term.prop);
    if (term.enumValues !== undefined && hand?.kind === undefined) {
      side.enumValues[term.path] = { ...term.enumValues };
    }
  }
  for (const path of declared.keys()) {
    if (!read.terms.some((term) => term.path === path)) {
      check.fail(`the term ${path} is declared by hand, and the data API has no such path`);
    }
  }
  for (const instance of decl.instances ?? []) {
    for (const field of instance.fields) {
      const path = instancePath(instance, field);
      if (!read.terms.some((term) => term.path === path)) {
        check.fail(
          `the instance state ${path} of ${instance.scope} is declared, and the data API has no such path`
        );
      }
    }
  }
  return terms;
}

/** The term path of a field each instance of a declared editor holds. */
export function instancePath(instance: InstanceDecl, field: string): string {
  return `${instance.list}[n].${field}`;
}

/** The declared instanced editor whose state a term path is, if any. */
function instanceOfPath(decl: Declarations, path: string): InstanceDecl | undefined {
  return (decl.instances ?? []).find((instance) =>
    instance.fields.some((field) => instancePath(instance, field) === path)
  );
}

function addScopes(
  read: AppRead,
  decl: Declarations,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
) {
  const instanced = new Set((decl.instances ?? []).map((instance) => instance.scope));
  const parts = new Map((decl.shell?.parts ?? []).map((part) => [part.scope, part]));
  const kinds = new Map((decl.shell?.areas ?? []).map((area) => [area.scope, area]));
  for (const s of read.states) {
    for (const area of s.areas) {
      if (!model.scopes.has(area.scope)) {
        const part = parts.get(area.scope);
        const of = part ?? kinds.get(area.scope);
        const made = scope(area.scope, area.title, of?.kind ?? "editor", of?.parent);
        model.addScope(instanced.has(area.scope) ? { ...made, instanced: true } : made);
        if (part === undefined) {
          record(side, `scope:${area.scope}`, "area", `the editor class ${area.title}`);
        } else {
          record(side, `scope:${area.scope}`, "declared", part.why);
        }
      }
    }
  }
  for (const { scope: id, kind, parent } of [...parts.values(), ...kinds.values()]) {
    if (!model.scopes.has(id)) {
      check.fail(`the scope ${id} is declared a ${kind}, and no state shows it`);
    } else if ((kind === "popup") !== (parent !== undefined)) {
      check.fail(`the scope ${id} is a ${kind}, and only a popup names the scope that opens it`);
    } else if (parent !== undefined && !model.scopes.has(parent)) {
      check.fail(`the popup ${id} is opened from ${parent}, which no state shows`);
    }
  }
  for (const id of instanced) {
    if (!model.scopes.has(id)) {
      check.fail(`the scope ${id} is declared instanced, and no editor of that name was read`);
    }
  }
  if (read.screenKeymap !== undefined) {
    model.addScope(scope(SCREEN, "Screen", "header"));
    record(side, `scope:${SCREEN}`, "dispatch", "the screen keymap");
  }
  if (read.menus.length > 0) {
    model.addScope(scope(MENU_BAR, "Menu Bar", "header"));
    record(side, `scope:${MENU_BAR}`, "area", "the menu bar editor");
    for (const menu of read.menus) {
      model.addScope(scope(popupId(menu.title), menu.title, "popup", MENU_BAR));
      record(side, `scope:${popupId(menu.title)}`, "menu-template", `the ${menu.title} menu`);
    }
  }
}

function addMenus(read: AppRead, model: Model, side: SideTables) {
  for (const menu of read.menus) {
    const popup = popupId(menu.title);
    const opener: NodeDef = {
      scope: MENU_BAR,
      key  : `open:${popup}`,
      roles: ["menu-opener"],
      label: menu.title,
      opens: popup,
    };
    model.addNode(opener);
    record(side, `node:${nodeId(opener)}`, "menu-template", `the ${menu.title} menu`);
    side.text[nodeId(opener)] = { label: menu.title };

    const counts = new Map<string, number>();
    for (const row of menu.rows) {
      const n = (counts.get(row.command) ?? 0) + 1;
      counts.set(row.command, n);
      const node: NodeDef = {
        scope  : popup,
        key    : commandKey(row.command, n === 1 ? undefined : String(n)),
        roles  : ["menu-row"],
        command: row.command,
        ...(row.label === undefined ? {} : { label: row.label }),
      };
      model.addNode(node);
      const id = nodeId(node);
      record(side, `node:${id}`, "menu-template", `${menu.title}: ${row.written}`);
      side.text[id] = {
        ...(row.label === undefined ? {} : { label: row.label }),
        ...(row.hotkey === undefined ? {} : { hotkey: row.hotkey }),
      };
      addRoute(
        model,
        side,
        { command: row.command, via: "menu", scope: popup, node: id },
        { from: "menu-template", where: `${menu.title}: ${row.written}` }
      );
    }
    for (const why of menu.unreadable) {
      side.unreadable.push({ where: `the ${menu.title} menu`, why });
    }
  }
}

/** Each sort of chrome the adapter counts, what it lets a person do, and why it is not described. */
const CHROME: Record<keyof ChromeCount, { selector: string; why: string }> = {
  dock: {
    selector: "tab-item-x in area-docker-x",
    why: "picks the editor an area shows (AreaDocker.ts); which editor an area shows is not a term, and areas have no instances in the model yet",
  },
  dockAdd: {
    selector: "tab-item-x#add in area-docker-x",
    why: "opens a menu that adds another editor to the area (AreaDocker.ts:167-168, addTabMenu); an area's editors are not terms",
  },
  page: {
    selector: "tab-item-x in tabcontainer-x",
    why     : "picks the page a tab container shows; the open page is not a term",
  },
  panel: {
    selector: "iconcheck-x in a panelframe-x header",
    why: "opens or closes a panel (ui_panel.ts:120, 324); whether a panel is open is not a term",
  },
  border: {
    selector: "screenborder-x",
    why: "a drag resizes the areas on either side, and a double-click opens a menu that splits or collapses an area (FrameManager_mesh.ts:186, 197-233); the layout is not a term",
  },
};

/** Sums the chrome each scope drew in each state, and lists each sort drawn as undescribed. */
function addChrome(read: AppRead, side: SideTables) {
  const add = (scopeId: string, stateName: string, count: ChromeCount) => {
    const byState = (side.chrome[scopeId] ??= {});
    const sum = byState[stateName];
    byState[stateName] =
      sum === undefined
        ? { ...count }
        : {
            dock   : sum.dock + count.dock,
            dockAdd: sum.dockAdd + count.dockAdd,
            page   : sum.page + count.page,
            panel  : sum.panel + count.panel,
            border : sum.border + count.border,
          };
  };
  for (const s of read.states) {
    for (const area of s.areas) {
      add(area.scope, s.name, area.chrome);
    }
    if (s.screenChrome !== undefined) {
      add(SCREEN, s.name, s.screenChrome);
    }
  }
  for (const [scopeId, byState] of Object.entries(side.chrome)) {
    for (const sort of Object.keys(CHROME) as (keyof ChromeCount)[]) {
      if (Object.values(byState).some((count) => count[sort] > 0)) {
        side.undescribed.push({
          control : `${scopeId}/${sort}:*`,
          selector: CHROME[sort].selector,
          why     : CHROME[sort].why,
        });
      }
    }
  }
}
