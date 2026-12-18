// Where a slider panel goes. Pure numbers, so it is tested without layout

/** A rectangle in CSS pixels, relative to the layout viewport. */
export interface PlaceRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where `placePanel` put the panel, and which rule placed it. */
export interface PanelPlace {
  left: number;
  top: number;
  width: number;
  where: "below" | "above" | "pinned";
}

/** The part of the page a person can see: the visual viewport, else the window. */
export function visibleRect(): PlaceRect {
  const view = window.visualViewport;
  if (view) {
    return { left: view.offsetLeft, top: view.offsetTop, width: view.width, height: view.height };
  }
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

/** The panel's width: `maxWidth`, or the visible width less `edge` a side when that is less. */
export function panelWidth(view: PlaceRect, maxWidth: number, edge: number): number {
  return Math.max(Math.min(maxWidth, view.width - edge * 2), 0);
}

/**
 * Places a panel `height` high next to `anchor`: below it with `gap` between when it fits above
 * the visible bottom less `edge`, else above it when it fits, else pinned `edge` above the
 * visible bottom. Across, it is centred on the anchor and kept `edge` inside both sides.
 * `pinned` forces the last rule, which the typing layout uses to sit on the keyboard.
 */
export function placePanel(
  anchor: PlaceRect,
  height: number,
  view: PlaceRect,
  opts: { maxWidth: number; gap: number; edge: number; pinned?: boolean }
): PanelPlace {
  const { gap, edge } = opts;
  const width = panelWidth(view, opts.maxWidth, edge);

  const centre = anchor.left + anchor.width / 2;
  const minLeft = view.left + edge;
  const maxLeft = view.left + view.width - edge - width;
  const left = Math.max(Math.min(centre - width / 2, maxLeft), minLeft);

  const bottomLimit = view.top + view.height - edge;
  const pinnedTop = Math.max(bottomLimit - height, view.top + edge);
  if (opts.pinned) {
    return { left, top: pinnedTop, width, where: "pinned" };
  }

  const below = anchor.top + anchor.height + gap;
  if (below + height <= bottomLimit) {
    return { left, top: below, width, where: "below" };
  }

  const above = anchor.top - gap - height;
  if (above >= view.top + edge) {
    return { left, top: above, width, where: "above" };
  }

  return { left, top: pinnedTop, width, where: "pinned" };
}
