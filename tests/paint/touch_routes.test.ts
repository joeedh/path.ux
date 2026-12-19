import { describe, expect, test } from "vitest";
import { ToolOp, type HotKey } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { COMMAND_GROUPS, COMMAND_LOOKS } from "../../paint/core/commands";
import { everyModeKeys, REPLACED } from "../../paint/core/screen_keys";
import { canvasKeys } from "../../paint/editors/canvas/canvas_keys";
import { TOUCH_ROUTES } from "../../paint/editors/phone/routes";
import { ShapeTools, ToolModes } from "../../paint/model/toolsettings";
import { toolModes } from "../../paint/toolmodes/toolmode";
import { SimpleScreen } from "../../scripts/simple/app";
import { register, registerUndoRedo, SimpleAppNewOp } from "../../scripts/simple/app_ops";
import { parsePathOverrides } from "../../scripts/path-controller/controller/path_overrides";
import "../../paint/toolmodes/paint_mode";
import "../../paint/toolmodes/shape_mode";

// Every command that the desktop runs from a key or a menu has a way to it without a key (PT6).
// phone_commands.spec.ts walks each route in a browser

registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}

const state = new PaintAppState();

/** The toolpaths `keys` run, leaving out the keys that run none and the library's replaced ones. */
const pathsOf = (keys: Iterable<HotKey>) =>
  [...keys]
    .map((key) => key.action)
    .filter((action) => typeof action === "string")
    .filter((path) => !REPLACED.has(path));

/** The screen keys the simple framework binds for an app that registers its file commands. */
function libraryKeys(): Iterable<HotKey> {
  const screen = new SimpleScreen();
  const ctx = { state: { startArgs: { registerSaveOpenOps: true } } };
  SimpleScreen.prototype.init.call({ ctx, keymap: screen.keymap } as never);
  return screen.keymap!;
}

const sources: Record<string, string[]> = {
  "the library's screen keys": pathsOf(libraryKeys()),
  "the keys of every mode"   : pathsOf(everyModeKeys()),
  "the canvas's keys"        : pathsOf(canvasKeys()),
  "the modes' own keys"      : toolModes().flatMap((mode) => pathsOf(mode.keymap)),
  "the modes' tool keys"     : toolModes().flatMap((mode) => pathsOf(mode.toolKeys)),
  "the main menu": COMMAND_GROUPS.flatMap((group) =>
    group.rows.filter((row) => typeof row === "string").map((row) => parsePathOverrides(row).path)
  ),
};

describe("each command has a touch route", () => {
  for (const [name, paths] of Object.entries(sources)) {
    test(name, () => {
      expect(paths.length).toBeGreaterThan(0);
      expect(paths.filter((path) => !TOUCH_ROUTES[path])).toEqual([]);
    });
  }

  test("every route names a tool, and leads to a command something on the desktop runs", () => {
    const wanted = new Set(Object.values(sources).flat());
    for (const path of Object.keys(TOUCH_ROUTES)) {
      expect(state.api.parseToolPath(path), path).toBeDefined();
    }
    expect(Object.keys(TOUCH_ROUTES).filter((path) => !wanted.has(path))).toEqual([]);
  });

  test("the bound routes name the values the commands write", () => {
    const value = (path: string) => {
      const route = TOUCH_ROUTES[path];
      return route.kind === "datapath" ? route.path : undefined;
    };
    expect(value("toolmode.set(mode='PAINT')")).toBe(`tools.mode == ${ToolModes.PAINT}`);
    expect(value("toolmode.set(mode='SHAPE')")).toBe(`tools.mode == ${ToolModes.SHAPE}`);
    for (const key of ["SELECT", "RECT", "ELLIPSE", "LINE"] as const) {
      const path = `toolmode.set_shape_tool(tool='${key}')`;
      expect(value(path)).toBe(`tools.shapeTool == ${ShapeTools[key]}`);
    }
  });

  test("every row of the command sheet has an icon", () => {
    expect(sources["the main menu"].filter((path) => !COMMAND_LOOKS[path])).toEqual([]);
  });
});
