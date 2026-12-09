import { describe, expect, test } from "vitest";

import { HotKey, KeyMap } from "../../scripts/pathux";
import { PaintAppState } from "../../paint/core/appstate";
import { ToolPaths } from "../../paint/core/toolpaths";
import { ToolModes } from "../../paint/model/toolsettings";

// F5: rebuildScreenKeys owns the app's part of the screen keymap, and never stacks it

const LIBRARY = ["ctrl+Z", "ctrl+shift+Z"];

/** An app state whose screen is no more than the library's keymap. */
function withScreen() {
  const state = new PaintAppState();
  const keymap = new KeyMap([
    new HotKey("Z", ["ctrl"], "app.undo()"),
    new HotKey("Z", ["ctrl", "shift"], "app.redo()"),
  ]);
  state.screen = { keymap } as unknown as typeof state.screen;
  return { state, keymap };
}

/** The commands of a keymap's entries, leaving out the inert ones (F7). */
function actions(keymap: KeyMap) {
  return [...keymap].flatMap((hk) => (typeof hk.action === "string" ? [hk.action] : []));
}

/** The chords of the inert entries, which run a callback that does nothing. */
function inert(keymap: KeyMap) {
  return [...keymap].flatMap((hk) =>
    typeof hk.action === "string" ? [] : [[...hk.mods, hk.key].join("+")]
  );
}

// =, -, Home, 1; [, ], S, R, E, L; Ctrl+A, Alt+A, Delete, Ctrl+D, Ctrl+C, Ctrl+X, Ctrl+V; arrows
const INERT = 21;

function setMode(state: PaintAppState, mode: number) {
  state.tools.mode = mode;
  state.api.notifyChange();
}

const PAINT = [ToolPaths.BRUSH_SMALLER, ToolPaths.BRUSH_LARGER];
const SHAPE = [
  ToolPaths.TOOL_SELECT,
  ToolPaths.TOOL_RECT,
  ToolPaths.TOOL_ELLIPSE,
  ToolPaths.TOOL_LINE,
];
const EVERY_MODE = [
  ToolPaths.LAYER_NEW_RASTER,
  ToolPaths.MODE_PAINT,
  ToolPaths.MODE_SHAPE,
  ToolPaths.OPEN,
];

describe("rebuildScreenKeys", () => {
  test("loads and mode switches leave one entry for each key", () => {
    const { state, keymap } = withScreen();
    state.rebuildKeys();
    expect(actions(keymap)).toEqual(["app.undo()", "app.redo()", ...EVERY_MODE, ...PAINT]);

    const file = state.saveFileSync(undefined, { doScreen: false });
    for (let i = 0; i < 2; i++) {
      state.loadFileSync(file, { doScreen: false });
      expect(keymap).toHaveLength(LIBRARY.length + EVERY_MODE.length + PAINT.length + INERT);
    }
    for (const mode of [ToolModes.SHAPE, ToolModes.PAINT, ToolModes.SHAPE, ToolModes.SHAPE]) {
      setMode(state, mode);
    }
    expect(actions(keymap)).toEqual(["app.undo()", "app.redo()", ...EVERY_MODE, ...SHAPE]);
    const shapeInert = inert(keymap);
    setMode(state, ToolModes.PAINT);
    // the inert entries come last, and are the same in every mode
    expect(inert(keymap)).toEqual(shapeInert);
    expect(shapeInert).toHaveLength(INERT);
    expect([...keymap].slice(-INERT).every((hk) => typeof hk.action !== "string")).toBe(true);
    expect(actions(keymap)).toEqual(["app.undo()", "app.redo()", ...EVERY_MODE, ...PAINT]);
  });

  test("the library's Ctrl+O, which asks nothing, gives way to the app's Open (F23)", () => {
    const { state, keymap } = withScreen();
    keymap.add(new HotKey("O", ["ctrl"], "app.open()"));
    state.rebuildKeys();
    expect(actions(keymap)).not.toContain("app.open()");
    expect(actions(keymap).filter((action) => action === ToolPaths.OPEN)).toHaveLength(1);
  });

  test("a load that changes the mode rebuilds the keys for it", () => {
    const { state, keymap } = withScreen();
    setMode(state, ToolModes.SHAPE);
    const file = state.saveFileSync(undefined, { doScreen: false });
    setMode(state, ToolModes.PAINT);
    state.loadFileSync(file, { doScreen: false });
    expect(actions(keymap).slice(-SHAPE.length)).toEqual(SHAPE);
  });

  test("B and V are no longer the canvas's own keys, nor the tool keys the mode's", async () => {
    const { CanvasEditor } = await import("../../paint/editors/canvas/canvas_editor");
    const { getToolMode } = await import("../../paint/toolmodes/toolmode");
    const canvas = new CanvasEditor();
    expect([...canvas.keymap!].map((hk) => hk.action)).toEqual([
      ToolPaths.ZOOM_IN,
      ToolPaths.ZOOM_OUT,
      ToolPaths.FIT,
      ToolPaths.ACTUAL_SIZE,
    ]);
    const modeKeys = [ToolModes.PAINT, ToolModes.SHAPE].flatMap((m) => [...getToolMode(m)!.keymap]);
    for (const path of [...PAINT, ...SHAPE]) {
      expect(modeKeys.map((hk) => hk.action)).not.toContain(path);
    }
  });
});
