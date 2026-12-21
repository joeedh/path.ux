import { UIBase } from "../core/ui_base";
import { getMeta, PathToolMeta, StdUXMeta, type MetaOwner } from "../core/base/ui_meta_tags";
import { ListBox } from "../widgets/ui_listbox";
import { CommandRow } from "../menu/command_row";
import { PanelFrame } from "../widgets/ui_panel";
import { TabContainer } from "../widgets/ui_tabs";
import { commandId } from "./commands";
import { writesValue } from "./merge";
import { OPENER_ACTS, type ChromeCount, type ControlRead } from "./types";

/**
 * Every element under `root`, each once: its children, then a widget's shadow tree, then the
 * pages of a tab container that are built but not open, which sit outside the document.
 */
export function* walkElements(root: Node, seen = new Set<Node>()): Generator<Element> {
  if (seen.has(root)) {
    return;
  }
  seen.add(root);
  if (root instanceof Element) {
    yield root;
  }
  for (const child of root.childNodes) {
    yield* walkElements(child, seen);
  }
  const shadow =
    root instanceof UIBase ? root.shadow : root instanceof Element ? root.shadowRoot : null;
  if (shadow) {
    for (const child of shadow.childNodes) {
      yield* walkElements(child, seen);
    }
  }
  if (root instanceof TabContainer) {
    for (const page of Object.values(root.tabs)) {
      yield* walkElements(page, seen);
    }
  }
}

/** The hotkey text a tool button's tooltip ends with, as `container.tool` writes it. */
export function tooltipHotkey(tooltip: string | undefined): string | undefined {
  const lines = (tooltip ?? "").split("\n").map((line) => line.trim());
  const line = lines.slice(1).find((text) => text.length > 0);
  return line === undefined ? undefined : line.replace(/^Hotkey:\s*/, "");
}

function textOf(el: Element): string | undefined {
  const owner = el as Element & { name?: unknown; label?: unknown; description?: unknown };
  for (const value of [owner.label, owner.name, el.getAttribute("name")]) {
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return undefined;
}

/**
 * The elements the app hid in a page outside the document. No element there is drawn, so what
 * would be hidden once the page opens is read from the elements' own styles.
 */
function hiddenInPage(page: Element): Set<Element> {
  const hidden = new Set<Element>();
  for (const el of walkElements(page)) {
    if (el instanceof HTMLElement && (el.hidden || el.style.display === "none")) {
      for (const part of walkElements(el)) {
        hidden.add(part);
      }
    }
  }
  return hidden;
}

export function shown(el: Element): boolean {
  if (!el.isConnected) {
    return false;
  }
  const check = (el as Element & { checkVisibility?: () => boolean }).checkVisibility;
  return check === undefined ? true : check.call(el);
}

/**
 * Reads a tool button, or a row of a command sheet or a menu, from its meta record. Answers
 * undefined for an element with none.
 */
export function toolButtonRead(el: Element): ControlRead | undefined {
  const tag = getMeta(el as MetaOwner, StdUXMeta);
  const tool = tag?.tools.find((entry) => entry instanceof PathToolMeta);
  if (tag === undefined || !(tool instanceof PathToolMeta)) {
    return undefined;
  }
  // an icon button shows no text, so it has no label, only its tooltip
  const tooltip = tag.description;
  const row = el instanceof CommandRow || el.matches("li.menuitem");
  const label = textOf(el) ?? (row ? (el.getAttribute("aria-label") ?? undefined) : undefined);
  const hotkey = tooltipHotkey(tooltip);
  return {
    kind   : row ? "menu-row" : "tool-button",
    command: commandId(tool.fullPath ?? tool.toolPath),
    ...(label === undefined ? {} : { label }),
    ...(tooltip === undefined ? {} : { tooltip }),
    ...(hotkey === undefined ? {} : { hotkey }),
    shown: shown(el),
    tag  : el.tagName.toLowerCase(),
  };
}

/**
 * Reads a control that opens, closes or resizes a sheet or a popup, from the entry of its meta
 * record whose type is one of `OPENER_ACTS` and whose tool path names the scope.
 */
export function openerRead(el: Element): ControlRead | undefined {
  const tag = getMeta(el as MetaOwner, StdUXMeta);
  for (const entry of tag?.tools ?? []) {
    const does = OPENER_ACTS.find((act) => act === entry.type);
    if (does !== undefined) {
      const label = textOf(el);
      return {
        kind  : "opener",
        opener: { does, scope: entry.toolPath },
        ...(label === undefined ? {} : { label }),
        ...(tag?.description === undefined ? {} : { tooltip: tag.description }),
        shown: shown(el),
        tag  : el.tagName.toLowerCase(),
      };
    }
  }
  return undefined;
}

/** Reads a widget bound to a datapath, or answers undefined for one that holds none. */
export function boundRead(el: Element): ControlRead | undefined {
  const datapath = el instanceof UIBase ? el.getAttribute("datapath") : null;
  if (!datapath) {
    return undefined;
  }
  // path.ux fills a bound widget's description from its property's name, which it also draws
  const tooltip = (el as Element & { description?: unknown }).description;
  const label = textOf(el) ?? (typeof tooltip === "string" ? tooltip.split("\n")[0] : undefined);
  // a widget writes through app.prop_set when useDataPathUndo is set (ui_base_datapath.ts:258),
  // a list box through listbox.set_active when useActiveUndo is (ui_listbox.ts:658)
  const undoable =
    el instanceof ListBox ? el.useActiveUndo : Boolean((el as UIBase).useDataPathUndo);
  return {
    kind: el instanceof ListBox ? "list-box" : "bound",
    datapath,
    ...(label === undefined ? {} : { label }),
    ...(typeof tooltip === "string" && tooltip !== "" ? { tooltip } : {}),
    shown: shown(el),
    tag  : el.tagName.toLowerCase(),
    undoable,
  };
}

/** A control as `readControls` reads it, with the element it was read from. */
export interface ControlElement {
  readonly read: ControlRead;
  readonly el: Element;
}

/**
 * Reads the controls under `root`: tool buttons and openers from their meta records, and bound
 * widgets from their datapaths. The parts of a bound widget are not controls of their own. An element
 * `leaveOut` holds for is passed over with everything in it.
 */
export function readControls(root: Node, leaveOut?: (el: Element) => boolean): ControlRead[] {
  return controlElements(root, leaveOut).map((entry) => entry.read);
}

/** Reads the controls under `root` as `readControls` does, each with its element. */
export function controlElements(root: Node, leaveOut?: (el: Element) => boolean): ControlElement[] {
  const out: ControlElement[] = [];
  const inside = new Set<Node>();
  const closed = new Map<Node, boolean>();
  for (const el of walkElements(root)) {
    // a page that is not open sits outside the document, one tab press away
    if (el instanceof TabContainer) {
      for (const page of Object.values(el.tabs)) {
        if (!page.isConnected) {
          const hidden = hiddenInPage(page);
          for (const part of walkElements(page)) {
            closed.set(part, hidden.has(part));
          }
        }
      }
    }
    if (inside.has(el)) {
      continue;
    }
    if (leaveOut?.(el) === true) {
      for (const part of walkElements(el)) {
        inside.add(part);
      }
      continue;
    }
    const found = toolButtonRead(el) ?? openerRead(el) ?? boundRead(el);
    if (found === undefined) {
      continue;
    }
    const hidden = closed.get(el);
    const read =
      hidden === undefined
        ? found
        : { ...found, inClosedPage: true, ...(hidden ? { hiddenInPage: true } : {}) };
    out.push({ read, el });
    if (writesValue(read)) {
      for (const part of walkElements(el)) {
        inside.add(part);
      }
    }
  }
  return out;
}

/** Whether an element is a screen border that is drawn. One that only sheets own is hidden. */
export function borderDrawn(el: Element): boolean {
  return (
    el.tagName === "SCREENBORDER-X" && shown(el) && getComputedStyle(el).visibility !== "hidden"
  );
}

/**
 * Counts the drawn chrome under `root`, leaving out the parts of bound widgets. An area
 * docker's add tab is the one with the id `add` (AreaDocker.ts:167-168).
 */
export function countChrome(root: Node): ChromeCount {
  const tab = (el: Element) => el.tagName === "TAB-ITEM-X" && shown(el);
  const inside = new Set<Node>();
  const docked = new Set<Element>();
  let page = 0;
  let dock = 0;
  let dockAdd = 0;
  let panel = 0;
  let border = 0;
  for (const el of walkElements(root)) {
    if (inside.has(el)) {
      continue;
    }
    if (boundRead(el) !== undefined) {
      for (const part of walkElements(el)) {
        inside.add(part);
      }
    } else if (el.tagName === "AREA-DOCKER-X") {
      for (const part of [...walkElements(el)].filter(tab)) {
        docked.add(part);
        if (part.id === "add") {
          dockAdd++;
        } else {
          dock++;
        }
      }
    } else if (tab(el) && !docked.has(el)) {
      page++;
    } else if (el instanceof PanelFrame && el._iconcheckWidget && shown(el._iconcheckWidget)) {
      panel++;
    } else if (borderDrawn(el)) {
      border++;
    }
  }
  return { dock, dockAdd, page, panel, border };
}

/** Counts the elements under `root` that match a CSS selector, shadow trees included. */
export function countMatches(root: Node, selector: string): number {
  let n = 0;
  for (const el of walkElements(root)) {
    if (el.matches(selector)) {
      n++;
    }
  }
  return n;
}
