import { afterEach, beforeAll, expect, test } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import { CSSFont } from "../scripts/core/cssfont";
import { theme } from "../scripts/core/ui_theme";
import type { ListBox } from "../scripts/widgets/ui_listbox";
import "../scripts/widgets/ui_listbox";

// A theme that darkens the active row can give its text a light font through ListActiveText;
// a theme without the key leaves the row's text as it was

const listTheme = theme as unknown as { listbox: Record<string, unknown> };
const red = new CSSFont({ size: 12, color: "rgba(255, 0, 0, 1)" });

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

afterEach(() => {
  delete listTheme.listbox.ListActiveText;
  delete listTheme.listbox.ListItemText;
  delete listTheme.listbox.overflow;
  listTheme.listbox.width = 110;
});

function makeList() {
  const list = UIBase.createElement("listbox-x") as ListBox;
  document.body.appendChild(list);
  const a = list.addItem("A", 1);
  const b = list.addItem("B", 2);
  return { list, a, b };
}

test("without ListActiveText the active item keeps the label font", () => {
  const { list, a } = makeList();
  const before = a.textLabel!.font;

  list.setActive(a);

  expect(a.textLabel!.font).toBe(before);
});

test("with ListActiveText the active item takes it, and gives it back when deselected", () => {
  listTheme.listbox.ListActiveText = red;
  const { list, a, b } = makeList();
  const plain = a.textLabel!.font;

  list.setActive(a);
  expect((a.textLabel!.font as CSSFont).color).toBe(red.color);
  expect(b.textLabel!.font).toBe(plain);

  list.setActive(b);
  expect((b.textLabel!.font as CSSFont).color).toBe(red.color);
  expect((a.textLabel!.font as CSSFont).color).toBe((plain as CSSFont).color);
});

test("with ListItemText the other items take it, and the active one takes ListActiveText", () => {
  const blue = new CSSFont({ size: 15, color: "rgba(0, 0, 255, 1)" });
  listTheme.listbox.ListActiveText = red;
  listTheme.listbox.ListItemText = blue;
  const { list, a, b } = makeList();
  list.setActive(a);
  expect((a.textLabel!.font as CSSFont).color).toBe(red.color);
  expect((b.textLabel!.font as CSSFont).color).toBe(blue.color);

  list.setActive(b);
  expect((a.textLabel!.font as CSSFont).color).toBe(blue.color);
});

test("the list scrolls on both axes unless the theme's overflow says otherwise", () => {
  const plain = UIBase.createElement("listbox-x") as ListBox;
  plain.init();
  expect(plain.style.overflow).toBe("scroll");

  listTheme.listbox.overflow = "auto";
  const themed = UIBase.createElement("listbox-x") as ListBox;
  themed.init();
  expect(themed.style.overflow).toBe("auto");
});

test("a theme width in pixels or as a CSS length sizes the list", () => {
  const fixed = UIBase.createElement("listbox-x") as ListBox;
  fixed.init();
  expect(fixed.style.width).toBe("110px");

  listTheme.listbox.width = "100%";
  const filling = UIBase.createElement("listbox-x") as ListBox;
  filling.init();
  expect(filling.style.width).toBe("100%");
});

test("a theme size given as a bare number in a string is pixels", () => {
  listTheme.listbox.width = "200";
  const list = UIBase.createElement("listbox-x") as ListBox;
  list.init();
  expect(list.style.width).toBe("200px");
});

test("a resize starts from the size the list has, less a content-box list's padding and border", () => {
  listTheme.listbox.width = "50%";
  const list = UIBase.createElement("listbox-x") as ListBox;
  list.init();
  list.resizeAxes = "xy";
  // computed styles are only computed for an element in the document
  document.body.appendChild(list);
  list.style.boxSizing = "content-box";
  list.style.padding = "5px";
  list.style.border = "2px solid black";
  list.style.height = "auto";
  // the border box: 200 by 100 inside, with 7 on each side
  list.getBoundingClientRect = () => ({ width: 214, height: 114 }) as DOMRect;

  let drag: { on_pointermove(e: { x: number; y: number }): void } | undefined;
  list.pushModal = ((handlers: typeof drag) => {
    drag = handlers;
  }) as unknown as typeof list.pushModal;
  const start = { x: 10, y: 10, preventDefault() {}, stopPropagation() {} };
  (list as unknown as { _startResize(e: unknown): void })._startResize(start);

  // a move of nothing leaves the list the size it was
  drag!.on_pointermove({ x: 10, y: 10 });
  expect(list.style.width).toBe("200px");
  expect(list.style.height).toBe("100px");
});
