import { beforeAll, test, expect } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import type { TabBar } from "../scripts/widgets/ui_tabs";
import "../scripts/widgets/ui_tabs";

// The hover highlight follows the pointer: it moves between tabs, and clears when the pointer
// is over no tab or leaves the bar, so a tab hovered once does not stay lit

beforeAll(() => {
  //happy-dom has no 2d canvas, and the bar redraws on every highlight change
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

function makeBar() {
  const bar = UIBase.createElement("tabbar-x") as TabBar;
  bar.setAttribute("bar_pos", "top");
  document.body.appendChild(bar);
  bar.addTab("One", "one");
  bar.addTab("Two", "two");

  bar._layout();
  const [one, two] = bar.tabs;

  /** A point in the middle of `tab`, in the bar's canvas coordinates. */
  const at = (tab: typeof one): [number, number] => [
    tab.pos[0] + tab.size[0] / 2,
    tab.pos[1] + tab.size[1] / 2,
  ];
  // past the end of the last tab
  const empty: [number, number] = [two.pos[0] + two.size[0] + 500, at(two)[1]];

  return { bar, one, two, at, empty };
}

const move = new PointerEvent("pointermove");

test("the highlight moves to the tab under the pointer", () => {
  const { bar, one, two, at } = makeBar();

  bar._doelement(move, ...at(one));
  expect(bar.tabs.highlight).toBe(one);

  bar._doelement(move, ...at(two));
  expect(bar.tabs.highlight).toBe(two);
});

test("the highlight clears over empty bar space", () => {
  const { bar, one, at, empty } = makeBar();

  bar._doelement(move, ...at(one));
  bar._doelement(move, ...empty);
  expect(bar.tabs.highlight).toBeUndefined();
});

test("the highlight clears when the pointer leaves the bar", () => {
  const { bar, one, at } = makeBar();

  bar._doelement(move, ...at(one));
  expect(bar.tabs.highlight).toBe(one);

  bar.canvas.dispatchEvent(new PointerEvent("pointerleave"));
  expect(bar.tabs.highlight).toBeUndefined();
});
