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
