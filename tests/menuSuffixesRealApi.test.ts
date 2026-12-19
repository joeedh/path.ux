import { beforeAll, describe, expect, test } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolOp, type CanRunResult } from "../scripts/path-controller/toolsys/toolop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import { KeyMap } from "../scripts/path-controller/util/simple_events";
import { ensureMeta, StdUXMeta } from "../scripts/core/base/ui_meta_tags";
import { createMenu } from "../scripts/menu/menu_ops";
import { readTemplateRow } from "../scripts/menu/template_row";
import type { IContextBase } from "../scripts/core/context_base";

// A menu row's `|Label` and `::Hotkey` suffixes, against a real DataAPI. Its getToolDef reads
// the suffixes itself, so a row looked right while its click, refusal and tag used the whole
// string

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;

  // addItemExtra measures its label on a 2d context, which happy-dom does not implement
  HTMLCanvasElement.prototype.getContext = function () {
    return { font: "", measureText: (text: string) => ({ width: text.length * 7 }) };
  } as unknown as HTMLCanvasElement["getContext"];
});

class MenuSuffixTool extends ToolOp {
  static tooldef() {
    return { uiname: "Suffix Tool", toolpath: "menu_suffix.run", inputs: {} };
  }
}

class MenuRefusedTool extends ToolOp {
  static tooldef() {
    return { uiname: "Refused Tool", toolpath: "menu_suffix.refused", inputs: {} };
  }

  static canRun(): CanRunResult {
    return { reason: "nothing to act on" };
  }
}

/** A context whose api is a real DataAPI resolving the two tools, with exec recorded. */
function makeCtx() {
  const registry = new ToolRegistry(undefined, "menu_suffix_registry");
  registry.register(MenuSuffixTool as never);
  registry.register(MenuRefusedTool as never);

  const api = new DataAPI();
  api.registries = [...api.registries, registry];

  const ran: string[] = [];
  api.execTool = ((_ctx: unknown, path: string) => {
    ran.push(path);
    return Promise.resolve();
  }) as unknown as typeof api.execTool;

  const ctx = { api, screen: { sareas: [], keymap: new KeyMap() } } as unknown as IContextBase;
  return { ctx, ran };
}

type Row = HTMLElement & { _id: number; _disabled?: boolean; hotkey?: string };

describe("menu row suffixes with a real DataAPI", () => {
  test("a row shows its label and key, runs the bare toolpath, and is tagged with it", () => {
    const { ctx, ran } = makeCtx();

    const menu = createMenu(ctx, "", ["menu_suffix.run()|Run It::Ctrl-K"]);
    const row = menu.items[0] as unknown as Row;

    expect(row.textContent).toContain("Run It");
    expect(row.hotkey).toBe("Ctrl-K");
    expect(ensureMeta(row, StdUXMeta).tools.map((t) => t.toolPath)).toEqual(["menu_suffix.run()"]);

    menu._onselect!(row._id);
    expect(ran).toEqual(["menu_suffix.run()"]);
  });

  test("a hotkey before the label is read as getToolDef reads it", () => {
    const { ctx } = makeCtx();

    const menu = createMenu(ctx, "", ["menu_suffix.run()::Alt-K|Run It"]);
    const row = menu.items[0] as unknown as Row;

    expect(row.textContent).toContain("Run It");
    expect(row.hotkey).toBe("Alt-K");
  });

  test("a row with suffixes is still asked whether its tool can run", () => {
    const { ctx } = makeCtx();

    const menu = createMenu(ctx, "", ["menu_suffix.refused()|Do It"]);
    const row = menu.items[0] as unknown as Row;

    expect(row._disabled).toBe(true);
    expect(row.title).toBe("nothing to act on");
  });
});

describe("readTemplateRow", () => {
  test("gives the toolpath without suffixes, with the texts the row writes", () => {
    const { ctx } = makeCtx();
    const row = readTemplateRow(ctx, "menu_suffix.run()|Run It::Ctrl-K");
    expect(row).toMatchObject({ toolpath: "menu_suffix.run()", label: "Run It", hotkey: "Ctrl-K" });
    expect(row.def.toolpath).toBe("menu_suffix.run");
  });

  test("a row that writes neither takes the tool's name and asks the lookup for a hotkey", () => {
    const { ctx } = makeCtx();
    const asked: string[] = [];
    const row = readTemplateRow(ctx, "menu_suffix.run()", (_ctx, toolpath) => {
      asked.push(toolpath);
      return "F5";
    });
    expect(row).toMatchObject({ label: "Suffix Tool", hotkey: "F5" });
    expect(asked).toEqual(["menu_suffix.run()"]);
    readTemplateRow(ctx, "menu_suffix.run()::Ctrl-K", () => {
      throw new Error("a written hotkey needs no lookup");
    });
  });

  test("a toolpath with no tool throws, which createMenu draws as an error row", () => {
    const { ctx } = makeCtx();
    expect(() => readTemplateRow(ctx, "menu_suffix.missing()|Nothing")).toThrow();
    const menu = createMenu(ctx, "", ["menu_suffix.missing()|Nothing"]);
    expect(menu.items[0].textContent).toContain("(tool path error)");
  });
});
