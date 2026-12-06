import { beforeAll, describe, expect, test } from "vitest";

import "../../scripts/core/ui_containers";
import "../../scripts/widgets/ui_widgets";
import { Menu } from "../../scripts/menu/menu";
import type { MenuTemplate } from "../../scripts/menu/menu_types";
import { menuRows, type RowLookup } from "../../scripts/uxadapter/menus";

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

const names: Record<string, string> = {
  "layer.move": "Move Layer",
  "app.undo"  : "Undo",
  "layer.add" : "New Layer",
};

const lookup: RowLookup = {
  name  : (command) => names[command.replace(/\(.*$/, "")],
  hotkey: (command) => (command === "app.undo()" ? "Ctrl+Z" : undefined),
};

describe("the rows of a menu template", () => {
  test("a toolpath row gives its command, label and hotkey text", () => {
    const menu = menuRows(
      "Layer",
      [
        "layer.move(dir=1)",
        "layer.move(dir=-1)|Down",
        Menu.SEP,
        "layer.add(type='RASTER')|New Raster Layer::Ctrl+Shift+N",
        "app.undo()",
      ],
      lookup
    );
    expect(menu.unreadable).toEqual([]);
    expect(menu.rows).toEqual([
      { written: "layer.move(dir=1)", command: "layer.move(dir=1)", label: "Move Layer" },
      { written: "layer.move(dir=-1)|Down", command: "layer.move(dir=-1)", label: "Down" },
      {
        written: "layer.add(type='RASTER')|New Raster Layer::Ctrl+Shift+N",
        command: "layer.add(type='RASTER')",
        label  : "New Raster Layer",
        hotkey : "Ctrl+Shift+N",
      },
      { written: "app.undo()", command: "app.undo()", label: "Undo", hotkey: "Ctrl+Z" },
    ]);
  });

  test("a row that is code is reported and gives no command", () => {
    const template = [
      "app.undo()",
      (dom: HTMLElement) => dom,
      ["Custom", () => {}],
      { name: "Object entry", callback: () => {} },
    ] as unknown as MenuTemplate;
    const menu = menuRows("Edit", template, lookup);

    expect(menu.rows.map((row) => row.command)).toEqual(["app.undo()"]);
    expect(menu.unreadable).toEqual([
      "row 2: a function that builds its row when the menu opens",
      'row 3: the custom entry "Custom", which runs a callback and names no command',
      'row 4: the custom entry "Object entry", which runs a callback and names no command',
    ]);
  });

  test("a template written as a function cannot be read without running it", () => {
    const menu = menuRows("File", () => ["app.undo()"], lookup);
    expect(menu.rows).toEqual([]);
    expect(menu.unreadable).toEqual(["the template is a function, run when the menu opens"]);
  });

  test("a menu with no template is reported", () => {
    expect(menuRows("View", undefined, lookup).unreadable).toEqual(["the menu holds no template"]);
  });
});
