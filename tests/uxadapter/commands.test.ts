import { describe, expect, test } from "vitest";

import { DataAPI } from "../../scripts/path-controller/controller/controller";
import { ToolOp, UndoFlags } from "../../scripts/path-controller/toolsys/toolop";
import {
  ToolHandler,
  type ToolHandlerClass,
} from "../../scripts/path-controller/toolsys/toolhandler";
import { IntProperty } from "../../scripts/path-controller/toolsys/toolprop";
import { ToolRegistry } from "../../scripts/path-controller/toolsys/toolregistry";
import {
  classPathOf,
  commandFacts,
  commandId,
  registeredTools,
} from "../../scripts/uxadapter/commands";

class MoveTool extends ToolOp<{ dir: IntProperty }> {
  static tooldef() {
    return { uiname: "Move", toolpath: "adapter_test.move", inputs: { dir: new IntProperty(1) } };
  }

  static canRun() {
    return true as const;
  }
}

class PanTool extends ToolOp {
  static tooldef() {
    return {
      uiname  : "Pan",
      toolpath: "adapter_test.pan",
      modal   : ToolHandler as ToolHandlerClass,
      undoflag: UndoFlags.NO_UNDO,
    };
  }
}

class CopyTool extends ToolOp {
  static tooldef() {
    return { uiname: "Copy", toolpath: "adapter_test.copy" };
  }

  async exec() {}
}

function makeApi() {
  const registry = new ToolRegistry(undefined, "adapter_commands_test");
  for (const cls of [MoveTool, PanTool, CopyTool]) {
    registry.register(cls as never);
  }
  const api = new DataAPI();
  api.registries = [registry];
  return api;
}

describe("a command id", () => {
  test("keeps the arguments and drops the label and hotkey suffixes", () => {
    expect(commandId("layer.move(dir=1)")).toBe("layer.move(dir=1)");
    expect(commandId("layer.move(dir=-1)|Down")).toBe("layer.move(dir=-1)");
    expect(commandId("layer.add(type='RASTER')|New Raster Layer::Ctrl+Shift+N")).toBe(
      "layer.add(type='RASTER')"
    );
    expect(commandId(" app.undo() ::Ctrl+Z")).toBe("app.undo()");
  });

  test("names its tool class's path", () => {
    expect(classPathOf("layer.move(dir=1)")).toBe("layer.move");
    expect(classPathOf("layer.set_active(id=*)")).toBe("layer.set_active");
    expect(classPathOf("app.undo")).toBe("app.undo");
  });
});

describe("what the registry says about a command", () => {
  test("two commands of one class share its name and attributes", () => {
    const api = makeApi();
    const up = commandFacts(api, "adapter_test.move(dir=1)");
    const down = commandFacts(api, "adapter_test.move(dir=-1)");

    expect(up).toEqual({
      id        : "adapter_test.move(dir=1)",
      classPath : "adapter_test.move",
      registered: true,
      name      : "Move",
      modal     : false,
      undoable  : true,
      hasCanRun : true,
      inputs    : ["dir"],
    });
    expect(down.id).toBe("adapter_test.move(dir=-1)");
    expect(down.classPath).toBe(up.classPath);
  });

  test("a modal tool that cannot be undone, with no canRun of its own", () => {
    const pan = commandFacts(makeApi(), "adapter_test.pan()");
    expect(pan.modal).toBe(true);
    expect(pan.undoable).toBe(false);
    expect(pan.hasCanRun).toBe(false);
    expect(pan.asynchronous).toBeUndefined();
  });

  test("an async exec finishes later", () => {
    expect(commandFacts(makeApi(), "adapter_test.copy()").asynchronous).toBe(true);
  });

  test("a path no registry holds is reported as unregistered", () => {
    expect(commandFacts(makeApi(), "adapter_test.nothing()")).toEqual({
      id        : "adapter_test.nothing()",
      classPath : "adapter_test.nothing",
      registered: false,
    });
  });

  test("the registered tools are listed by class path", () => {
    expect(registeredTools(makeApi())).toEqual([
      "adapter_test.copy",
      "adapter_test.move",
      "adapter_test.pan",
    ]);
  });
});
