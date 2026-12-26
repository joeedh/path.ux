import { type DataAPI } from "../path-controller/controller/controller";
import { type KeyMap } from "../path-controller/util/simple_events";
import { DropBox } from "../menu/dropbox";
import { MenuBarEditor } from "../simple/menubar";
import { schemaToJSON, type SchemaJSON } from "../uxmodel/json";
import { keepingContext } from "./area_context";
import { buildModel, type SideTables } from "./build";
import { commandFacts, registeredTools } from "./commands";
import {
  borderDrawn,
  countChrome,
  countMatches,
  readControls,
  shown,
  walkElements,
} from "./controls";
import { buildKinds, DeclarationCheck, listKinds } from "./declare";
import { keymapId, readAreaKeymaps, readKeymap } from "./keymaps";
import { LIBRARY_EXCLUDED_TERMS } from "./library_declarations";
import { surfaceMatchKey } from "./build_machines";
import { menuRows } from "./menus";
import { areaRoot, openParts, readByPart } from "./parts";
import { readTerms } from "./terms";
import {
  type AreaRead,
  type CommandFacts,
  type Declarations,
  type KeymapRead,
  type MenuRead,
  type StateRead,
} from "./types";

/** The parts of an area the adapter reads. */
export interface AreaLike extends Element {
  readonly _area_id: number;
  getKeyMaps(): (KeyMap | undefined)[];
  on_keydown?: unknown;
}

/** The parts of an app's context the adapter reads. */
export interface AdapterContext {
  readonly api: DataAPI;
  readonly screen: {
    readonly sareas: Iterable<{ readonly area?: AreaLike | null }>;
    readonly keymap?: KeyMap;
    readonly testAllKeyMaps: boolean;
    completeUpdate?(): void;
  };
}

/** A state of the app the caller puts it in before its controls are read. */
export interface AppStateDef<CTX extends AdapterContext = AdapterContext> {
  readonly name: string;
  readonly enter: (ctx: CTX) => void | Promise<void>;
}

export interface ReadOptions<CTX extends AdapterContext = AdapterContext> {
  /** The states to read controls in, in order. Each `enter` starts from where the last one left. */
  readonly states: readonly AppStateDef<CTX>[];
  readonly declare: Declarations;
  /** Top-level datapaths whose terms are left out, besides the library's own (`LIBRARY_EXCLUDED_TERMS`). */
  readonly excludeTerms?: readonly string[];
  /** Values to keep in the side tables for each state, such as each canvas's own view. */
  readonly stateExtras?: (ctx: CTX) => Record<string, unknown>;
}

/** The adapter's output: the schema in its JSON form, and the facts it has no field for. */
export interface AdapterOutput {
  readonly schema: SchemaJSON;
  readonly side: SideTables;
  /** The model's own problems, which the schema also holds. */
  readonly problems: readonly string[];
}

/** How path.ux dispatches input, with the source each fact was read from. */
export const PATHUX_DISPATCH = [
  "keys: a running modal tool takes every key, and the keymaps see none (scripts/screen/FrameManager.ts:2746, haveModal)",
  "keys: a text box under the pointer takes the key first (scripts/screen/FrameManager.ts:2741, checkForTextBox)",
  "keys: the active area's getKeyMaps() are tried in order, then the screen keymap (scripts/screen/FrameManager.ts:1025-1055, execKeyMap)",
  "keys: a matching hotkey takes the key even when its command refuses, since the tool runs after handle returns (scripts/path-controller/util/simple_events.ts:1029-1036 and 934-948)",
  "keys: a key no keymap took goes to the active area's on_keydown (scripts/screen/FrameManager.ts:2751-2754)",
];

export function areaDef(area: AreaLike): { areaname: string; uiname?: string } {
  return (
    area.constructor as unknown as { define(): { areaname: string; uiname?: string } }
  ).define();
}

/**
 * Lets the screen rebuild what a state change asked for: an update pass, then two frames. Each
 * pass pushes every area's context in turn, so the wrangler is put back after it.
 */
export async function settle(ctx: AdapterContext) {
  keepingContext(() => ctx.screen.completeUpdate?.());
  for (let i = 0; i < 2; i++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  keepingContext(() => ctx.screen.completeUpdate?.());
}

export function editors(ctx: AdapterContext): AreaLike[] {
  const out: AreaLike[] = [];
  for (const sarea of ctx.screen.sareas) {
    if (sarea.area && !(sarea.area instanceof MenuBarEditor)) {
      out.push(sarea.area);
    }
  }
  return out;
}

/** The keys of a list's members, in the order the list gives them. */
export function listKeys(ctx: AdapterContext, path: string): unknown[] {
  const found = ctx.api.resolvePath(ctx as never, path);
  const list = found?.dpath.data as ListDataPath | undefined;
  if (found === undefined || list === undefined) {
    return [];
  }
  return Array.from(list.getIter(ctx.api, found.value), (item) =>
    list.getKey(ctx.api, found.value, item)
  );
}

interface ListDataPath {
  getIter(api: unknown, owner: unknown): Iterable<unknown>;
  getKey(api: unknown, owner: unknown, item: unknown): unknown;
}

/**
 * The value of each term path as the data API holds it now, a list as its members' keys. A path
 * that throws is left out.
 */
function readValues(
  ctx: AdapterContext,
  paths: readonly { path: string; list: boolean }[]
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const { path, list } of paths) {
    try {
      values[path] = list ? listKeys(ctx, path) : ctx.api.getValue(ctx as never, path);
    } catch {
      // a path whose owner does not exist in this state, such as an editor that is not open
    }
  }
  return values;
}

/** What an area or a part holds: its controls, what the declared selectors match, its chrome. */
function readRoot(root: Element, scope: string, decl: Declarations) {
  const familyMatches: Record<string, number> = {};
  for (const family of (decl.families ?? []).filter((each) => each.scope === scope)) {
    familyMatches[`${scope}/${family.pattern}`] = countMatches(root, family.selector);
  }
  for (const control of (decl.undescribed ?? []).filter((each) => each.scope === scope)) {
    familyMatches[`${scope}/${control.name}`] = countMatches(root, control.selector);
  }
  for (const surface of (decl.surfaces ?? []).filter((each) => each.scope === scope)) {
    familyMatches[surfaceMatchKey(surface)] = countMatches(root, surface.selector);
  }
  return {
    controls: readControls(root, readByPart(decl.shell, root)),
    familyMatches,
    chrome: countChrome(root),
  };
}

function readState<CTX extends AdapterContext>(
  ctx: CTX,
  name: string,
  decl: Declarations,
  valuePaths: readonly { path: string; list: boolean }[],
  extras: ((ctx: CTX) => Record<string, unknown>) | undefined
): StateRead {
  const keymaps = new Map<string, KeymapRead>();
  const issues: string[] = [];
  const areas: AreaRead[] = [];
  // an area hidden with its editor, as a closed sheet is, is not open in this state
  for (const area of editors(ctx).filter((each) => shown(each))) {
    const def = areaDef(area);
    const ids = readAreaKeymaps(
      name,
      def.areaname,
      area.getKeyMaps().filter((keymap) => keymap !== undefined),
      keymaps,
      issues
    );
    areas.push({
      scope    : def.areaname,
      title    : def.uiname ?? def.areaname,
      areaId   : area._area_id,
      keymaps  : ids,
      onKeydown: typeof area.on_keydown === "function",
      ...readRoot(areaRoot(ctx, area, def.areaname, decl.shell), def.areaname, decl),
    });
  }
  for (const [part, found] of openParts(decl.shell)) {
    if (found.length > 1) {
      issues.push(`in ${name}, ${found.length} elements match the part ${part.scope}`);
    }
    areas.push({
      scope    : part.scope,
      title    : part.title,
      areaId   : 0,
      keymaps  : [],
      onKeydown: false,
      ...readRoot(found[0], part.scope, decl),
    });
  }
  const screenKeymap = ctx.screen.keymap;
  if (screenKeymap !== undefined) {
    const id = keymapId(screenKeymap, "screen");
    keymaps.set(id, readKeymap(id, screenKeymap));
  }
  // the borders between areas belong to the screen, not to any area
  const borders = [...walkElements(ctx.screen as unknown as Node)].filter(borderDrawn).length;
  return {
    name,
    areas,
    keymaps: [...keymaps.values()],
    values : readValues(ctx, valuePaths),
    issues,
    screenChrome: { dock: 0, dockAdd: 0, page: 0, panel: 0, border: borders },
    ...(extras === undefined ? {} : { extras: extras(ctx) }),
  };
}

function readMenus(ctx: AdapterContext): MenuRead[] {
  const api = ctx.api;
  const name = (command: string) => {
    try {
      return api.getToolDef(command).uiname;
    } catch {
      return undefined;
    }
  };
  const hotkey = (command: string) => {
    try {
      return api.getToolPathHotkey(ctx as never, command);
    } catch {
      return undefined;
    }
  };
  const menus: MenuRead[] = [];
  for (const sarea of ctx.screen.sareas) {
    if (!(sarea.area instanceof MenuBarEditor)) {
      continue;
    }
    for (const el of walkElements(sarea.area)) {
      if (el instanceof DropBox) {
        const title = el.getAttribute("name") ?? el._name ?? "";
        menus.push(menuRows(title, el.template, { name, hotkey }));
      }
    }
  }
  return menus;
}

/**
 * Reads a running app into a model of the UX language. Commands, keymaps and menu rows are read
 * with no input. Controls are read in each of the caller's states and merged. A hand declaration
 * that names something the app does not have fails the read with one error that lists them all.
 */
export async function readApp<CTX extends AdapterContext>(
  ctx: CTX,
  options: ReadOptions<CTX>
): Promise<AdapterOutput> {
  const decl = options.declare;
  const check = new DeclarationCheck();
  const kinds = buildKinds(decl.kinds ?? [], check);

  const menus = readMenus(ctx);
  const terms = readTerms(ctx.api, {
    exclude  : [...LIBRARY_EXCLUDED_TERMS, ...(options.excludeTerms ?? [])],
    listKinds: listKinds(decl.kinds ?? [], kinds),
  });
  // a term under a list member has no one value, so it is not recorded
  const valuePaths = terms
    .filter((t) => !t.keyed)
    .map((t) => ({ path: t.path, list: t.prop === "list" }));
  const states: StateRead[] = [];
  for (const def of options.states) {
    await def.enter(ctx);
    await settle(ctx);
    states.push(readState(ctx, def.name, decl, valuePaths, options.stateExtras));
  }

  const facts = new Map<string, CommandFacts>();
  const { model, side } = buildModel(
    {
      states,
      menus,
      terms,
      kinds,
      facts: (id) => {
        let known = facts.get(id);
        if (known === undefined) {
          known = commandFacts(ctx.api, id);
          facts.set(id, known);
        }
        return known;
      },
      registered  : registeredTools(ctx.api),
      structNames : new Set(ctx.api.structs.map((struct) => struct.name)),
      screenKeymap:
        ctx.screen.keymap === undefined ? undefined : keymapId(ctx.screen.keymap, "screen"),
      otherEditors: ctx.screen.testAllKeyMaps,
      hostNotes   : PATHUX_DISPATCH,
    },
    decl,
    check
  );
  check.throwIfAny();
  return { schema: schemaToJSON(model), side, problems: [...model.problems] };
}
