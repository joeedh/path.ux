import { afterEach, beforeAll, expect, test, vi } from "vitest";

import "../scripts/pathux";
import { UIBase, iconmanager } from "../scripts/core/ui_base";
import { theme, type ThemeRecord } from "../scripts/core/ui_theme";
import type { TabBar } from "../scripts/widgets/ui_tabs";

// The tab bar reads its theme as the `tabs` record says: each key it reads is in the record, a
// change to any of them lays the bar out again, and a flag set to "false" is off

beforeAll(() => {
  // happy-dom has no 2d canvas
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
});

const tabs = () => theme.tabs as ThemeRecord;
const held: Record<string, unknown> = {};

/** Sets a `tabs` theme key for one test. */
function setTabKey(key: string, value: unknown) {
  if (!(key in held)) {
    held[key] = tabs()[key];
  }
  tabs()[key] = value as ThemeRecord[string];
}

afterEach(() => {
  for (const [key, value] of Object.entries(held)) {
    tabs()[key] = value as ThemeRecord[string];
    delete held[key];
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function makeBar() {
  const bar = UIBase.createElement("tabbar-x") as TabBar;
  bar.setAttribute("bar_pos", "top");
  document.body.appendChild(bar);
  bar.addTab("One", "one");
  bar.addTab("Two", "two");
  bar._layout();
  return bar;
}

test("the keys the bar reads are in the tabs record", () => {
  for (const key of ["iconPaddingRight", "overflow", "overflowY"]) {
    expect(tabs()[key], key).toBeDefined();
  }
});

test("a TabPadding change lays the bar out again", () => {
  const bar = makeBar();
  bar.updateStyle();
  const before = bar.tabs[0].size[1];

  setTabKey("TabPadding", 10);
  bar.updateStyle();
  expect(bar.tabs[0].size[1]).toBe(before + 10);
});

test("focus-on-tab-click set to the string false leaves the focus where it was", () => {
  const bar = makeBar();
  const two = bar.tabs[1];
  const focus = vi.spyOn(two, "focus");

  setTabKey("focus-on-tab-click", "false");
  bar.setActive(two);
  expect(focus).not.toHaveBeenCalled();
});

test("focus-on-tab-click set to true focuses the clicked tab", () => {
  const bar = makeBar();
  const two = bar.tabs[1];
  const focus = vi.spyOn(two, "focus");

  setTabKey("focus-on-tab-click", "true");
  bar.setActive(two);
  expect(focus).toHaveBeenCalled();
});

test("an icon tab is drawn iconPaddingRight from its left, read from the tabs record", () => {
  const bar = UIBase.createElement("tabbar-x") as TabBar;
  bar.setAttribute("bar_pos", "top");
  document.body.appendChild(bar);
  bar.addTab("One", "one");
  bar.addIconTab(1, "icon", "An icon");
  const draw = vi.spyOn(iconmanager, "canvasDraw").mockImplementation(() => undefined);

  setTabKey("iconPaddingRight", 9);
  bar._redraw();
  const icon = bar.tabs[1];
  const call = draw.mock.calls.find((args) => args[3] === 1);
  expect(call?.[4]).toBe(icon.pos[0] + 9);
});

test("the touch keys' defaults lay the tabs out as before, with nothing centred", () => {
  const bar = makeBar();
  const [one] = bar.tabs;
  // 4 px of side padding plus a quarter of the text size, on each side of a 10 px label
  const tsize = bar._getFont().size * bar.getDPI();
  expect(one.size[0]).toBe(10 + 2 * (4 * bar.getDPI() + Math.ceil(tsize * 0.25)));
  expect(bar._centred).toBe(false);
});

test("TabMinHeight raises a tab above its text, and centres its label", () => {
  setTabKey("TabMinHeight", 44);
  const bar = makeBar();
  expect(bar.tabs[0].size[1]).toBe(44 * bar.getDPI());
  expect(bar._centred).toBe(true);
});

test("a TabMinHeight below the text's own height changes nothing", () => {
  const natural = makeBar().tabs[0].size[1];
  setTabKey("TabMinHeight", 1);
  const bar = makeBar();
  expect(bar.tabs[0].size[1]).toBe(natural);
  expect(bar._centred).toBe(false);
});

test("TabSidePadding widens each side of a tab", () => {
  const narrow = makeBar().tabs[0].size[0];
  setTabKey("TabSidePadding", 14);
  const bar = makeBar();
  expect(bar.tabs[0].size[0]).toBe(narrow + 2 * 10 * bar.getDPI());
});

test("TabCloseHitPadding grows the close-X hit box past the icon, within its tab", () => {
  const bar = makeBar();
  const tab = bar.tabs[0];
  tab.closable = true;
  bar._layout();
  const c = tab.closeRect!;
  // above the X, and still inside its own tab
  const outside = [c.x + c.w / 2, c.y - 2] as const;
  expect(outside[1]).toBeGreaterThan(tab.pos[1]);
  expect(bar._findCloseHit(...outside)).toBeUndefined();

  setTabKey("TabCloseHitPadding", 8);
  expect(bar._findCloseHit(...outside)).toBe(tab);
});

test("a press on the left edge of the tab after a closable one opens it", () => {
  const bar = makeBar();
  vi.spyOn(bar, "_startMove").mockImplementation(() => undefined);
  const [one, two] = bar.tabs;
  one.closable = true;
  setTabKey("TabCloseHitPadding", 14);
  bar._layout();
  const closed = vi.fn();
  one.addEventListener("tabclose", closed);

  const dpi = bar.getDPI();
  const at = { x: (two.pos[0] + 2) / dpi, y: (two.pos[1] + two.size[1] / 2) / dpi };
  expect(bar._findCloseHit(at.x * dpi, at.y * dpi)).toBeUndefined();
  bar.canvas.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 1, clientX: at.x, clientY: at.y, button: 0 })
  );

  expect(closed).not.toHaveBeenCalled();
  expect(bar.tabs.active).toBe(two);
});

test("the stroke width is in CSS pixels, scaled to the canvas's device pixels", () => {
  setTabKey("TabStrokeWidth", 2);
  const bar = makeBar();
  vi.spyOn(bar, "getDPI").mockReturnValue(1.25);
  const widths: number[] = [];
  bar.g = new Proxy(bar.g, {
    get: (t, key) => Reflect.get(t, key),
    set: (_t, key, value) => {
      if (key === "lineWidth") {
        widths.push(value as number);
      }
      return true;
    },
  });
  bar._redraw();
  expect(widths[0]).toBe(2.5);
});
