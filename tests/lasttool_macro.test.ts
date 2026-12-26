import { beforeAll, expect, test, vi } from "vitest";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { ToolHandler, type ToolHandlerClass } from "../scripts/path-controller/toolsys/toolhandler";
import { ToolMacro } from "../scripts/path-controller/toolsys/toolmacro";
import { ToolOp, type ToolDef } from "../scripts/path-controller/toolsys/toolop";
import { IntProperty } from "../scripts/path-controller/toolsys/toolprop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import { LastToolPanel } from "../scripts/widgets/ui_lasttool";
import "../scripts/pathux";

// The last-tool panel shows the inputs of a macro's members that ran, and drops the others once the
// macro's gesture has ended

class SetOp extends ToolOp<{ size: IntProperty }, {}, ContextLike> {
  static tooldef(): ToolDef {
    return {
      toolpath: "last_macro.set",
      uiname  : "Set",
      inputs  : { size: new IntProperty(1) },
      outputs : {},
    };
  }
  override undoPre() {}
  override undo() {}
}

class DragOp extends ToolOp<{ offset: IntProperty }, {}, ContextLike> {
  static tooldef(): ToolDef {
    return {
      toolpath: "last_macro.drag",
      uiname  : "Drag",
      modal   : ToolHandler as ToolHandlerClass,
      inputs  : { offset: new IntProperty(0) },
      outputs : {},
    };
  }
  override undoPre() {}
  override undo() {}
}

class Ctx {
  api!: DataAPI;
  toolstack!: ToolStack<ContextLike>;
  state = {};
  screen = document.body;
  toLocked() {
    return this;
  }
  get last_tool() {
    return this.toolstack.headOp;
  }
}

/** The names of the inputs a panel was asked to show. */
class ShownPanel extends LastToolPanel {
  shown: string[] = [];
  override buildTool(...[ctx, tool, panel]: Parameters<LastToolPanel["buildTool"]>) {
    const paths: string[] = [];
    const prop = vi.spyOn(panel, "prop").mockImplementation((path) => {
      paths.push(String(path).replace("last_tool.", ""));
      return undefined;
    });
    super.buildTool(ctx, tool, panel);
    prop.mockRestore();
    this.shown = paths;
  }
  static override define() {
    return { tagname: "shown-last-tool-panel-x" };
  }
}
UIBase.internalRegister(ShownPanel);

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
  // the panel's header draws an icon, and no icon sheet is loaded here
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ??= document.createElement("img");
  }
});

test.each([true, false])("the inputs shown after a gesture, cancelled %s", async (cancelled) => {
  const ctx = new Ctx();
  const api = new DataAPI();
  const root = api.mapStruct(Ctx);
  api.rootContextStruct = root;
  buildToolSysAPI(api, false);
  ctx.api = api;
  ctx.toolstack = new ToolStack(ctx as never);

  const drag = new DragOp();
  const macro = new ToolMacro().add(new SetOp()).add(drag);
  await ctx.toolstack.execTool(ctx as never, macro);
  const { done } = ctx.toolstack.gestureOf(macro)!;

  const panel = UIBase.constructElement("shown-last-tool-panel-x", ctx as never) as ShownPanel;
  panel.update();
  expect(panel.shown).toEqual(["size", "offset"]);

  ctx.toolstack.gestureOf(drag)!.end(cancelled);
  await done;
  panel.update();
  expect(panel.shown).toEqual(cancelled ? ["size"] : ["size", "offset"]);
});
