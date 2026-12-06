import { schemaFromJSON, Selection, wranglerState, type SchemaJSON } from "path.ux/uxadapter";

import { type PaintAppState } from "../core/appstate";
import { type PaintContext } from "../core/context";

// What a read of the app's state must leave as it found it, for a test that compares it before
// and after one

type ListData = {
  getIter(api: unknown, owner: unknown): Iterable<unknown>;
  getKey(api: unknown, owner: unknown, item: unknown): unknown;
};
type ValueApi = {
  resolvePath(ctx: unknown, path: string): { value: unknown; dpath?: { data: unknown } };
  getValue(ctx: unknown, path: string): unknown;
};

function valueAt(api: ValueApi, ctx: unknown, path: string): unknown {
  try {
    const found = api.resolvePath(ctx, path);
    const list = found.dpath?.data as ListData | undefined;
    if (typeof list?.getIter === "function") {
      return Array.from(list.getIter(api, found.value), (item) =>
        list.getKey(api, found.value, item)
      );
    }
    const value = api.getValue(ctx, path);
    return value instanceof Set ? [...(value as Set<unknown>)] : value;
  } catch (error) {
    return `throws ${String(error)}`;
  }
}

// the element that has focus, through every shadow root, as its tag and datapath
function focused(): string | undefined {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) {
    el = el.shadowRoot.activeElement;
  }
  if (el === null || el === document.body) {
    return undefined;
  }
  const holder = el.closest("[datapath]") ?? el.getRootNode();
  const path = holder instanceof Element ? holder.getAttribute("datapath") : undefined;
  return `${el.tagName.toLowerCase()} ${path ?? ""}`.trim();
}

/**
 * The parts of the app a read must not change: every term of the model (each canvas's own as
 * well), the canvas and the active area the context names, the context wrangler's areas, focus,
 * and the undo stack.
 */
export function appFingerprint(state: PaintAppState, schema: SchemaJSON): string {
  const { model } = schemaFromJSON(schema, { protocols: [Selection], terms: [] });
  const api = state.ctx.api as unknown as ValueApi;
  const ctx = state.ctx as unknown as PaintContext;
  const terms: Record<string, unknown> = {};
  for (const term of model.terms.values()) {
    if (term.fact) {
      continue;
    }
    if (term.instanceOf === undefined) {
      terms[term.path] = valueAt(api, ctx, term.path);
      continue;
    }
    for (const canvas of ctx.canvases) {
      const path = term.path.replace("[n]", `[${canvas._area_id}]`);
      terms[path] = valueAt(api, ctx, path);
    }
  }
  const stack = state.toolstack as unknown as ArrayLike<{
    constructor: { tooldef?(): { toolpath?: string } };
  }> & { cur: number };
  const undo = {
    cur: stack.cur,
    ops: Array.from(stack, (op) => op.constructor.tooldef?.().toolpath),
  };
  return JSON.stringify({
    terms,
    canvas    : ctx.canvas?._area_id,
    activeArea: (ctx as unknown as { activeArea?: { _area_id?: number } }).activeArea?._area_id,
    wrangler  : wranglerState(),
    focus     : focused(),
    undo,
  });
}
