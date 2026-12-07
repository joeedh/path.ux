import { HotKey, KeyMap, type ContextLike } from "path.ux";

import { ToolPaths } from "../../core/toolpaths";

/** The keys of each canvas's own keymap. */
export function canvasKeys() {
  return [
    new HotKey("=", [], ToolPaths.ZOOM_IN),
    new HotKey("-", [], ToolPaths.ZOOM_OUT),
    new HotKey("Home", [], ToolPaths.FIT),
    new HotKey("Key1", [], ToolPaths.ACTUAL_SIZE),
  ];
}

/** What a canvas key needs of its canvas. */
export interface InUseMarker {
  /** Makes this canvas the one commands act on (`PaintContext.canvas`). */
  markInUse(): void;
}

/**
 * A key of one canvas's keymaps. It marks its canvas in use before it runs, so the command it
 * runs, and the menu commands after it, act on the canvas the key was pressed over.
 */
export class CanvasHotKey extends HotKey {
  constructor(
    from: HotKey,
    readonly canvas: InUseMarker
  ) {
    // the constructor takes a key's name; the key is copied from `from` as its code below
    super("A", from.mods, from.action, from.uiname);
    this.key = from.key;
    this.ignoreRefusal = from.ignoreRefusal;
  }

  override exec(ctx: ContextLike): void {
    this.canvas.markInUse();
    super.exec(ctx);
  }
}

/** A copy of `keymap`, under its id, whose keys mark `canvas` in use. */
export function canvasKeymap(
  keymap: KeyMap,
  canvas: InUseMarker
): KeyMap<ContextLike, CanvasHotKey> {
  return new KeyMap(
    [...keymap].map((hotkey) => new CanvasHotKey(hotkey, canvas)),
    keymap.pathid
  );
}
