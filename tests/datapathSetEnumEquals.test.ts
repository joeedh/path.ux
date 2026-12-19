import { beforeAll, expect, test } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { DataPathSetOp } from "../scripts/path-controller/controller/controller_ops";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";

// An undoable write through the selector `path == value`, the form an icon strip binds, sets
// the enum to that value and undoes back to the old one

class Ctx {
  mode = 0;
  state = {};
  api!: DataAPI<Ctx>;
  toolstack!: ToolStack<Ctx>;
  screen = {} as never;

  toLocked() {
    return this;
  }
}

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

test("a write to `mode == 2` sets mode to 2, and its undo sets it back", async () => {
  const api = new DataAPI<Ctx>();
  const st = api.mapStruct(Ctx);
  st.enum("mode", "mode", { A: 0, B: 1, C: 2 }, "Mode");
  api.rootContextStruct = st;
  buildToolSysAPI(api as DataAPI, false);
  const ctx = new Ctx();
  ctx.api = api;
  ctx.toolstack = new ToolStack<Ctx>();

  const op = DataPathSetOp.create(ctx, "mode == 2", true, 1);
  expect(op).toBeDefined();
  await ctx.toolstack.execTool(ctx, op!);
  expect(ctx.mode).toBe(2);

  await ctx.toolstack.undo();
  expect(ctx.mode).toBe(0);
});
