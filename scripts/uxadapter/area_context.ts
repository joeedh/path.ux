import { ClassIdSymbol } from "../core/ui_consts";
import { AreaWrangler, contextWrangler } from "../screen/area_wrangler";

/**
 * Asking a question in an area's context, and leaving the context as it was. Pushing an area's
 * context moves the context wrangler's last area of the area's class for good, and that is what
 * `ctx.canvas` and `ctx.activeArea` read, so a read that pushed one would change which editor the
 * app's next command acts on. An update pass pushes every area's context in turn, and an open
 * popup's context proxy copies the wrangler as it was when the popup opened back onto it.
 */

type Wrangler = AreaWrangler;

interface Saved {
  readonly stacks: Map<string, Wrangler["stack"]>;
  readonly lasts: Wrangler["lasts"];
  readonly lastArea: Wrangler["lastArea"];
  readonly stack: Wrangler["stack"];
  readonly locked: number;
  readonly idgen: number;
  readonly screen: unknown;
}

function save(w: Wrangler): Saved {
  return {
    stacks  : new Map([...w.stacks].map(([key, stack]) => [key, [...stack]])),
    lasts   : new Map(w.lasts),
    lastArea: w.lastArea,
    stack   : [...w.stack],
    locked  : w.locked,
    idgen   : w.idgen,
    screen  : w._last_screen_id,
  };
}

function restore(w: Wrangler, saved: Saved): void {
  w.stacks = new Map([...saved.stacks].map(([key, stack]) => [key, [...stack]]));
  w.lasts = new Map(saved.lasts);
  w.lastArea = saved.lastArea;
  w.stack = [...saved.stack];
  w.locked = saved.locked;
  w.idgen = saved.idgen;
  w._last_screen_id = saved.screen;
}

// a class id no area has, under which a wrangler can be made current and then put back
const NO_CLASS = { [ClassIdSymbol]: "uxadapter.no-class" };

/** Makes `w` the wrangler the modal system locks again, and leaves its own state as it was. */
function makeCurrent(w: Wrangler): void {
  const saved = save(w);
  w.updateLastRef(NO_CLASS, undefined as never);
  restore(w, saved);
}

/** The context wrangler's state, for a test that a read leaves it alone. */
export function wranglerState(): {
  lasts: [string, number | undefined][];
  stacks: [string, (number | undefined)[]][];
  lastArea?: number;
  stack: (number | undefined)[];
  locked: number;
  current: boolean;
} {
  const id = (area: unknown) => (area as { _area_id?: number } | undefined)?._area_id;
  return {
    lasts   : [...contextWrangler.lasts].map(([key, area]) => [key, id(area)]),
    stacks  : [...contextWrangler.stacks].map(([key, stack]) => [key, stack.map(id)]),
    lastArea: id(contextWrangler.lastArea),
    stack   : contextWrangler.stack.map(id),
    locked  : contextWrangler.locked,
    current : AreaWrangler.findInstance() === contextWrangler,
  };
}

/**
 * Runs `ask`, and then puts the context wrangler back as it found it, including which wrangler
 * the modal system locks, whatever `ask` touched.
 */
export function keepingContext<T>(ask: () => T): T {
  const current = AreaWrangler.findInstance();
  const saved = save(contextWrangler);
  try {
    return ask();
  } finally {
    restore(contextWrangler, saved);
    if (current !== undefined) {
      makeCurrent(current);
    }
  }
}

/** Runs `ask` with an area's context pushed, and then puts the context wrangler back. */
export function withAreaContext<T>(
  area: { push_ctx_active?(): void; pop_ctx_active?(): void },
  ask: () => T
): T {
  if (area.push_ctx_active === undefined || area.pop_ctx_active === undefined) {
    return ask();
  }
  return keepingContext(() => {
    area.push_ctx_active!();
    try {
      return ask();
    } finally {
      area.pop_ctx_active!();
    }
  });
}
