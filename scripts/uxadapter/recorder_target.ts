import { DropBox } from "../menu/dropbox";
import { menuWrangler } from "../menu/wrangler";
import { MenuBarEditor } from "../simple/menubar";
import { nodeId, type Model } from "../uxmodel/model";
import { normalizeChord } from "../uxmodel/keys";
import { type KeyDispatch } from "../screen/key_probe";
import { type SettleState } from "../path-controller/toolsys/activity";
import { haveModal, reverse_keymap, type KeyMap } from "../path-controller/util/simple_events";
import { MENU_BAR, popupId } from "./build";
import { controlElements, walkElements } from "./controls";
import { hotkeyChord, keymapId } from "./keymaps";
import { areaOf } from "./in_use";
import { controlKey, writesValue } from "./merge";
import { areaRoot, framedArea, openParts, pressedThrough, readByPart } from "./parts";
import { areaDef, type AdapterContext, type AreaLike } from "./read_app";
import { deepContains, menuRowKeys, openPopups } from "./snapshot";
import { type FamilyDecl, type ShellDecl, type SurfaceDecl } from "./types";

/** What a press landed on, as the model names it. */
export interface PressTarget {
  /** `click` for a control or a menu row, `edit` for a bound widget, `pointer` for a surface. */
  readonly kind: "click" | "edit" | "pointer";
  /** The node id, or the surface's name for a pointer. */
  readonly node: string;
  readonly scope?: string;
  readonly area?: AreaLike;
  /** What took the press, where the library says. */
  readonly takenBy: string;
}

/**
 * The key chord of a key press, as `normalizeChord` spells it. A key the library's key table has
 * no name for is spelled as the browser names it (`F7`, `Meta`).
 */
export function eventChord(e: KeyboardEvent): string {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("ctrl");
  if (e.shiftKey) mods.push("shift");
  if (e.altKey) mods.push("alt");
  if (e.metaKey) mods.push("meta");
  if (reverse_keymap[e.keyCode] === undefined && e.key !== "" && e.key !== "Unidentified") {
    return normalizeChord([...mods, e.key === " " ? "Space" : e.key].join("+"));
  }
  return hotkeyChord({ mods, key: e.keyCode } as never);
}

/** The control of an area a press lands on, with its node id as a snapshot names it. */
function controlUnder(area: Element, scope: string, target: Element, shell: ShellDecl | undefined) {
  const counts = new Map<string, number>();
  let found: { id: string; bound: boolean } | undefined;
  for (const { read, el } of controlElements(area, readByPart(shell, area))) {
    const base = controlKey(read);
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    // the last control holding the target is the innermost (a button in a panel's header)
    if (deepContains(pressedThrough(el, shell), target)) {
      const id = nodeId({ scope, key: n === 1 ? base : `${base}#${n}` });
      found = { id, bound: writesValue(read) };
    }
  }
  return found;
}

/** The family member a press lands on, if the press is on one. */
function memberUnder(
  area: AreaLike,
  scope: string,
  target: Element,
  families: readonly FamilyDecl[]
): string | undefined {
  for (const family of families) {
    if (family.scope !== scope || family.memberAttribute === undefined) {
      continue;
    }
    for (const el of walkElements(area)) {
      if (el.matches(family.selector) && deepContains(el, target)) {
        const member = el
          .closest(`[${family.memberAttribute}]`)
          ?.getAttribute(family.memberAttribute);
        if (member !== null && member !== undefined) {
          return nodeId({ scope, key: family.pattern.replace("*", member) });
        }
      }
    }
  }
  return undefined;
}

/**
 * The declared surface of `scope` that `target` is, or is inside of, crossing shadow roots, as a
 * node id; undefined where it is in none.
 */
export function declaredSurface(
  surfaces: readonly SurfaceDecl[],
  target: Element,
  scope: string
): string | undefined {
  for (const surface of surfaces.filter((each) => each.scope === scope)) {
    for (let at: Element | null = target; at !== null;) {
      if (at.matches(surface.selector)) {
        return nodeId(surface);
      }
      const root: Node | null = at.parentNode;
      at = root instanceof ShadowRoot ? (root.host as Element) : at.parentElement;
    }
  }
  return undefined;
}

/** The model's one surface of a scope, if it declares exactly one. */
export function modelSurface(model: Model, scope: string): string | undefined {
  const found = [...model.surfaces.values()].filter((surface) => surface.scope === scope);
  return found.length === 1 ? found[0].node : undefined;
}

/**
 * Names what a press lands on: a menu row, the menu bar, a control or a family member, or a
 * surface. Undefined for a press on none of them, such as an area's empty chrome.
 */
export function pressTarget(
  ctx: AdapterContext,
  model: Model,
  target: Element,
  families: readonly FamilyDecl[],
  surfaceOf: (target: Element, area: AreaLike, scope: string) => string | undefined,
  shell?: ShellDecl
): PressTarget | undefined {
  for (const [popup, menu] of openPopups(ctx)) {
    for (const [key, row] of menuRowKeys(menu)) {
      if (deepContains(row as unknown as Element, target)) {
        const node = nodeId({ scope: popup, key });
        return { kind: "click", node, scope: popup, takenBy: `control ${node}` };
      }
    }
  }
  for (const sarea of ctx.screen.sareas) {
    if (!(sarea.area instanceof MenuBarEditor) || !deepContains(sarea.area, target)) {
      continue;
    }
    for (const el of walkElements(sarea.area)) {
      if (el instanceof DropBox && deepContains(el, target)) {
        const popup = popupId(el.getAttribute("name") ?? el._name ?? "");
        const node = nodeId({ scope: MENU_BAR, key: `open:${popup}` });
        return { kind: "click", node, scope: MENU_BAR, takenBy: `control ${node}` };
      }
    }
  }
  const area = areaOf(ctx, target) ?? framedArea(ctx, target, shell);
  for (const [part, [root]] of openParts(shell)) {
    if (model.scopes.has(part.scope) && deepContains(root, target)) {
      const control = controlUnder(root, part.scope, target, shell);
      return control === undefined
        ? undefined
        : {
            kind : control.bound ? "edit" : "click",
            node : control.id,
            scope: part.scope,
            area,
            takenBy: `control ${control.id}`,
          };
    }
  }
  if (area === undefined) {
    return undefined;
  }
  const scope = areaDef(area).areaname;
  if (!model.scopes.has(scope)) {
    return undefined;
  }
  const control = controlUnder(areaRoot(ctx, area, scope, shell), scope, target, shell);
  if (control !== undefined) {
    const kind = control.bound ? "edit" : "click";
    return { kind, node: control.id, scope, area, takenBy: `control ${control.id}` };
  }
  const member = memberUnder(area, scope, target, families);
  if (member !== undefined) {
    // a family member is plain DOM that the app's own listeners serve
    return {
      kind: "click",
      node: member,
      scope,
      area,
      takenBy: `unknown the app's listeners on ${member} serve it, and do not say whether they took the press`,
    };
  }
  const surface = surfaceOf(target, area, scope) ?? modelSurface(model, scope);
  return surface === undefined
    ? undefined
    : { kind: "pointer", node: surface, scope, area, takenBy: "" };
}

/** The scope a key goes to: the open menu, else the area the screen sends keys to. */
export function keyScope(ctx: AdapterContext, model: Model): { scope?: string; area?: AreaLike } {
  const menu = menuWrangler.menustack.at(-1);
  if (menu !== undefined) {
    for (const [popup, open] of openPopups(ctx)) {
      if (open === menu && model.scopes.has(popup)) {
        return { scope: popup };
      }
    }
  }
  const area = (ctx.screen as { sareas: { active?: { area?: AreaLike | null } } }).sareas.active
    ?.area;
  if (area === undefined || area === null) {
    return {};
  }
  const scope = areaDef(area).areaname;
  return model.scopes.has(scope) ? { scope, area } : { area };
}

/** The id the adapter gave a keymap an area returned, `#n` included. */
function areaKeymapId(area: AreaLike, keymap: KeyMap): string {
  const owner = areaDef(area).areaname;
  const ids: string[] = [];
  for (const each of area.getKeyMaps().filter((k) => k !== undefined)) {
    const base = keymapId(each, owner);
    let id = base;
    for (let n = 2; ids.includes(id); n++) {
      id = `${base}#${n}`;
    }
    ids.push(id);
    if (each === keymap) {
      return id;
    }
  }
  return keymapId(keymap, owner);
}

/** The open modal tool's toolpath, as the tool events named it. */
export function modalToolpath(tools: SettleState["tools"]): string | undefined {
  const start = tools.find((tool) => tool.stage === "modal" || tool.start.modal)?.start;
  return start === undefined
    ? undefined
    : (start.command ?? start.toolpath ?? "of an undo or redo");
}

/** What holds a key when it arrives, before the screen says anything: a menu, a modal, or no one. */
export function keyArrivalTaker(
  scope: string | undefined,
  menuOpen: boolean,
  owner: string | undefined,
  modalTool: string | undefined
): string {
  if (menuOpen) {
    return `unknown the open menu ${scope ?? "that the model does not name"} held the key, and the model does not describe a menu's keys`;
  }
  if (owner !== undefined) {
    return `machine ${owner}`;
  }
  if (modalTool !== undefined) {
    return `unknown the modal tool ${modalTool} held the key, and the model does not describe its keys`;
  }
  return haveModal()
    ? "unknown a modal handler that is no tool held the key, such as a popup or a widget's drag"
    : "unknown the key did not reach the screen's key handler, and no menu or modal held it";
}

/**
 * Names what took a key from what the screen reported. A key the screen kept from the keymaps
 * for a focused text input is the field's, when a control holds the focus; a modal handler is the
 * machine's the app noted. A handler that did not call `preventDefault` gave no sign of using the
 * key, so the record says the taker is not known.
 */
export function keyTaker(
  dispatch: KeyDispatch | undefined,
  arrival: string,
  focus: string | undefined,
  owner: string | undefined,
  modalTool: string | undefined
): string {
  if (dispatch === undefined) {
    return arrival;
  }
  switch (dispatch.kind) {
    case "text":
      return focus !== undefined
        ? `field ${focus}`
        : "unknown the screen kept the key from the keymaps for a text input or a draggable element that no control of the model names";
    case "modal":
      if (owner !== undefined) {
        return `machine ${owner}`;
      }
      return modalTool === undefined
        ? "unknown a modal handler that is no tool held the key"
        : `unknown the modal tool ${modalTool} held the key, and the model does not describe its keys`;
    case "keymap":
      return dispatch.area === undefined
        ? `keymap ${keymapId(dispatch.keymap, "screen")}`
        : `keymap ${areaKeymapId(dispatch.area as AreaLike, dispatch.keymap)}`;
    case "handler": {
      const scope = areaDef(dispatch.area as AreaLike).areaname;
      return dispatch.prevented
        ? `keymap ${scope}.on_keydown`
        : `unknown ${scope}.on_keydown saw the key and did not prevent it, so whether it used the key is not known`;
    }
    case "none":
      return "nothing";
  }
}
