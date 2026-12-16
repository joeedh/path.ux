/** Holds what widgets do differently on a mounted model's path (`DataAPI.mountModel`). */
import type { MountedPath, PathModel } from "../../path-controller/controller/path_model";
import type { ContextLike } from "../../path-controller/controller/controller_abstract";
import type { UIBase } from "../ui_base";

export type AnyUIBase<CTX extends ContextLike> = UIBase<CTX, any, any>;

/**
 * Names the widget that writes for another one. `sub` is a path selector for the part of its value
 * that the other one shows, such as `"[0]"` for the first slider of a vector panel.
 */
export interface PathOwner<CTX extends ContextLike = ContextLike> {
  widget: AnyUIBase<CTX>;
  sub?: string;
}

/** Finds the mounted model that answers `path`. An app's own ModelInterface mounts none. */
export function mountedAt<CTX extends ContextLike>(
  ctx: CTX | undefined,
  path: string
): MountedPath<CTX> | undefined {
  return ctx?.api?.modelOf?.(path) as MountedPath<CTX> | undefined;
}

/**
 * Finds the datapath `elem` edits, which is its own or that of the widget that writes for it. `sub`
 * names the part of that path's value `elem` shows, and is empty for the whole value.
 */
export function ownedPath<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>
): { widget: AnyUIBase<CTX>; path: string; sub: string } | undefined {
  let sub = "";
  let widget = elem;
  for (;;) {
    const path = widget.getAttribute("datapath");
    if (path) {
      return { widget, path, sub };
    }
    const owner = widget.pathOwner;
    if (owner === undefined) {
      return undefined;
    }
    sub = (owner.sub ?? "") + sub;
    widget = owner.widget;
  }
}

/** Keeps the run of the last write each model took, whichever widget wrote it. */
const lastRuns = new WeakMap<object, string>();

/** Finds the model that takes the writes of `elem` or of its nearest parent with a datapath. */
export function writtenModel<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>
): PathModel<CTX> | undefined {
  for (let w: AnyUIBase<CTX> | undefined = elem; w; w = w.parentWidget) {
    const path = w.getAttribute("datapath");
    if (path) {
      return mountedAt(elem.ctx, path)?.model;
    }
  }
  return undefined;
}

export function lastModelRun<CTX extends ContextLike>(model: PathModel<CTX>): string | undefined {
  return lastRuns.get(model);
}

function isArrayLike(v: unknown): v is ArrayLike<unknown> {
  return Array.isArray(v) || ArrayBuffer.isView(v);
}

function sameValue(a: unknown, b: unknown): boolean {
  if (isArrayLike(a) && isArrayLike(b)) {
    return a.length === b.length && Array.from(a).every((v, i) => Object.is(v, b[i]));
  }
  // an enum's or flag's key is a truth value, which a model may keep as a bit
  if (typeof a === "boolean" || typeof b === "boolean") {
    return !!a === !!b;
  }
  return Object.is(a, b);
}

/**
 * Writes `val` to a mounted path as part of the user action `run`. A value the model already has
 * isn't written. A longer vector than the model's is cut to its length, since a color button
 * writes four components to a three component color.
 */
export function writeModelPath<CTX extends ContextLike>(
  ctx: CTX,
  path: string,
  model: PathModel<CTX>,
  val: unknown,
  run: string
): void {
  const old = ctx.api.getValue<unknown>(ctx, path);
  if (isArrayLike(val) && isArrayLike(old) && val.length > old.length) {
    val = Array.from(val).slice(0, old.length);
  }
  if (sameValue(val, old)) {
    return;
  }
  ctx.api.setValue(ctx, path, val, undefined, run);
  lastRuns.set(model, run);
}
