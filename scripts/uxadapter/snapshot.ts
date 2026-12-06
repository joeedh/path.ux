import { getMeta, StdUXMeta, type MetaOwner } from "../core/base/ui_meta_tags";
import { UIBase } from "../core/ui_base";
import { DropBox } from "../menu/dropbox";
import { type Menu } from "../menu/menu";
import { type MenuItem } from "../menu/menu_types";
import { menuWrangler } from "../menu/wrangler";
import { DataTypes } from "../path-controller/controller/controller_base";
import { MenuBarEditor } from "../simple/menubar";
import { ListBox, ListItem } from "../widgets/ui_listbox";
import { PanelFrame } from "../widgets/ui_panel";
import { snapshotToJSON, type SnapshotJSON } from "../uxmodel/json";
import {
  commandKey,
  nodeId,
  type CommandState,
  type Model,
  type NodeState,
} from "../uxmodel/model";
import { type Term } from "../uxmodel/predicate";
import { type StateType } from "../uxmodel/types";
import { MENU_BAR, popupId } from "./build";
import { commandId } from "./commands";
import { controlElements, shown, walkElements } from "./controls";
import { controlKey } from "./merge";
import { areaDef, editors, listKeys, settle, type AdapterContext, type AreaLike } from "./read_app";
import { type FamilyDecl } from "./types";

/** A snapshot of the running app, and what it measured and left out. */
export interface SnapshotRead {
  readonly snapshot: SnapshotJSON;
  /**
   * The `aria-disabled` of the open menu row of each command whose answer is pending, by
   * command id: what a menu that asked the same question shows while it waits.
   */
  readonly pendingRows: Readonly<Record<string, string>>;
  /**
   * The shorter side of each drawn control in CSS pixels, by node id, members included. A list
   * box is measured by its rows, the targets a press lands on.
   */
  readonly sizes: Readonly<Record<string, number>>;
  /** Facts the reader left out, each with the reason. */
  readonly leftOut: readonly string[];
  /** Drawn controls a press at their centre does not reach, by node id: layout, not judged here. */
  readonly unreached: readonly string[];
  readonly extras?: Record<string, unknown>;
}

export interface SnapshotOptions<CTX extends AdapterContext = AdapterContext> {
  /** The model the snapshot is taken against, as `schemaFromJSON` read it. */
  readonly model: Model;
  /** The families of the declarations, for the selector and the member attribute of each. */
  readonly families?: readonly FamilyDecl[];
  /** Values the app keeps beside the snapshot, read after it. */
  readonly extras?: (ctx: CTX) => Record<string, unknown> | Promise<Record<string, unknown>>;
}

type ToolClass = { canRun(ctx: unknown, toolop?: unknown): unknown };
type ToolApi = {
  parseToolPath(path: string): ToolClass | undefined;
  createTool(ctx: unknown, path: string): unknown;
};

/** The state a `canRun` answer gives: true runs, false refuses, an object refuses with text. */
function stateOf(answer: unknown): CommandState {
  if (answer === true) {
    return { enabled: true };
  }
  const reason = (answer as { reason?: unknown } | undefined)?.reason;
  return typeof reason === "string" && reason !== ""
    ? { enabled: false, refusal: reason }
    : { enabled: false };
}

/** Reads a value as the model's type holds it: an enum by name, a list by its members' keys. */
function typedValue(ctx: AdapterContext, term: Term): { value: unknown } | undefined {
  const found = ctx.api.resolvePath(ctx as never, term.path);
  if (found === undefined) {
    return undefined;
  }
  let type: StateType = term.type;
  if (type.t === "optional") {
    type = type.of;
  }
  if (found.dpath.type === DataTypes.ARRAY) {
    const keys = listKeys(ctx, term.path);
    return { value: type.t === "set" && !type.ordered ? new Set(keys) : keys };
  }
  const raw: unknown = ctx.api.getValue(ctx as never, term.path);
  const names = (found.prop as { values?: Record<string, unknown> } | undefined)?.values ?? {};
  const nameOf = (n: unknown) => Object.keys(names).find((name) => names[name] === n);
  if (type.t === "enum") {
    // a number with no name is outside the type, and is kept for the valid-state rule
    return { value: nameOf(raw) ?? raw };
  }
  if (type.t === "set" && type.of.t === "enum" && typeof raw === "number") {
    return {
      value: new Set(Object.keys(names).filter((name) => (raw & (names[name] as number)) !== 0)),
    };
  }
  return { value: raw };
}

/** How a control is drawn, as its meta record or the widget says, with its refusal. */
function controlState(el: Element): NodeState {
  const tag = getMeta(el as MetaOwner, StdUXMeta);
  const enabled = tag !== undefined ? tag.enabled : !(el instanceof UIBase && el.disabled);
  const refusal = enabled ? undefined : tag?.refusal?.reason;
  return {
    present: true,
    enabled,
    ...(refusal === undefined || refusal === "" ? {} : { refusal }),
  };
}

/**
 * How a control is drawn. A widget made of parts bound to its datapath, such as a slider with a
 * text box, is drawn disabled when every part is; with parts that disagree it has no one answer.
 */
function drawnState(el: Element): NodeState | undefined {
  const parts = [...walkElements(el)].filter(
    (part) => part !== el && part instanceof UIBase && part.hasAttribute("datapath")
  );
  if (parts.length === 0) {
    return controlState(el);
  }
  const states = parts.map(controlState);
  if (states.some((s) => s.enabled !== states[0].enabled)) {
    return undefined;
  }
  return states[0].enabled ? { present: true, enabled: true } : { present: true, enabled: false };
}

/** The panel frame around `el` that is collapsed, if any. */
function collapsedPanel(el: Element): PanelFrame | undefined {
  let node: Node | null = el.parentNode;
  while (node !== null) {
    if (node instanceof PanelFrame && node.closed) {
      return node;
    }
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
  return undefined;
}

function shorterSide(el: Element): number | undefined {
  const rect = el.getBoundingClientRect();
  const side = Math.min(rect.width, rect.height);
  return side > 0 ? Math.round(side * 100) / 100 : undefined;
}

/** The size a press has to hit: a list box's smallest drawn row, else the control itself. */
function targetSide(el: Element): number | undefined {
  if (!(el instanceof ListBox)) {
    return shorterSide(el);
  }
  const rows = [...walkElements(el)].filter((row) => row instanceof ListItem && shown(row));
  const sides = rows.map(shorterSide).filter((side) => side !== undefined);
  return sides.length > 0 ? Math.min(...sides) : undefined;
}

/** Whether a press at the centre of `el` lands on it, seen through every shadow root. */
function reached(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
    return false;
  }
  let hit: Element | null = document.elementFromPoint(x, y);
  for (let depth = 0; hit !== null && depth < 64; depth++) {
    if (hit === el || el.contains(hit)) {
      return true;
    }
    const root = hit instanceof UIBase ? hit.shadow : hit.shadowRoot;
    const inner: Element | null = root?.elementFromPoint(x, y) ?? null;
    if (inner === null || inner === hit) {
      return false;
    }
    hit = inner;
  }
  return false;
}

/** The open menu of each menu-bar dropbox, by the popup scope it stands for. */
function openPopups(ctx: AdapterContext): Map<string, Menu> {
  const out = new Map<string, Menu>();
  for (const sarea of ctx.screen.sareas) {
    if (!(sarea.area instanceof MenuBarEditor)) {
      continue;
    }
    for (const el of walkElements(sarea.area)) {
      const menu = el instanceof DropBox ? el.menu : undefined;
      if (el instanceof DropBox && menu !== undefined && menuWrangler.menustack.includes(menu)) {
        out.set(popupId(el.getAttribute("name") ?? el._name ?? ""), menu as Menu);
      }
    }
  }
  return out;
}

/** The node key of each toolpath row of a menu, numbered as the adapter numbers them. */
function menuRowKeys(menu: Menu): [string, MenuItem][] {
  const counts = new Map<string, number>();
  const out: [string, MenuItem][] = [];
  for (const row of menu.items) {
    const tool = getMeta(row as unknown as MetaOwner, StdUXMeta)?.tools.find(
      (entry) => "fullPath" in entry
    ) as { fullPath?: string; toolPath: string } | undefined;
    if (tool === undefined) {
      continue;
    }
    const command = commandId(tool.fullPath ?? tool.toolPath);
    const n = (counts.get(command) ?? 0) + 1;
    counts.set(command, n);
    out.push([commandKey(command, n === 1 ? undefined : String(n)), row]);
  }
  return out;
}

/**
 * Reads one snapshot of the running app against a model: every term's value, what each
 * command's `canRun` answers at once, and each control of a shown scope as the app draws it. A
 * command whose `canRun` answers with a promise is recorded pending. A fact the app does not show
 * one way, such as a control two editors of one class draw differently, is left out.
 */
export async function readSnapshot<CTX extends AdapterContext>(
  ctx: CTX,
  options: SnapshotOptions<CTX>
): Promise<SnapshotRead> {
  const { model } = options;
  await settle(ctx);
  const leftOut: string[] = [];

  const values = new Map<Term, unknown>();
  for (const term of model.terms.values()) {
    if (term.fact) {
      continue;
    }
    try {
      const read = typedValue(ctx, term);
      if (read === undefined) {
        leftOut.push(`value ${term.path}: the path does not resolve`);
      } else {
        values.set(term, read.value);
      }
    } catch (error) {
      leftOut.push(`value ${term.path}: reading it throws ${String(error)}`);
    }
  }

  const api = ctx.api as unknown as ToolApi;
  const commands = new Map<string, CommandState>();
  for (const id of model.commands.keys()) {
    try {
      const cls = api.parseToolPath(id);
      if (cls === undefined) {
        leftOut.push(`command ${id}: no registry holds it`);
        continue;
      }
      const answer = cls.canRun(ctx, api.createTool(ctx, id));
      if (answer instanceof Promise) {
        // the answer comes after the moment the snapshot records
        answer.catch(() => undefined);
        commands.set(id, { enabled: false, pending: true });
      } else {
        commands.set(id, stateOf(answer));
      }
    } catch (error) {
      leftOut.push(`command ${id}: canRun throws ${String(error)}`);
    }
  }

  const nodes = new Map<string, NodeState>();
  const sizes: Record<string, number> = {};
  const open: string[] = [];
  const seen = new Map<string, NodeState[]>();
  const unreached = new Set<string>();
  // controls the snapshot cannot speak for, which are not recorded absent either
  const unsure = new Map<string, string>();
  const note = (id: string, el: Element, state: NodeState) => {
    seen.set(id, [...(seen.get(id) ?? []), state]);
    const side = state.present && shown(el) ? targetSide(el) : undefined;
    if (side !== undefined) {
      sizes[id] = Math.min(sizes[id] ?? side, side);
      if (!reached(el)) {
        unreached.add(id);
      }
    }
  };

  const areas: AreaLike[] = editors(ctx).filter((area) => shown(area));
  for (const area of areas) {
    const scope = areaDef(area).areaname;
    if (!model.scopes.has(scope)) {
      continue;
    }
    if (!open.includes(scope)) {
      open.push(scope);
    }
    const counts = new Map<string, number>();
    for (const { read, el } of controlElements(area)) {
      const base = controlKey(read);
      const n = (counts.get(base) ?? 0) + 1;
      counts.set(base, n);
      const id = nodeId({ scope, key: n === 1 ? base : `${base}#${n}` });
      // no term holds which page is open or whether a panel is collapsed
      if (read.inClosedPage === true) {
        unsure.set(id, "on a tab page that is not open");
        continue;
      }
      if (collapsedPanel(el) !== undefined) {
        unsure.set(id, "in a collapsed panel");
        continue;
      }
      const state = read.shown ? drawnState(el) : { present: false, enabled: false };
      if (state === undefined) {
        unsure.set(id, "its parts are drawn enabled and disabled at once");
        continue;
      }
      note(id, el, state);
    }
    for (const family of options.families ?? []) {
      if (family.scope !== scope || family.memberAttribute === undefined) {
        continue;
      }
      for (const el of walkElements(area)) {
        const holder: Element | null = el.matches(family.selector)
          ? el.closest(`[${family.memberAttribute}]`)
          : null;
        const member = holder?.getAttribute(family.memberAttribute);
        if (member !== null && member !== undefined && shown(el)) {
          note(nodeId({ scope, key: family.pattern.replace("*", member) }), el, {
            present: true,
            enabled: true,
          });
        }
      }
    }
  }

  const menuBar = [...ctx.screen.sareas].find((sarea) => sarea.area instanceof MenuBarEditor);
  const popups = openPopups(ctx);
  if (menuBar?.area && shown(menuBar.area) && model.scopes.has(MENU_BAR)) {
    open.push(MENU_BAR);
    for (const el of walkElements(menuBar.area)) {
      if (el instanceof DropBox) {
        const popup = popupId(el.getAttribute("name") ?? el._name ?? "");
        const state = shown(el) ? controlState(el) : { present: false, enabled: false };
        note(nodeId({ scope: MENU_BAR, key: `open:${popup}` }), el, state);
      }
    }
    for (const [popup, menu] of popups) {
      if (!model.scopes.has(popup)) {
        leftOut.push(`scope ${popup}: open, and not in the model`);
        continue;
      }
      open.push(popup);
      for (const [key, row] of menuRowKeys(menu)) {
        note(nodeId({ scope: popup, key }), row, controlState(row));
      }
    }
  }
  for (const scope of model.scopes.values()) {
    if (scope.kind === "header" && scope.id !== MENU_BAR && !open.includes(scope.id)) {
      // the screen keymap's scope is the screen itself, shown while the app runs
      open.push(scope.id);
    }
  }

  for (const [id, states] of seen) {
    const first = states[0];
    const agree = states.every(
      (s) =>
        s.present === first.present && s.enabled === first.enabled && s.refusal === first.refusal
    );
    if (agree) {
      nodes.set(id, first);
    } else {
      leftOut.push(`node ${id}: ${states.length} editors draw it, and not alike`);
    }
  }
  for (const [id, why] of unsure) {
    if (!seen.has(id)) {
      leftOut.push(`node ${id}: ${why}`);
    }
  }
  // a control of a shown scope that no editor drew is absent
  for (const node of model.nodes.values()) {
    const id = nodeId(node);
    if (open.includes(node.scope) && !seen.has(id) && !unsure.has(id)) {
      nodes.set(id, { present: false, enabled: false });
    }
  }

  const pendingRows: Record<string, string> = {};
  for (const [command, state] of commands) {
    for (const [popup, menu] of popups) {
      const row = menuRowKeys(menu).find(([key]) => key === commandKey(command))?.[1];
      const flag = row?.getAttribute("aria-disabled");
      if (state.pending === true && flag !== null && flag !== undefined && open.includes(popup)) {
        pendingRows[command] = flag;
      }
    }
  }

  const active = (ctx.screen as { sareas: { active?: { area?: AreaLike | null } } }).sareas.active
    ?.area;
  const openPopup = [...popups.keys()].filter((popup) => open.includes(popup)).at(-1);
  const activeScope = openPopup ?? (active ? areaDef(active).areaname : undefined);
  const snapshot = snapshotToJSON({
    values,
    commands,
    nodes,
    openScopes: open,
    ...(activeScope !== undefined && model.scopes.has(activeScope) ? { activeScope } : {}),
  });
  const extras = options.extras === undefined ? undefined : await options.extras(ctx);
  return {
    snapshot,
    pendingRows,
    sizes,
    leftOut,
    unreached: [...unreached].sort(),
    ...(extras === undefined ? {} : { extras }),
  };
}
