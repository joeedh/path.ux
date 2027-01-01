import type { Container } from "../../core/ui";
import type { IContextBase } from "../../core/context_base";

let pinIds = 0;

/**
 * Sets an element's layout by !important rules in the enclosing shadow root. A container's deferred
 * init() applies theme defaults such as flex-grow inline, which would undo an inline style.
 */
function pin(el: HTMLElement, styles: Record<string, string>): void {
  // an attribute and no class, since Container.init() replaces the class attribute
  const key = `p${pinIds++}`;
  el.setAttribute("data-dockpin", key);

  let body = "";
  for (const k in styles) {
    body += `  ${k}: ${styles[k]} !important;\n`;
  }

  const tag = document.createElement("style");
  tag.textContent =
    `[data-dockpin="${key}"] {\n${body}}\n` +
    `[data-dockpin="${key}"][data-dock-hidden] { display: none !important; }\n`;

  const root = el.getRootNode();
  if (root instanceof ShadowRoot) {
    root.prepend(tag);
  } else if (el.parentNode) {
    el.parentNode.insertBefore(tag, el);
  }
}

/** Builds the four edge regions and the center between them inside `parent`. */
export function buildDockFrame<CTX extends IContextBase>(parent: Container<CTX>) {
  //the dock frame owns the editor's content area; percentage heights
  //below need the parent chain to resolve
  parent.style.setProperty("height", "100%", "important");
  parent.style.setProperty("width", "100%", "important");

  const outer = parent.col();

  outer.noMarginsOrPadding();
  pin(outer, {
    width            : "100%",
    height           : "100%",
    "justify-content": "flex-start",
    "align-items"    : "stretch",
  });

  const top = outer.row();

  const mid = outer.row();
  mid.noMarginsOrPadding();
  pin(mid, {
    "flex-grow"      : "1",
    "align-items"    : "stretch",
    "justify-content": "flex-start",
    width            : "100%",
    "min-height"     : "0",
  });

  const left = mid.col();
  const center = mid.col();
  const right = mid.col();
  const bottom = outer.row();

  center.noMarginsOrPadding();
  pin(center, {
    "flex-grow" : "1",
    "flex-basis": "0",
    "min-width" : "0",
  });

  for (const region of [left, right, top, bottom]) {
    region.noMarginsOrPadding();
    pin(region, {
      overflow         : "auto",
      display          : "flex",
      "flex-grow"      : "0",
      "flex-shrink"    : "0",
      "justify-content": "flex-start",
      "align-items"    : "stretch",
      "align-self"     : "stretch",
    });
  }

  return { outer, center, left, right, top, bottom };
}
