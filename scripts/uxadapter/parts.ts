import { shown, walkElements } from "./controls";
import { areaDef, editors, type AdapterContext, type AreaLike } from "./read_app";
import { type PartDecl, type ShellDecl } from "./types";

// the parts of the screen an app declares as scopes of their own: a bar inside or beside an
// editor, and a popup the app draws, which no area holds

/**
 * Answers whether a read of `root` leaves an element out, with everything in it, since a declared
 * part reads it. Undefined where the app declares no part.
 */
export function readByPart(
  shell: ShellDecl | undefined,
  root: Node
): ((el: Element) => boolean) | undefined {
  const parts = shell?.parts ?? [];
  return parts.length === 0
    ? undefined
    : (el) => el !== root && parts.some((part) => el.matches(part.selector));
}

/**
 * The drawn elements of each declared part. A popup sits in the document's body and not in the
 * screen, so the whole document is searched.
 */
export function openParts(shell: ShellDecl | undefined): Map<PartDecl, Element[]> {
  const out = new Map<PartDecl, Element[]>();
  const parts = shell?.parts ?? [];
  if (parts.length === 0) {
    return out;
  }
  for (const el of walkElements(document.body)) {
    for (const part of parts) {
      if (el.matches(part.selector) && shown(el)) {
        out.set(part, [...(out.get(part) ?? []), el]);
      }
    }
  }
  return out;
}

/** The screen's frame around an area. */
function frameOf(ctx: AdapterContext, area: Element): Element | undefined {
  const frame = [...ctx.screen.sareas].find((sarea) => sarea.area === area);
  return frame instanceof Element ? frame : undefined;
}

function framed(scope: string, shell: ShellDecl | undefined): boolean {
  return shell?.areas?.some((area) => area.scope === scope && area.frame === true) === true;
}

/** What an area's controls are read under: its frame where the shell says so, else the area. */
export function areaRoot(
  ctx: AdapterContext,
  area: Element,
  scope: string,
  shell: ShellDecl | undefined
): Element {
  return framed(scope, shell) ? (frameOf(ctx, area) ?? area) : area;
}

/** The area whose frame, read with it, holds an element, crossing shadow roots. */
export function framedArea(
  ctx: AdapterContext,
  target: Element,
  shell: ShellDecl | undefined
): AreaLike | undefined {
  return editors(ctx).find((area) => {
    const frame = framed(areaDef(area).areaname, shell) ? frameOf(ctx, area) : undefined;
    for (let node: Node | null = frame === undefined ? null : target; node !== null;) {
      if (node === frame) {
        return true;
      }
      node = node instanceof ShadowRoot ? node.host : node.parentNode;
    }
    return false;
  });
}

/** What takes a press for a control: the declared element around it that passes presses on, or it. */
export function pressedThrough(el: Element, shell: ShellDecl | undefined): Element {
  const selector = shell?.pressedThrough;
  for (let node: Node | null = selector === undefined ? null : el; node !== null;) {
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
    if (node instanceof Element && node.matches(selector!)) {
      return node;
    }
  }
  return el;
}
