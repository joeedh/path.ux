import { HotKey, type KeyMap } from "path.ux";

import { ToolPaths } from "./toolpaths";
import { getToolMode } from "../toolmodes/toolmode";

/** The app's keys on the screen keymap in every mode. */
function everyModeKeys() {
  return [
    new HotKey("N", ["ctrl", "shift"], ToolPaths.LAYER_NEW_RASTER),
    new HotKey("B", [], ToolPaths.MODE_PAINT),
    new HotKey("V", [], ToolPaths.MODE_SHAPE),
  ];
}

// the entries each screen keymap was given last, so that a rebuild removes exactly those
const added = new WeakMap<KeyMap, readonly HotKey[]>();

/**
 * Owns the app's part of the screen keymap, after the library's undo, redo, save and open: New
 * Raster Layer, the mode keys and the active mode's tool keys, which work over every area. It
 * removes what it added before, so a load or a mode switch never stacks entries.
 */
export function rebuildScreenKeys(screen: { keymap?: KeyMap } | undefined, mode: number) {
  const keymap = screen?.keymap;
  if (!keymap) {
    return;
  }

  const mine = [...everyModeKeys(), ...(getToolMode(mode)?.toolKeys ?? [])];
  const before = new Set(added.get(keymap) ?? []);
  // a keymap that came with a loaded screen may hold an earlier copy under no record
  const ours = new Set(mine.map((hk) => hk.action));
  const kept = [...keymap].filter((hk) => !before.has(hk) && !ours.has(hk.action));

  keymap.length = 0;
  for (const hotkey of [...kept, ...mine]) {
    keymap.add(hotkey);
  }
  added.set(keymap, mine);
}
