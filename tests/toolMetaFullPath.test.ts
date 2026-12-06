import { beforeAll, describe, expect, test } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import type { Container } from "../scripts/core/ui";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_widgets";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import { IntProperty } from "../scripts/path-controller/toolsys/toolprop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import { KeyMap } from "../scripts/path-controller/util/simple_events";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";
import { getMeta, PathToolMeta, readMetaJSON, StdUXMeta } from "../scripts/core/base/ui_meta_tags";
import { createMenu } from "../scripts/menu/menu_ops";
import type { IContextBase } from "../scripts/core/context_base";

// Two commands of one tool class, told apart only by their arguments, against a real DataAPI

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;

  // labels are measured on a 2d context, which happy-dom does not implement
  HTMLCanvasElement.prototype.getContext = function () {
    return { font: "", measureText: (text: string) => ({ width: text.length * 7 }) };
  } as unknown as HTMLCanvasElement["getContext"];
});

class MoveTool extends ToolOp<{ dir: IntProperty }> {
  static tooldef() {
    return { uiname: "Move", toolpath: "fullpath_test.move", inputs: { dir: new IntProperty(1) } };
  }
}

function makeCtx(): IContextBase {
  const registry = new ToolRegistry(undefined, "fullpath_test_registry");
  registry.register(MoveTool as never);

  const api = new DataAPI();
  api.registries = [...api.registries, registry];

  return { api, screen: { sareas: [], keymap: new KeyMap() } } as unknown as IContextBase;
}

function container(ctx: IContextBase): Container {
  const con = UIBase.createElement("rowframe-x") as Container;
  con.ctx = ctx as never;
  con.checkInit();
  return con;
}

function pathTool(owner: object): PathToolMeta {
  const tool = getMeta(owner, StdUXMeta)!.tools[0];
  expect(tool).toBeInstanceOf(PathToolMeta);
  return tool as PathToolMeta;
}

const UP = "fullpath_test.move(dir=1)";
const DOWN = "fullpath_test.move(dir=-1)";

describe("a tool path with arguments", () => {
  test("toolPath keeps its old meaning: the class path on a button, the full path on a row", () => {
    const con = container(makeCtx());
    const menu = createMenu(makeCtx(), "", [UP]);

    expect(pathTool(con.tool(UP)!).toolPath).toBe("fullpath_test.move");
    expect(pathTool(menu.items[0]).toolPath).toBe(UP);
  });

  test("two buttons carry different full paths and the same class path", () => {
    const con = container(makeCtx());
    const up = pathTool(con.tool(UP)!);
    const down = pathTool(con.tool(`${DOWN}|Lower`)!);

    expect(up.fullPath).toBe(UP);
    expect(down.fullPath).toBe(DOWN);
    expect(up.classPath).toBe("fullpath_test.move");
    expect(down.classPath).toBe("fullpath_test.move");
  });

  test("two menu rows carry different full paths and the same class path", () => {
    const menu = createMenu(makeCtx(), "", [UP, `${DOWN}|Lower::Ctrl-D`]);
    const up = pathTool(menu.items[0]);
    const down = pathTool(menu.items[1]);

    expect(up.fullPath).toBe(UP);
    expect(down.fullPath).toBe(DOWN);
    expect(up.classPath).toBe("fullpath_test.move");
    expect(down.classPath).toBe("fullpath_test.move");
  });

  test("a button built from the class records its toolpath as both", () => {
    const tool = pathTool(container(makeCtx()).tool(MoveTool as never)!);

    expect(tool.fullPath).toBe("fullpath_test.move");
    expect(tool.classPath).toBe("fullpath_test.move");
  });
});

describe("the two paths on the wire", () => {
  test("round-trip with the record", () => {
    const paths = { fullPath: UP, classPath: "fullpath_test.move" };
    const tag = new StdUXMeta({
      tools: [new PathToolMeta("fullpath_test.move", undefined, paths)],
    });
    const back = readMetaJSON(nstructjs.writeJSON(tag), StdUXMeta).tools[0] as PathToolMeta;

    expect(back.toolPath).toBe("fullpath_test.move");
    expect(back.fullPath).toBe(UP);
    expect(back.classPath).toBe("fullpath_test.move");
  });

  test("a record written before them still loads, with both absent", () => {
    const json = nstructjs.writeJSON(new StdUXMeta({ tools: [new PathToolMeta(UP)] })) as {
      tools: Record<string, unknown>[];
    };
    delete json.tools[0].fullPath;
    delete json.tools[0].classPath;

    const back = readMetaJSON(json, StdUXMeta).tools[0] as PathToolMeta;

    expect(back.toolPath).toBe(UP);
    expect(back.fullPath).toBeUndefined();
    expect(back.classPath).toBeUndefined();
  });

  test("a record built with no paths writes both fields as null", () => {
    const json = nstructjs.writeJSON(new StdUXMeta({ tools: [new PathToolMeta("a.b")] })) as {
      tools: unknown[];
    };

    expect(json.tools[0]).toEqual({
      type        : "path",
      toolPath    : "a.b",
      requirements: null,
      fullPath    : null,
      classPath   : null,
      _structName : "pathux.PathToolMeta",
    });
  });

  test("copy keeps both", () => {
    const tool = new PathToolMeta("a", undefined, { fullPath: "a(x=1)", classPath: "a" }).copy();

    expect(tool.fullPath).toBe("a(x=1)");
    expect(tool.classPath).toBe("a");
  });
});
