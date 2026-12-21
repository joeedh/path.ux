import { helpText, pickDescribed, type IContextBase } from "path.ux";
import { type DrawnControl } from "path.ux/uxadapter";

import { phoneDeclarations } from "./declarations_phone";

// what the touch rules measure of each drawn control beside its size, which no fact of the model
// holds: where it is, what covers it, what the help picker finds on it and which text it cuts

/** A rectangle in CSS pixels, as x, y, width and height. */
export type Box = readonly [number, number, number, number];

/** What one drawn control measured. */
export interface MeasuredControl {
  readonly id: string;
  /** Where a press for it lands. */
  readonly box: Box;
  /** The part of `box` that what holds it lets through, which differs in a scroller. */
  readonly seen: Box;
  /** The other controls whose target holds this one's, so that they share its presses. */
  readonly inside: readonly string[];
  /** The way the nearest scroller around it moves, where one has more than it shows. */
  readonly scrolls?: "x" | "y";
  /** Whether its centre is scrolled out of view. */
  readonly scrolledOut: boolean;
  /** Whether a press at its centre lands on it. */
  readonly reached: boolean;
  /** Where a press at its centre lands instead: a scope, or the tag of an element in none. */
  readonly under?: string;
  /** The help the picker finds at its centre and at the middle of its text, where it has one. */
  readonly help: readonly { readonly at: "centre" | "text"; readonly text: string }[];
  /** Each text it cuts short, with the width it needs and the width it has. */
  readonly cut: readonly { readonly text: string; readonly needs: number; readonly has: number }[];
}

/** The elements under `root`, every widget's shadow tree included. */
function* under(root: Node): Generator<Element> {
  if (root instanceof Element) {
    yield root;
  }
  const shadow = (root as { shadow?: Node }).shadow ?? (root as Partial<Element>).shadowRoot;
  for (const child of [...root.childNodes, ...(shadow?.childNodes ?? [])]) {
    yield* under(child);
  }
}

/** The element and those around it, crossing shadow roots. */
function* around(el: Element): Generator<Element> {
  for (let node: Node | null = el; node !== null;) {
    if (node instanceof Element) {
      yield node;
    }
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
}

const boxOf = (rect: DOMRect): Box => {
  const round = (n: number) => Math.round(n * 100) / 100;
  return [round(rect.x), round(rect.y), round(rect.width), round(rect.height)];
};

/** The innermost element at a point, through every shadow root. */
function hitAt(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  for (let depth = 0; hit !== null && depth < 64; depth++) {
    const root = (hit as { shadow?: ShadowRoot }).shadow ?? hit.shadowRoot;
    const inner: Element | null = root?.elementFromPoint(x, y) ?? null;
    if (inner === null || inner === hit) {
      return hit;
    }
    hit = inner;
  }
  return hit;
}

/** The scope an element is drawn in: a declared part, an editor's area, or its tag for neither. */
function scopeOf(el: Element): string {
  for (const node of around(el)) {
    const part = phoneDeclarations.shell?.parts?.find((each) => node.matches(each.selector));
    if (part !== undefined) {
      return part.scope;
    }
    const area = (node as { area?: { constructor: { define?(): { areaname?: string } } } }).area;
    const name = area?.constructor.define?.().areaname;
    if (name !== undefined) {
      return name;
    }
  }
  return el.tagName.toLowerCase();
}

/** The part of an element's rectangle that the scrollers and clipping boxes around it show. */
function seenPart(el: Element): DOMRect {
  const own = el.getBoundingClientRect();
  let { left, top, right, bottom } = own;
  const clip = (by: { left: number; top: number; right: number; bottom: number }) => {
    left = Math.max(left, by.left);
    top = Math.max(top, by.top);
    right = Math.min(right, by.right);
    bottom = Math.min(bottom, by.bottom);
  };
  clip({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
  for (const node of around(el)) {
    const { overflow, position } = getComputedStyle(node);
    if (node !== el && overflow !== "visible") {
      clip(node.getBoundingClientRect());
    }
    // what holds a fixed element does not clip it; the body's own overflow is the window's
    if (position === "fixed") {
      break;
    }
  }
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

/** The nearest element around `el` that a finger can scroll, and the way it moves. */
function scrollerOf(el: Element): "x" | "y" | undefined {
  for (const node of around(el)) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const moves = (overflow: string) => overflow === "auto" || overflow === "scroll";
    if (moves(overflowY) && node.scrollHeight > node.clientHeight + 1) {
      return "y";
    }
    if (moves(overflowX) && node.scrollWidth > node.clientWidth + 1) {
      return "x";
    }
  }
  return undefined;
}

const canScroll = (node: Element) => {
  const { overflowX, overflowY } = getComputedStyle(node);
  return [overflowX, overflowY].some((overflow) => overflow === "auto" || overflow === "scroll");
};

/** Moves the scrollers around `el` so that its centre is in view, and returns what undoes that. */
function bringIntoView(el: Element): () => void {
  const moved: { node: Element; left: number; top: number }[] = [];
  for (const node of around(el)) {
    if (node === el || !canScroll(node)) {
      continue;
    }
    moved.push({ node, left: node.scrollLeft, top: node.scrollTop });
    const [own, box] = [el.getBoundingClientRect(), node.getBoundingClientRect()];
    node.scrollBy({
      left    : own.left + own.width / 2 - box.left - box.width / 2,
      top     : own.top + own.height / 2 - box.top - box.height / 2,
      behavior: "instant",
    });
  }
  return () => {
    for (const { node, left, top } of moved) {
      node.scrollTo({ left, top, behavior: "instant" });
    }
  };
}

// the controls that measureTouch read last, for a spec that scrolls to one
let lastDrawn: ReadonlyMap<string, readonly DrawnControl[]> = new Map();

/** Scrolls a control of the last state measured into view. `scrollBack` undoes it. */
export function showControl(id: string) {
  const target = lastDrawn.get(id)?.[0]?.target;
  if (target === undefined) {
    throw new Error(`${id} was not drawn when the state was measured`);
  }
  bringIntoView(target);
}

/** Puts every scroller of the page back at its start. */
export function scrollBack() {
  for (const el of under(document.body)) {
    if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
      el.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }
}

/** The elements under `root` that draw text of their own. */
function textElements(root: Element): HTMLElement[] {
  return [...under(root)].filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement &&
      el.checkVisibility() &&
      !(el instanceof HTMLStyleElement) &&
      [...el.childNodes].some((node) => node instanceof Text && node.data.trim() !== "")
  );
}

function cutTexts(target: Element): MeasuredControl["cut"] {
  return textElements(target)
    .filter(
      (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible"
    )
    .map((el) => ({
      text : el.textContent?.trim() ?? "",
      needs: el.scrollWidth,
      has  : el.clientWidth,
    }));
}

/**
 * Measures every drawn control of one state: once as it stands, and once more for each part of it
 * that has to be scrolled into view, with only the controls that part shows.
 */
export function measureTouch(
  ctx: object,
  drawn: ReadonlyMap<string, readonly DrawnControl[]>
): { touch: MeasuredControl[]; scrolled: MeasuredControl[][] } {
  lastDrawn = drawn;
  const all = [...drawn].flatMap(([id, each]) => each.map((one) => ({ id, ...one })));
  const holders = new Map<Element, string[]>();
  for (const { id, target } of all) {
    holders.set(target, [...(holders.get(target) ?? []), id]);
  }
  const help = (x: number, y: number) => {
    const found = pickDescribed(x, y);
    return found === undefined ? "" : helpText(found, ctx as IContextBase).trim();
  };

  const measure = () =>
    all.map(({ id, target }): MeasuredControl => {
      const rect = target.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const seen = seenPart(target);
      const scrolledOut = x < seen.left || x >= seen.right || y < seen.top || y >= seen.bottom;
      const hit = scrolledOut ? null : hitAt(x, y);
      const reached = hit !== null && [...around(hit)].includes(target);
      const text = textElements(target)[0]?.getBoundingClientRect();
      const scrolls = scrollerOf(target);
      return {
        id,
        box   : boxOf(rect),
        seen  : boxOf(seen),
        inside: [...around(target)]
          .flatMap((el) => holders.get(el) ?? [])
          .filter((other) => other !== id),
        ...(scrolls === undefined ? {} : { scrolls }),
        scrolledOut,
        reached,
        ...(reached || hit === null ? {} : { under: scopeOf(hit) }),
        help: !reached
          ? []
          : [
              { at: "centre" as const, text: help(x, y) },
              ...(text === undefined
                ? []
                : [
                    {
                      at  : "text" as const,
                      text: help(text.left + text.width / 2, text.top + text.height / 2),
                    },
                  ]),
            ],
        cut : cutTexts(target),
      };
    });

  const touch = measure();
  const met = new Set(touch.flatMap((c, i) => (c.scrolledOut ? [] : [i])));
  const scrolled: MeasuredControl[][] = [];
  all.forEach(({ target }, i) => {
    if (met.has(i)) {
      return;
    }
    const undo = bringIntoView(target);
    const part = measure();
    undo();
    part.forEach((c, j) => !c.scrolledOut && met.add(j));
    scrolled.push(part.filter((c) => !c.scrolledOut));
  });
  return { touch, scrolled };
}
