import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import type { TabBar } from "../scripts/widgets/ui_tabs";
import "../scripts/widgets/ui_tabs";
import { LONG_PRESS_MS } from "../scripts/widgets/tabs/touch";

// One finger on a tab bar (D6): moving scrolls the bar, a tap opens a tab, and only a long
// press starts dragging one; a mouse still opens and drags on the press

beforeAll(() => {
  // happy-dom has no 2d canvas
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 40 }) : () => undefined),
        set: () => true,
      }
    );
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function makeBar() {
  const bar = UIBase.createElement("tabbar-x") as TabBar;
  bar.setAttribute("bar_pos", "top");
  document.body.appendChild(bar);
  for (const name of ["One", "Two", "Three", "Four"]) {
    bar.addTab(name, name.toLowerCase());
  }
  bar._layout();
  const startMove = vi.spyOn(bar, "_startMove").mockImplementation(() => undefined);
  return { bar, startMove };
}

/** The centre of a tab in CSS pixels, which is client space for a canvas at the origin. */
function centre(bar: TabBar, i: number): [number, number] {
  const tab = bar.tabs[i];
  const dpi = bar.getDPI();
  return [(tab.pos[0] + tab.size[0] / 2) / dpi, (tab.pos[1] + tab.size[1] / 2) / dpi];
}

function pointer(
  bar: TabBar,
  type: string,
  [x, y]: [number, number],
  pointerType = "touch"
): PointerEvent {
  const e = new PointerEvent(type, {
    pointerId: 7,
    isPrimary: true,
    pointerType,
    clientX: x,
    clientY: y,
    button : 0,
  });
  bar.canvas.dispatchEvent(e);
  return e;
}

test("a tap opens the tab without starting a drag", () => {
  const { bar, startMove } = makeBar();
  const at = centre(bar, 1);

  pointer(bar, "pointerdown", at);
  expect(bar.tabs.active).toBe(bar.tabs[0]);
  pointer(bar, "pointerup", at);

  expect(bar.tabs.active).toBe(bar.tabs[1]);
  expect(startMove).not.toHaveBeenCalled();
});

test("a finger that moves scrolls a bar that overflows, and opens nothing", () => {
  const { bar, startMove } = makeBar();
  bar.maxExtent = 60;
  bar._layout();
  expect(bar.maxScroll).toBeGreaterThan(0);

  const [x, y] = centre(bar, 0);
  pointer(bar, "pointerdown", [x, y]);
  pointer(bar, "pointermove", [x - 30, y]);
  expect(bar.scrollPos).toBe(30 * bar.getDPI());

  pointer(bar, "pointerup", [x - 30, y]);
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);
  expect(bar.tabs.active).toBe(bar.tabs[0]);
  expect(startMove).not.toHaveBeenCalled();
});

test("a finger held still starts dragging the tab under it", () => {
  const { bar, startMove } = makeBar();

  pointer(bar, "pointerdown", centre(bar, 2));
  vi.advanceTimersByTime(LONG_PRESS_MS - 1);
  expect(startMove).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1);
  expect(startMove).toHaveBeenCalledTimes(1);
  expect(startMove.mock.calls[0][0]).toBe(bar.tabs[2]);
  expect(bar.tabs.active).toBe(bar.tabs[2]);
});

test("a cancelled finger does nothing", () => {
  const { bar, startMove } = makeBar();

  pointer(bar, "pointerdown", centre(bar, 2));
  pointer(bar, "pointercancel", centre(bar, 2));
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);

  expect(startMove).not.toHaveBeenCalled();
  expect(bar.tabs.active).toBe(bar.tabs[0]);
});

test("a mouse press still opens the tab and starts its drag at once", () => {
  const { bar, startMove } = makeBar();

  pointer(bar, "pointerdown", centre(bar, 1), "mouse");

  expect(bar.tabs.active).toBe(bar.tabs[1]);
  expect(startMove).toHaveBeenCalledTimes(1);
});

/** A bar whose `_startMove` is the real one, so a drag that starts leaves `bar.tool` set. */
function makeRealBar() {
  const bar = UIBase.createElement("tabbar-x") as TabBar;
  bar.setAttribute("bar_pos", "top");
  document.body.appendChild(bar);
  for (const name of ["One", "Two", "Three"]) {
    bar.addTab(name, name.toLowerCase());
  }
  bar._layout();
  return bar;
}

function touchDown(target: EventTarget, pointerId: number, [x, y]: [number, number]) {
  target.dispatchEvent(
    new PointerEvent("pointerdown", {
      pointerId,
      isPrimary  : pointerId === 7,
      pointerType: "touch",
      clientX    : x,
      clientY    : y,
      button     : 0,
      bubbles    : true,
    })
  );
}

test("a second finger on the bar before the long press starts no drag", () => {
  const bar = makeRealBar();

  touchDown(bar.canvas, 7, centre(bar, 1));
  touchDown(bar.canvas, 8, centre(bar, 2));
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);

  expect(bar.tool).toBeUndefined();
  expect(bar._touchGesture).toBeUndefined();
});

test("a second finger off the bar while the first is held starts no drag", () => {
  const bar = makeRealBar();

  touchDown(bar.canvas, 7, centre(bar, 1));
  touchDown(document.body, 8, [500, 500]);
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);

  expect(bar.tool).toBeUndefined();
  expect(bar._touchGesture).toBeUndefined();
});

test("removing the bar clears a pending long press", () => {
  const bar = makeRealBar();
  const doclick = vi.spyOn(bar, "_doclick");

  touchDown(bar.canvas, 7, centre(bar, 1));
  bar.remove();
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);

  expect(doclick).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

test("a bar hidden before the long press starts no drag", () => {
  const bar = makeRealBar();
  const doclick = vi.spyOn(bar, "_doclick");

  touchDown(bar.canvas, 7, centre(bar, 1));
  bar.style.display = "none";
  vi.advanceTimersByTime(LONG_PRESS_MS * 2);

  expect(doclick).not.toHaveBeenCalled();
});
