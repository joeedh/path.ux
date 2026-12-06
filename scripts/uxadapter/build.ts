import { commandKey, Model, nodeId, scope, type NodeDef } from "../uxmodel/model";
import { state, type Term } from "../uxmodel/predicate";
import { typeText, type Kind } from "../uxmodel/types";
import { addControls, addFamilies } from "./build_controls";
import { addKeys, SCREEN } from "./build_keys";
import { addInvariants, addPresence, checkConditionTerms, checkIdValues } from "./build_state";
import { classPathOf } from "./commands";
import { declaredType, type DeclarationCheck } from "./declare";
import { mergeControls } from "./merge";
import { addRoute, record, type SideTables } from "./side";
import {
  type ChromeCount,
  type CommandFacts,
  type Declarations,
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

const MENU_BAR = "menu";

function popupId(title: string): string {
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
    states            : read.states.map((s) => s.name),
    text              : {},
    tags              : {},
    presence          : {},
    presenceConditions: {},
    chainsByState     : {},
    invariants        : [],
    notModelled       : [],
    untoldTies        : [],
    finishesLater     : {},
    stateExtras       : Object.fromEntries(read.states.map((s) => [s.name, { ...s.extras }])),
    areaIds           : {},
    boundPaths        : {},
    writeMode         : {},
    readOnlyTerms     : [],
    views             : [],
    keymapPresence    : {},
    commandFacts      : {},
    unrouted          : [],
    familyCommands    : {},
    requiresLater     : {},
    undescribed       : [],
    chrome            : {},
    provenance        : {},
    keyedTerms        : [],
    enumValues        : {},
    unfit             : [],
    unreadable        : [],
    issues            : [],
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
      keymapConditions: 0,
    },
    familyMatches     : {},
  };
  for (const k of read.kinds.values()) {
    model.addKind(k);
    record(side, `kind:${k.name}`, "declared", "kinds");
  }
  checkKinds(read, decl, check);

  const terms = readStateTerms(read, decl, check, model, side);
  addScopes(read, model, side);
  const conditions = decl.keymapConditions?.(terms) ?? {};
  side.declared.keymapConditions = Object.keys(conditions).length;
  addKeys(read, decl, check, conditions, model, side);
  addMenus(read, model, side);
  const controls = mergeControls(read.states);
  addControls(controls, terms, read.terms, decl, check, model, side);
  addPresence(controls, read.states, read.terms, decl, terms, model, check, side);
  addFamilies(read, decl, check, terms, model, side);
  addCommands(read, decl, check, model, side);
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
  return terms;
}

function addScopes(read: AppRead, model: Model, side: SideTables) {
  for (const s of read.states) {
    for (const area of s.areas) {
      if (!model.scopes.has(area.scope)) {
        model.addScope(scope(area.scope, area.title, "editor"));
        record(side, `scope:${area.scope}`, "area", `the editor class ${area.title}`);
      }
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

/**
 * Adds a command for every id a route names. A registered tool no route names stays out of the
 * model; the caller sorts each one by why it has no route, and an unsorted one is an issue.
 */
function addCommands(
  read: AppRead,
  decl: Declarations,
  check: DeclarationCheck,
  model: Model,
  side: SideTables
) {
  const later = new Map((decl.finishesLater ?? []).map((d) => [d.tool, d.why]));
  for (const [tool, why] of later) {
    if (!read.registered.includes(tool)) {
      check.fail(`the tool ${tool} is declared to finish later, and no registry holds it`);
    }
    side.finishesLater[tool] = why;
  }
  const ids = [...new Set(model.routes.map((route) => route.command))];
  for (const id of ids) {
    const found = read.facts(id);
    // absent means unknown: only an async exec or the caller's declaration says it finishes later
    const facts = later.has(found.classPath) ? { ...found, asynchronous: true } : found;
    side.commandFacts[id] = facts;
    if (!facts.registered) {
      side.issues.push(`the command ${id} has a route, and no registry holds ${facts.classPath}`);
    }
    model.addCommand({
      id,
      name  : facts.name ?? id,
      opaque: facts.hasCanRun ?? false,
      reads : [],
      ...(facts.undoable === undefined ? {} : { undoable: facts.undoable }),
      ...(facts.asynchronous === undefined ? {} : { asynchronous: facts.asynchronous }),
    });
    record(side, `command:${id}`, "registry", facts.classPath);
  }

  const reached = new Set(ids.map(classPathOf));
  const sorts = new Map((decl.toolSorts ?? []).map((s) => [s.tool, s]));
  for (const sort of sorts.values()) {
    if (!read.registered.includes(sort.tool)) {
      check.fail(`the tool ${sort.tool} is sorted as ${sort.sort}, and no registry holds it`);
    } else if (reached.has(sort.tool)) {
      side.issues.push(`the tool ${sort.tool} is sorted as ${sort.sort}, and a route names it`);
    }
  }
  for (const tool of read.registered.filter((path) => !reached.has(path)).sort()) {
    const sort = sorts.get(tool);
    side.unrouted.push(sort === undefined ? { tool } : { tool, sort: sort.sort, why: sort.why });
    if (sort === undefined) {
      side.issues.push(`the tool ${tool} is registered, no route names it, and no sort says why`);
    }
  }
  const viaWidgets = Object.values(side.writeMode).some((mode) => mode.runs === "app.prop_set");
  if (viaWidgets && sorts.get("app.prop_set")?.sort !== "run by bound widgets") {
    side.issues.push(
      "bound widgets run app.prop_set, and it is not sorted as run by bound widgets"
    );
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
