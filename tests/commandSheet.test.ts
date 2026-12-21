import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolOp, type CanRunResult } from "../scripts/path-controller/toolsys/toolop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import { getMeta, StdUXMeta } from "../scripts/core/base/ui_meta_tags";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import { Menu } from "../scripts/menu/menu";
import { CommandSheet } from "../scripts/menu/command_sheet";
import type { CommandRow } from "../scripts/menu/command_row";
import type { IContextBase } from "../scripts/core/context_base";
import "../scripts/pathux";

// The command sheet: rows read from menu templates, the reason under a refused one, search, pins

const model = { may: false, late: undefined as Promise<CanRunResult> | undefined };

class ExportTool extends ToolOp {
  static tooldef() {
    return {
      uiname     : "Export PNG",
      toolpath   : "sheet.export",
      description: "Write the picture as an image",
      inputs     : {},
    };
  }
}

class CutTool extends ToolOp {
  static tooldef() {
    return { uiname: "Cut", toolpath: "sheet.cut", inputs: {} };
  }
  static canRun(): CanRunResult {
    return model.may ? true : { reason: "Select a shape first" };
  }
}

class PasteTool extends ToolOp {
  static tooldef() {
    return { uiname: "Paste", toolpath: "sheet.paste", inputs: {} };
  }
  static canRun(): CanRunResult | Promise<CanRunResult> {
    return model.late ?? true;
  }
}

beforeAll(() => {
  // no icon sheet loads here, so each gets a stand-in image
  for (const sheet of (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets) {
    sheet.image ||= { src: "" };
  }
});

beforeEach(() => {
  model.may = false;
  model.late = undefined;
  document.body.replaceChildren();
});

function makeSheet(setup?: (sheet: CommandSheet) => void) {
  const registry = new ToolRegistry(undefined, "command_sheet_registry");
  for (const cls of [ExportTool, CutTool, PasteTool]) {
    registry.register(cls as never);
  }
  const api = new DataAPI();
  api.registries = [...api.registries, registry];
  const ran: string[] = [];
  api.execTool = ((_ctx: unknown, path: string) => {
    ran.push(path);
    return Promise.resolve();
  }) as unknown as typeof api.execTool;
  const ctx = { api, screen: { sareas: [] } } as unknown as IContextBase;

  const sheet = UIBase.createElement("command-sheet-x") as unknown as CommandSheet;
  setup?.(sheet);
  sheet.ctx = ctx;
  document.body.appendChild(sheet as unknown as Node);
  sheet.setGroups([
    { name: "File", rows: ["sheet.export()"] },
    { name: "Edit", rows: ["sheet.cut()|Cut Shapes::Ctrl+X", Menu.SEP, "sheet.paste()"] },
  ]);
  sheet.checkInit();
  // twice, since a canRun's answer lands after the row's own update
  const update = () => {
    sheet.flushUpdate();
    sheet.flushUpdate();
  };
  update();
  return { sheet, ran, update };
}

const rowsOf = (sheet: CommandSheet) =>
  [
    ...sheet.shadow.querySelectorAll("[data-command-group] command-row-x"),
  ] as unknown as CommandRow[];
const pillsOf = (sheet: CommandSheet) =>
  [...sheet.shadow.querySelectorAll("command-row-x")].filter(
    (row) => (row as unknown as CommandRow).pill
  ) as unknown as CommandRow[];
const shown = (sheet: CommandSheet) =>
  rowsOf(sheet)
    .filter((row) => row.style.display !== "none")
    .map((row) => row.row!.label);
const text = (row: CommandRow) => row.shadow.querySelector("div")!.textContent;
const click = (row: CommandRow) => row.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("the rows", () => {
  test("each toolpath row is a command with its label and its meta tag, under its group", () => {
    const { sheet } = makeSheet();
    const rows = rowsOf(sheet);
    expect(rows.map((row) => row.row!.label)).toEqual(["Export PNG", "Cut Shapes", "Paste"]);
    expect(rows.map((row) => getMeta(row as never, StdUXMeta)!.tools[0].toolPath)).toEqual([
      "sheet.export()",
      "sheet.cut()",
      "sheet.paste()",
    ]);
    // a phone has no keys to press
    expect(sheet.shadow.textContent).not.toContain("Ctrl+X");
    expect(text(rows[1])).not.toContain("Ctrl+X");
  });

  test("a press runs the bare toolpath, after an event that can stop it", () => {
    const { sheet, ran } = makeSheet();
    const seen: string[] = [];
    const listen = (e: Event) => {
      seen.push((e as CustomEvent<{ toolpath: string }>).detail.toolpath);
      expect(ran).toEqual([]);
    };
    sheet.addEventListener("commandrun", listen);
    click(rowsOf(sheet)[0]);
    expect(seen).toEqual(["sheet.export()"]);
    expect(ran).toEqual(["sheet.export()"]);

    sheet.removeEventListener("commandrun", listen);
    sheet.addEventListener("commandrun", (e) => e.preventDefault());
    click(rowsOf(sheet)[2]);
    expect(ran).toEqual(["sheet.export()"]);
  });

  test("a refused row shows its reason as a sentence and runs nothing, until it may", () => {
    const { sheet, ran, update } = makeSheet((s) => (s.describe = () => ({ note: "A note" })));
    const cut = rowsOf(sheet)[1];
    expect(cut.disabled).toBe(true);
    expect(text(cut)).toContain("Select a shape first.");
    expect(text(cut)).not.toContain("A note");
    click(cut);
    expect(ran).toEqual([]);

    model.may = true;
    update();
    expect(text(cut)).toContain("A note");
    click(cut);
    expect(ran).toEqual(["sheet.cut()"]);
  });

  test("an answer that comes later settles the row", async () => {
    let answer = (_: CanRunResult) => {};
    model.late = new Promise((accept) => (answer = accept));
    const { sheet, update } = makeSheet();
    const paste = rowsOf(sheet)[2];
    expect(paste.disabled).toBe(true);
    answer({ reason: "The clipboard holds no shapes." });
    // how many steps the answer takes to land depends on whether tool tracking is on
    await vi.waitFor(() => {
      update();
      expect(text(paste)).toContain("The clipboard holds no shapes.");
    });
  });

  test("an entry that names no command is left out with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { sheet } = makeSheet();
    sheet.setGroups([{ name: "Odd", rows: [{ name: "Custom", callback() {} }, "sheet.gone()"] }]);
    expect(rowsOf(sheet)).toEqual([]);
    const ours = warn.mock.calls.filter(([message]) => String(message).startsWith("CommandSheet"));
    expect(ours.length).toBe(2);
    warn.mockRestore();
  });
});

describe("search", () => {
  test("looks in the name, the description and the note", () => {
    const { sheet } = makeSheet(
      (s) => (s.describe = (path) => (path === "sheet.paste()" ? { note: "From before" } : {}))
    );
    sheet.search("png");
    expect(shown(sheet)).toEqual(["Export PNG"]);
    sheet.search("Image  write");
    expect(shown(sheet)).toEqual(["Export PNG"]);
    sheet.search("before");
    expect(shown(sheet)).toEqual(["Paste"]);
    sheet.search("xyzzy");
    expect(shown(sheet)).toEqual([]);
    expect(sheet.shadow.textContent).toContain('No command matches "xyzzy".');
    sheet.search("");
    expect(shown(sheet)).toEqual(["Export PNG", "Cut Shapes", "Paste"]);
  });

  test("looks in the app's own help text for a command", () => {
    const { sheet } = makeSheet(
      (s) =>
        (s.describe = (path) =>
          path === "sheet.paste()" ? { description: "Put the clipboard's shapes here" } : {})
    );
    sheet.search("clipboard's");
    expect(shown(sheet)).toEqual(["Paste"]);
    const row = [...sheet.shadow.querySelectorAll("*")].find(
      (el) => (el as Partial<{ description: string }>).description?.startsWith("Put the") === true
    );
    expect(row).toBeDefined();
  });

  test("a hidden row stays hidden when its command's state changes", () => {
    const { sheet, update } = makeSheet();
    sheet.search("png");
    model.may = true;
    update();
    expect(shown(sheet)).toEqual(["Export PNG"]);
  });
});

describe("pins", () => {
  function pinned(paths: string[]) {
    return {
      list  : () => paths,
      toggle: (path: string) => {
        const at = paths.indexOf(path);
        if (at < 0) {
          paths.push(path);
        } else {
          paths.splice(at, 1);
        }
      },
    };
  }

  test("a star pins a row to the top, under the name that stands alone, and takes it off", () => {
    const paths: string[] = [];
    const { sheet, ran, update } = makeSheet((s) => {
      s.pins = pinned(paths);
      s.describe = () => ({ label: "Standing Alone" });
    });
    const star = rowsOf(sheet)[0].shadow.querySelector("button")!;
    expect(star.getAttribute("aria-pressed")).toBe("false");
    star.click();
    expect(paths).toEqual(["sheet.export()"]);
    expect(ran).toEqual([]);
    expect(star.getAttribute("aria-pressed")).toBe("true");
    update();
    expect(pillsOf(sheet).map((pill) => text(pill))).toEqual(["Standing Alone"]);
    click(pillsOf(sheet)[0]);
    expect(ran).toEqual(["sheet.export()"]);
    star.click();
    update();
    expect(pillsOf(sheet)).toEqual([]);
  });

  test("a short list has stars and no pinned commands on top", () => {
    const { sheet } = makeSheet((s) => {
      s.searchable = false;
      s.pins = pinned(["sheet.paste()"]);
    });
    expect(pillsOf(sheet)).toEqual([]);
    const star = rowsOf(sheet)[2].shadow.querySelector("button")!;
    expect(star.getAttribute("aria-pressed")).toBe("true");
  });

  test("a pin with no command in the list is left out", () => {
    const { sheet } = makeSheet((s) => (s.pins = pinned(["sheet.gone()", "sheet.paste()"])));
    expect(pillsOf(sheet).map((pill) => pill.row!.toolpath)).toEqual(["sheet.paste()"]);
  });
});
