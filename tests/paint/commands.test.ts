import { describe, expect, test } from "vitest";
import { Menu, ToolOp, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { COMMAND_GROUPS } from "../../paint/core/commands";
import { LAYER_COMMANDS } from "../../paint/editors/layers/layer_commands";
import { register, registerUndoRedo, SimpleAppNewOp } from "../../scripts/simple/app_ops";
import { parsePathOverrides } from "../../scripts/path-controller/controller/path_overrides";

// The command data both shells read: every row is a toolpath the app's api knows

// the library's file commands, and undo and redo, as the app's start registers them
registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}

const state = new PaintAppState();
const ctx = state.ctx as unknown as ContextLike;

/** The toolpath of a row, or undefined for a separator. */
function toolpathOf(row: unknown) {
  if (row === Menu.SEP) {
    return undefined;
  }
  expect(typeof row).toBe("string");
  return parsePathOverrides(row as string).path;
}

describe("the main menu's groups", () => {
  test("are File, Edit, Select, Layer, View and Help, in that order", () => {
    expect(COMMAND_GROUPS.map((g) => g.name)).toEqual([
      "File",
      "Edit",
      "Select",
      "Layer",
      "View",
      "Help",
    ]);
  });

  for (const group of COMMAND_GROUPS) {
    test(`every row of ${group.name} names a registered tool`, () => {
      for (const row of group.rows) {
        const path = toolpathOf(row);
        if (path !== undefined) {
          expect(state.api.parseToolPath(path), path).toBeDefined();
          expect(state.api.getToolDef(path).toolpath, path).toBeTruthy();
        }
      }
    });
  }

  test("no toolpath appears twice", () => {
    const paths = COMMAND_GROUPS.flatMap((g) => g.rows.map(toolpathOf)).filter(Boolean);
    expect(new Set(paths).size).toBe(paths.length);
  });
});

describe("the layer commands", () => {
  test("are seven, and each names a registered tool", () => {
    expect(LAYER_COMMANDS).toHaveLength(7);
    for (const { path } of LAYER_COMMANDS) {
      expect(state.api.parseToolPath(path), path).toBeDefined();
    }
  });

  test("each is also a row of the Layer group", () => {
    const layer = COMMAND_GROUPS.find((g) => g.name === "Layer")!;
    const rows = layer.rows.map(toolpathOf);
    for (const { path } of LAYER_COMMANDS) {
      expect(rows).toContain(path);
    }
  });

  test("the context resolves", () => {
    expect(ctx.api).toBe(state.api);
  });
});
