import { UIBase } from "../core/ui_base";
import { getMeta, PathToolMeta, StdUXMeta, type MetaOwner } from "../core/base/ui_meta_tags";
import { ListBox } from "../widgets/ui_listbox";
import { PanelFrame } from "../widgets/ui_panel";
import { TabContainer } from "../widgets/ui_tabs";
import { commandId } from "./commands";
import { type ChromeCount, type ControlRead } from "./types";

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

export function shown(el: Element): boolean {
  if (!el.isConnected) {
    return false;
  }
  const check = (el as Element & { checkVisibility?: () => boolean }).checkVisibility;
  return check === undefined ? true : check.call(el);
}

/** Reads a tool button from its meta record, or answers undefined for an element with none. */
export function toolButtonRead(el: Element): ControlRead | undefined {
  const tag = getMeta(el as MetaOwner, StdUXMeta);
  const tool = tag?.tools.find((entry) => entry instanceof PathToolMeta);
  if (tag === undefined || !(tool instanceof PathToolMeta)) {
    return undefined;
  }
  // an icon button shows no text, so it has no label, only its tooltip
  const tooltip = tag.description;
  const label = textOf(el);
  const hotkey = tooltipHotkey(tooltip);
  return {
    kind   : "tool-button",
    command: commandId(tool.fullPath ?? tool.toolPath),
    ...(label === undefined ? {} : { label }),
    ...(tooltip === undefined ? {} : { tooltip }),
    ...(hotkey === undefined ? {} : { hotkey }),
    shown: shown(el),
    tag  : el.tagName.toLowerCase(),
  };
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
 * Reads the controls under `root`: tool buttons from their meta records, and bound widgets
 * from their datapaths. The parts of a bound widget are not controls of their own.
 */
export function readControls(root: Node): ControlRead[] {
  return controlElements(root).map((entry) => entry.read);
}

/** Reads the controls under `root` as `readControls` does, each with its element. */
export function controlElements(root: Node): ControlElement[] {
  const out: ControlElement[] = [];
  const inside = new Set<Node>();
  const closed = new Set<Node>();
  for (const el of walkElements(root)) {
    // a page that is not open sits outside the document, one tab press away
    if (el instanceof TabContainer) {
      for (const page of Object.values(el.tabs)) {
        if (!page.isConnected) {
          for (const part of walkElements(page)) {
            closed.add(part);
          }
        }
      }
    }
    if (inside.has(el)) {
      continue;
    }
    const found = toolButtonRead(el) ?? boundRead(el);
    if (found === undefined) {
      continue;
    }
    const read = closed.has(el) ? { ...found, inClosedPage: true } : found;
    out.push({ read, el });
    if (read.kind !== "tool-button") {
      for (const part of walkElements(el)) {
        inside.add(part);
      }
    }
  }
  return out;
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
    } else if (el.tagName === "SCREENBORDER-X" && shown(el)) {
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
