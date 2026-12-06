import { parsePathOverrides } from "../path-controller/controller/path_overrides";
import { Menu } from "../menu/menu";
import { SEP, type MenuTemplate, type MenuTemplateItem } from "../menu/menu_types";
import { commandId } from "./commands";
import { type MenuRead, type MenuRowRead } from "./types";

/** Looks up what a menu row shows beside its own text: the tool's name and the hotkey text. */
export interface RowLookup {
  /** The tool's own name, for a row that writes no `|Label`. */
  readonly name: (command: string) => string | undefined;
  /** The hotkey text the row would show, for a row that writes no `::Hotkey`. */
  readonly hotkey?: (command: string) => string | undefined;
}

function entryText(item: MenuTemplateItem): string {
  if (item instanceof Menu) {
    return "a built Menu element, whose rows are not template data";
  }
  if (typeof item === "function") {
    return "a function that builds its row when the menu opens";
  }
  if (Array.isArray(item)) {
    return `the custom entry "${String(item[0])}", which runs a callback and names no command`;
  }
  if (typeof item === "object" && item !== null && "name" in item) {
    return `the custom entry "${item.name}", which runs a callback and names no command`;
  }
  return `an entry of type ${typeof item}`;
}

/**
 * Reads the rows of a menu from its template, without building the menu. A toolpath row gives
 * a command; a separator is skipped; anything else is code, and is reported as unreadable.
 */
export function menuRows(
  title: string,
  template: MenuTemplate | (() => MenuTemplate) | undefined,
  lookup: RowLookup
): MenuRead {
  if (template === undefined) {
    return { title, rows: [], unreadable: ["the menu holds no template"] };
  }
  if (typeof template === "function") {
    return { title, rows: [], unreadable: ["the template is a function, run when the menu opens"] };
  }
  const rows: MenuRowRead[] = [];
  const unreadable: string[] = [];
  template.forEach((item, i) => {
    if (item === SEP || item === Menu.SEP) {
      return;
    }
    if (typeof item !== "string") {
      unreadable.push(`row ${i + 1}: ${entryText(item)}`);
      return;
    }
    const parts = parsePathOverrides(item);
    const command = commandId(item);
    const label = parts.uiname ?? lookup.name(command);
    const hotkey = parts.hotkey ?? lookup.hotkey?.(command);
    rows.push({
      written: item,
      command,
      ...(label === undefined ? {} : { label }),
      ...(hotkey === undefined ? {} : { hotkey }),
    });
  });
  return { title, rows, unreadable };
}
