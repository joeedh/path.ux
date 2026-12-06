import { normalizeChord } from "../uxmodel/keys";
import { reverse_keymap, type HotKey, type KeyMap } from "../path-controller/util/simple_events";
import { commandId } from "./commands";
import { type KeymapRead } from "./types";

/**
 * Spells a hotkey's chord as `normalizeChord` does. `KeyMap.handle` lowercases each modifier,
 * reads `command` as `meta` and ignores a repeat, so the chord does too.
 */
export function hotkeyChord(hotkey: Pick<HotKey, "mods" | "key">): string {
  const mods = new Set(
    hotkey.mods.map((mod) => {
      const name = mod.toLowerCase().trim();
      return name === "command" ? "meta" : name;
    })
  );
  const key = reverse_keymap[hotkey.key] ?? `keyCode${hotkey.key}`;
  return normalizeChord([...mods, key].join("+"));
}

/** Names a keymap: its own `pathid` when it has one, else the owner's name and `.keymap`. */
export function keymapId(keymap: Pick<KeyMap, "pathid">, owner: string): string {
  const pathid = keymap.pathid;
  return pathid && pathid !== "undefined" ? pathid : `${owner}.keymap`;
}

/**
 * Reads the keymaps one editor returned in one state into `into`, and answers their ids in
 * order. Two of them under one name are told apart by `#n`, and two areas that give one name
 * different bindings are reported; either goes in `issues`.
 */
export function readAreaKeymaps(
  state: string,
  owner: string,
  keymaps: readonly KeyMap[],
  into: Map<string, KeymapRead>,
  issues: string[]
): string[] {
  const ids: string[] = [];
  for (const keymap of keymaps) {
    const base = keymapId(keymap, owner);
    let id = base;
    for (let n = 2; ids.includes(id); n++) {
      id = `${base}#${n}`;
    }
    if (id !== base) {
      issues.push(`in ${state}, ${owner} returns two keymaps named ${base}; one is read as ${id}`);
    }
    ids.push(id);
    const read = readKeymap(id, keymap);
    const known = into.get(id);
    if (known === undefined) {
      into.set(id, read);
    } else if (JSON.stringify(known.bindings) !== JSON.stringify(read.bindings)) {
      issues.push(`in ${state}, two keymaps named ${id} bind different keys`);
    }
  }
  return ids;
}

/** Reads the bindings of a keymap, in the order `KeyMap.handle` tries them. */
export function readKeymap(id: string, keymap: Iterable<HotKey>): KeymapRead {
  const bindings = [...keymap].map((hotkey) => {
    const chord = hotkeyChord(hotkey);
    return typeof hotkey.action === "string"
      ? { chord, command: commandId(hotkey.action) }
      : { chord };
  });
  return { id, bindings };
}
