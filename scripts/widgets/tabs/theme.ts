// how the tab widget reads its theme and sizes its targets; internal, since tabs/bar.ts imports it and the barrel does not
// re-export it

/**
 * Reads a theme flag the way `movable-tabs` is read: a boolean or a number as itself, a string
 * by whether it says "true", and anything missing as `fallback`.
 */
export function themeFlag(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value === "boolean" || typeof value === "number") {
    return !!value;
  }
  return String(value).toLowerCase() === "true";
}

/** A tab as the close-X hit test sees it, in canvas pixels. */
export interface ClosableTab {
  pos: { readonly 0: number; readonly 1: number };
  size: { readonly 0: number; readonly 1: number };
  closeRect?: { x: number; y: number; w: number; h: number } | undefined;
}

/**
 * The tab whose close X is under a canvas point. The X's box grows by `pad` on each side, but
 * never past its own tab, so a press on the next tab's edge opens that tab rather than closing
 * this one.
 */
export function closeHitAt<T extends ClosableTab>(
  tabs: Iterable<T>,
  x: number,
  y: number,
  pad: number
): T | undefined {
  for (const tab of tabs) {
    const c = tab.closeRect;
    if (!c) {
      continue;
    }
    const left = Math.max(c.x - pad, tab.pos[0]);
    const right = Math.min(c.x + c.w + pad, tab.pos[0] + tab.size[0]);
    const top = Math.max(c.y - pad, tab.pos[1]);
    const bottom = Math.min(c.y + c.h + pad, tab.pos[1] + tab.size[1]);
    if (x >= left && x <= right && y >= top && y <= bottom) {
      return tab;
    }
  }
  return undefined;
}

/** The tabs record's touch keys; a change to any of them lays the bar out again. */
export const TOUCH_KEYS = [
  "TabMinHeight",
  "TabSidePadding",
  "TabStrokeWidth",
  "TabCloseHitPadding",
  "TabActiveText",
];
