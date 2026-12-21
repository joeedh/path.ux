import { commandKey } from "../uxmodel/model";
import { writtenPath } from "./terms";
import { type ControlRead, type StateRead } from "./types";

/**
 * Merges lists that each keep some order into one list that keeps every order they agree on. An
 * item new to the result goes before the first later item of its own list already placed.
 */
export function mergeOrder(lists: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  for (const list of lists) {
    list.forEach((item, i) => {
      if (out.includes(item)) {
        return;
      }
      const next = list.slice(i + 1).find((later) => out.includes(later));
      out.splice(next === undefined ? out.length : out.indexOf(next), 0, item);
    });
  }
  return out;
}

/** Whether a control runs a command, rather than writing a value. */
export function runsCommand(read: ControlRead): boolean {
  return read.kind === "tool-button" || read.kind === "menu-row";
}

/** Whether a control writes a value of its own, through its datapath. */
export function writesValue(read: ControlRead): boolean {
  return read.kind === "bound" || read.kind === "list-box";
}

/** The key of a control's node, before a second control with the same key gets a number. */
export function controlKey(read: ControlRead): string {
  if (runsCommand(read)) {
    return commandKey(read.command ?? "");
  }
  if (read.opener !== undefined) {
    return `${read.opener.does}:${read.opener.scope}`;
  }
  const datapath = read.datapath ?? "";
  // a list index in the middle names a member, which changes with the data, so it is dropped
  const trailing = /(?:\[[^\]]*\]|\s*==.*)$/.exec(datapath)?.[0] ?? "";
  const flat = `${writtenPath(datapath).path}${trailing}`;
  return read.kind === "list-box" ? `list:${flat}` : `prop:${flat}`;
}

/** One control of the merged schema, with what each state showed of it. */
export interface MergedControl {
  readonly scope: string;
  readonly key: string;
  /** The first read of the control, which its label and tooltip come from. */
  readonly read: ControlRead;
  /** Every datapath the control was seen bound to, for one bound by a member's id. */
  readonly datapaths: Set<string>;
  readonly builtIn: Set<string>;
  readonly shownIn: Set<string>;
  /** States it was drawn in, or sat on a page of a tab container that was not open. */
  readonly presentIn: Set<string>;
  /** How many areas drew it, by state. */
  readonly drawn: Map<string, number>;
  readonly areaIds: Set<number>;
}

/**
 * Merges the controls of every state into one list. Two controls with one key in one area are
 * told apart by a number after `#`. One key seen in two areas of an editor class is one control,
 * and so is one key seen in two states.
 */
export function mergeControls(states: readonly StateRead[]): MergedControl[] {
  const merged = new Map<string, MergedControl>();
  for (const state of states) {
    for (const area of state.areas) {
      const counts = new Map<string, number>();
      for (const read of area.controls) {
        const base = controlKey(read);
        const n = (counts.get(base) ?? 0) + 1;
        counts.set(base, n);
        const key = n === 1 ? base : `${base}#${n}`;
        const id = `${area.scope}/${key}`;
        let entry = merged.get(id);
        if (entry === undefined) {
          entry = {
            scope: area.scope,
            key,
            read,
            datapaths: new Set(),
            builtIn  : new Set(),
            shownIn  : new Set(),
            presentIn: new Set(),
            drawn    : new Map(),
            areaIds  : new Set(),
          };
          merged.set(id, entry);
        }
        if (read.datapath !== undefined) {
          entry.datapaths.add(read.datapath);
        }
        entry.builtIn.add(state.name);
        if (read.shown) {
          entry.shownIn.add(state.name);
          entry.drawn.set(state.name, (entry.drawn.get(state.name) ?? 0) + 1);
        }
        if (read.shown || (read.inClosedPage === true && read.hiddenInPage !== true)) {
          entry.presentIn.add(state.name);
        }
        entry.areaIds.add(area.areaId);
      }
    }
  }
  return [...merged.values()];
}
