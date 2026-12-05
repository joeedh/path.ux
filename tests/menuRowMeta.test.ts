import { beforeAll, describe, expect, test } from "vitest";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_widgets";
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import type { CanRunResult } from "../scripts/path-controller/toolsys/toolop";
import { createMenu } from "../scripts/menu/menu_ops";
import type { IContextBase } from "../scripts/core/context_base";
import { getMeta, StdUXMeta } from "../scripts/core/base/ui_meta_tags";

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;

  // labels are measured on a 2d context, which happy-dom does not implement
  HTMLCanvasElement.prototype.getContext = function () {
    return { font: "", measureText: (text: string) => ({ width: text.length * 7 }) };
  } as unknown as HTMLCanvasElement["getContext"];
});

/** A ctx whose one tool answers `canRun` with `answer`. */
function makeCtx(answer: CanRunResult): IContextBase {
  class Tool extends ToolOp {
    static override canRun() {
      return answer;
    }
  }

  return {
    api: {
      getToolDef       : (path: string) => ({ uiname: path, toolpath: path, icon: undefined }),
      getToolPathHotkey: () => undefined,
      parseToolPath    : () => Tool,
      createTool       : () => new Tool(),
      execTool         : () => Promise.resolve(),
    },
  } as unknown as IContextBase;
}

describe("the meta record of a tool-path menu row", () => {
  test("a row that refuses reads as disabled, with its reason", () => {
    const menu = createMenu(makeCtx({ reason: "no document is open" }), "", ["test.doThing"]);
    const tag = getMeta(menu.items[0], StdUXMeta)!;

    expect(tag.enabled).toBe(false);
    expect(tag.refusal?.reason).toBe("no document is open");
  });

  test("a row that allows reads as enabled, with no refusal", () => {
    const menu = createMenu(makeCtx(true), "", ["test.doThing"]);
    const tag = getMeta(menu.items[0], StdUXMeta)!;

    expect(tag.enabled).toBe(true);
    expect(tag.refusal).toBeUndefined();
  });

  test("the record follows the menu's own calls", () => {
    const menu = createMenu(makeCtx(true), "", ["test.doThing"]);
    const row = menu.items[0];
    const tag = getMeta(row, StdUXMeta)!;

    menu.setItemDisabled(row._id, "busy");
    expect(tag.enabled).toBe(false);
    expect(tag.refusal?.reason).toBe("busy");

    menu.setItemEnabled(row._id);
    expect(tag.enabled).toBe(true);
    expect(tag.refusal).toBeUndefined();
  });

  test("a write through the record repaints the row", () => {
    const menu = createMenu(makeCtx(true), "", ["test.doThing"]);
    const row = menu.items[0];
    const tag = getMeta(row, StdUXMeta)!;

    tag.enabled = false;
    tag.refusal = { reason: "read only" };

    expect(menu.isItemDisabled(row._id)).toBe(true);
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.title).toBe("read only");
  });
});
