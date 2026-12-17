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
