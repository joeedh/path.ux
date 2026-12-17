import { type Page } from "@playwright/test";

/** One tab as its bar laid it out, in CSS pixels relative to the bar's canvas. */
export interface TabRect {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The close-X hit box, when the tab has one. */
  close?: { x: number; y: number; w: number; h: number };
}

/** A tab bar's tabs, with the bar named by its tabs' names in order. */
export interface TabBarRects {
  bar: string;
  tabs: TabRect[];
}

/**
 * Reads every drawn tab bar's layout from the widget itself (`TabItem.pos` and `size`, in device
 * pixels), not from the canvas pixels, so the numbers do not depend on how the bar paints.
 */
export function tabBarRects(page: Page): Promise<TabBarRects[]> {
  return page.evaluate(() => {
    const all = (root: ParentNode): Element[] =>
      Array.from(root.querySelectorAll("*")).flatMap((el) => [
        el,
        ...(el.shadowRoot ? all(el.shadowRoot) : []),
      ]);
    type Box = { x: number; y: number; w: number; h: number };
    type Tab = { name: string; pos: number[]; size: number[]; closeRect?: Box };
    type Bar = Element & { tabs: Tab[]; getDPI(): number; canvas: HTMLCanvasElement };
    const round = (n: number) => Math.round(n * 100) / 100;
    return all(document)
      .filter((el) => el.tagName === "TABBAR-X")
      .map((el) => el as Bar)
      .filter((bar) => bar.canvas.getBoundingClientRect().width > 0)
      .map((bar) => {
        const dpi = bar.getDPI();
        const tabs = bar.tabs.map((tab) => {
          const c = tab.closeRect;
          return {
            name: tab.name,
            x   : round(tab.pos[0] / dpi),
            y   : round(tab.pos[1] / dpi),
            w   : round(tab.size[0] / dpi),
            h   : round(tab.size[1] / dpi),
            ...(c
              ? {
                  close: {
                    x: round(c.x / dpi),
                    y: round(c.y / dpi),
                    w: round(c.w / dpi),
                    h: round(c.h / dpi),
                  },
                }
              : {}),
          };
        });
        return { bar: tabs.map((t) => t.name).join(","), tabs };
      })
      .sort((a, b) => (a.bar < b.bar ? -1 : a.bar > b.bar ? 1 : 0));
  });
}

/** The tab rectangles as lines for a kept view: bar | tab | x y w h. */
export function tabRectLines(bars: readonly TabBarRects[]): string[] {
  return bars.flatMap(({ bar, tabs }) =>
    tabs.map((t) => {
      const close = t.close ? ` | close ${t.close.x} ${t.close.y} ${t.close.w} ${t.close.h}` : "";
      return `${bar} | ${t.name} | ${t.x} ${t.y} ${t.w} ${t.h}${close}`;
    })
  );
}
