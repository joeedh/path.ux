import { HotKey, type KeyMap } from "path.ux";

import { ToolPaths } from "./toolpaths";
import { canvasKeys } from "../editors/canvas/canvas_keys";
import { getToolMode, toolModes } from "../toolmodes/toolmode";

/** The app's keys on the screen keymap in every mode. */
export function everyModeKeys() {
  return [
    new HotKey("N", ["ctrl", "shift"], ToolPaths.LAYER_NEW_RASTER),
    new HotKey("B", [], ToolPaths.MODE_PAINT),
    new HotKey("V", [], ToolPaths.MODE_SHAPE),
    // the library binds Ctrl+O to its own Open, which asks nothing (F23)
    new HotKey("O", ["ctrl"], ToolPaths.OPEN),
  ];
}

/** The library's screen keys the app's own commands replace. */
export const REPLACED: ReadonlySet<string> = new Set(["app.open()"]);

/**
 * A key the app binds somewhere, taken wherever no keymap before it binds the key, so that the
 * browser never acts on it (Ctrl+D would add a bookmark). It runs nothing.
 */
class InertHotKey extends HotKey {
  constructor(from: HotKey) {
    // the constructor takes a key's name; the key is copied from `from` as its code below
    super("A", from.mods, () => {}, "Nothing");
    this.key = from.key;
  }
}

/** Spells a hotkey's chord, to tell two hotkeys of one chord. */
function chordOf(hotkey: HotKey) {
  return [...hotkey.mods.map((mod) => mod.toLowerCase()).sort(), hotkey.key].join("+");
}

/**
 * An inert key for each chord that a canvas or mode keymap, or a mode's tool keys, bind and the
 * screen keymap's keys for every mode do not. The same in every mode: where the active mode's
 * tool key binds the chord first, its inert key is never reached.
 */
function inertKeys(taken: readonly HotKey[]) {
  const bound = new Map<string, HotKey>();
  const sources = [
    ...canvasKeys(),
    ...toolModes().flatMap((mode) => [...mode.keymap, ...mode.toolKeys]),
  ];
  for (const hotkey of sources) {
    bound.set(chordOf(hotkey), hotkey);
  }
  for (const hotkey of taken) {
    bound.delete(chordOf(hotkey));
  }
  return [...bound.values()].map((hotkey) => new InertHotKey(hotkey));
}

// the entries each screen keymap was given last, so that a rebuild removes exactly those
const added = new WeakMap<KeyMap, readonly HotKey[]>();

/**
 * Owns the app's part of the screen keymap, after the library's undo, redo, save and open: New
 * Raster Layer, the mode keys and the active mode's tool keys, which work over every area, and
 * last the inert keys (F7). It removes what it added before, so a load or a mode switch never
 * stacks entries.
 */
export function rebuildScreenKeys(screen: { keymap?: KeyMap } | undefined, mode: number) {
  const keymap = screen?.keymap;
  if (!keymap) {
    return;
  }

  const before = new Set(added.get(keymap) ?? []);
  const fixed = [...everyModeKeys()];
  // a keymap that came with a loaded screen may hold an earlier copy under no record
  const ours = new Set(fixed.map((hk) => hk.action));
  const kept = [...keymap].filter(
    (hk) => !before.has(hk) && !ours.has(hk.action) && !REPLACED.has(String(hk.action))
  );
  const mine = [
    ...fixed,
    ...(getToolMode(mode)?.toolKeys ?? []),
    ...inertKeys([...kept, ...fixed]),
  ];

  keymap.length = 0;
  for (const hotkey of [...kept, ...mine]) {
    keymap.add(hotkey);
  }
  added.set(keymap, mine);
}
