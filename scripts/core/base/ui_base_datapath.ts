import {
  DataPathError,
  getDataPathToolOp,
  normalizePath,
} from "../../path-controller/controller/controller";
import type {
  DataPathWatcher,
  DataPathWatcherOpts,
  PathWatchCallback,
} from "../../path-controller/controller/controller";
import { ContextLike } from "../../path-controller/controller/controller_abstract";
import * as toolprop from "../../path-controller/toolsys/toolprop";
import { IntProperty, NumberConstraints, PropFlags } from "../../path-controller/toolsys/toolprop";
import * as util from "../../path-controller/util/util";
import { activityOn, clearToolRoute, setToolRoute } from "../../path-controller/toolsys/activity";
import type { IContextBase } from "../context_base";
import type { UIBase } from "../ui_base";
import { lastModelRun, mountedAt, ownedPath, writeModelPath, writtenModel } from "./ui_base_model";

type AnyUIBase<CTX extends ContextLike> = UIBase<CTX, any, any>;

/**
 * Whether `path` resolves to a property flagged `READ_ONLY`, or walks through one (a read-only
 * curve's `active.deg`). A widget's edit of one builds no step and writes nothing.
 */
function isReadOnlyPath<CTX extends ContextLike>(ctx: CTX, path: string): boolean {
  const rdef = ctx.api.resolvePath(ctx, path);
  const flag = (rdef?.prop?.flag ?? 0) | (rdef?.enclosing?.prop.flag ?? 0);
  return (flag & PropFlags.READ_ONLY) !== 0;
}

/** The id of `elem`'s current undo run, which its next undoable write carries and folds by. */
function runId<CTX extends ContextLike>(elem: AnyUIBase<CTX>): string {
  return `${elem._id}:${elem.pathUndoGen}`;
}

/**
 * The run id of the datapath write at the head of `elem`'s undo stack, or undefined when the
 * head is another kind of step or has a redo branch after it. A mounted model keeps its own
 * history, so for one it is the run of the last write the model took.
 */
export function headRunId<CTX extends ContextLike>(elem: AnyUIBase<CTX>): string | undefined {
  const model = writtenModel(elem);
  if (model !== undefined) {
    return lastModelRun(model);
  }

  const stack = elem.ctx?.toolstack as unknown as
    (ArrayLike<unknown> & { cur: number }) | undefined;
  if (stack === undefined) {
    return undefined;
  }
  if (stack.cur !== stack.length - 1) {
    return undefined;
  }

  const head = stack[stack.cur];
  return head instanceof getDataPathToolOp() ? String((head as { id: unknown }).id) : undefined;
}

/**
 * Keeps a press back into a text field's `dom` from splitting a realtime typed value in two.
 * The press starts a step for `owner()` unless the head is still the run of the last key, held
 * by the owner or by any parent widget that writes for it (a vector panel, a colour picker).
 * Returns a reset for the field's focus, after which the next press starts a step.
 */
export function continueKeyRunOnPress<CTX extends ContextLike>(
  dom: HTMLElement,
  owner: () => AnyUIBase<CTX> | undefined
): () => void {
  let keyRuns: string[] = [];
  dom.addEventListener("input", () => {
    keyRuns = [];
    for (let w = owner(); w; w = w.parentWidget) {
      keyRuns.push(runId(w));
    }
  });
  dom.addEventListener("pointerdown", () => {
    const elem = owner();
    if (elem === undefined) {
      return;
    }
    const head = headRunId(elem);
    if (head === undefined || !keyRuns.includes(head)) {
      elem.beginUndoStep();
    }
  });
  return () => {
    keyRuns = [];
  };
}

export async function setPathValueUndo<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  ctx: CTX,
  path: string,
  val: unknown
): Promise<void> {
  if (setModelPathValue(elem, ctx, path, val)) {
    return;
  }

  elem.pathSocketUpdate(ctx, path);

  const mass_set_path = elem.getAttribute("mass_set_path");

  if (isReadOnlyPath(ctx, path) || ctx.api.getValue(ctx, path) === val) {
    return;
  }

  // The generation rides in the op's id, so undoBreakPoint ends a run by changing
  // the fold key, rather than by the widget remembering the last one it saw
  const id = runId(elem);
  const toolop = getDataPathToolOp().create(ctx, path, val, id, mass_set_path ?? undefined);

  /* getDataPathToolOp.create can return false in case of no-op paths. */
  if (!toolop) {
    return;
  }

  if (!activityOn) {
    await elem.ctx.toolstack.foldOrExec(elem.ctx, toolop);
    return;
  }
  setToolRoute("widget", path);
  let run: Promise<boolean>;
  try {
    run = elem.ctx.toolstack.foldOrExec(elem.ctx, toolop);
  } finally {
    clearToolRoute();
  }
  await run;
}

/**
 * Optional model hooks for an interactive edit: a slider drag, from press to release.
 * A model that has them hears when the drag starts and ends, so it can make the drag's
 * writes one undo step, or revert them all on cancel. A model without them sees only
 * the writes, as before. `ctx.api` is checked for them at drag start.
 */
export interface InteractiveModel<CTX extends ContextLike = ContextLike> {
  /** A drag on `path` starts. Whatever it returns is passed back to endInteractive. */
  beginInteractive?(ctx: CTX, path: string): unknown;
  /**
   * The drag ended. Every write of the drag happens between the two calls. `cancelled`
   * is true when the user cancelled (Escape); the widget has then already written the
   * value the drag started from, inside the drag, so a model may revert the whole drag
   * or keep it as a step that changes nothing.
   */
  endInteractive?(ctx: CTX, token: unknown, cancelled: boolean): void;
}

/** The drag a widget has told its model about, until it ends. */
export interface PathInteractiveState<CTX extends ContextLike = ContextLike> {
  api: InteractiveModel<CTX>;
  ctx: CTX;
  token: unknown;
  /** The widget that writes the path, when a mounted model answers it. */
  owner?: AnyUIBase<CTX>;
}

/**
 * Tells the model a drag on the widget's datapath starts, if the model has the hook. The model is
 * the one mounted at the path, or `ctx.api`. A widget with no datapath of its own drags the path
 * of its `pathOwner`. A drag the widget never ended is ended first, as committed.
 */
export function beginPathInteractive<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  ctx: CTX | undefined = elem.ctx
): void {
  if (elem._pathInteractive) {
    endPathInteractive(elem, false);
  }

  const owned = ownedPath(elem);
  if (!ctx || !owned) {
    return;
  }

  const mounted = mountedAt(ctx, owned.path);
  const api = (mounted?.model ?? ctx.api) as InteractiveModel<CTX> | undefined;
  const path = mounted ? mounted.path : owned.path;

  if (typeof api?.beginInteractive !== "function") {
    return;
  }

  try {
    const token = api.beginInteractive(ctx, path);
    elem._pathInteractive = { api, ctx, token, owner: mounted && owned.widget };
  } catch (error) {
    util.print_stack(error as Error);
    console.error(`beginInteractive failed for datapath "${path}"`);
  }
}

/** Tells the model the widget's drag ended. Does nothing when no drag was begun. */
export function endPathInteractive<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  cancelled: boolean
): void {
  const state = elem._pathInteractive as PathInteractiveState<CTX> | undefined;
  if (!state) {
    return;
  }

  elem._pathInteractive = undefined;

  try {
    state.api.endInteractive?.(state.ctx, state.token, cancelled);
  } catch (error) {
    util.print_stack(error as Error);
    console.error("endInteractive failed");
  }

  if (cancelled) {
    // the model took the drag back, which may not have woken the owner's watcher
    state.owner?.refreshPathWatches();
  }
}

export function loadNumConstraints<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  prop: toolprop.ToolProperty | undefined,
  dom: HTMLElement | AnyUIBase<CTX> = elem,
  onModifiedCallback?: (this: AnyUIBase<CTX>) => void
): void {
  let modified = false;

  if (!prop) {
    let path;

    if (dom.hasAttribute("datapath")) {
      path = dom.getAttribute("datapath");
    }

    if (path === undefined && elem.hasAttribute("datapath")) {
      path = elem.getAttribute("datapath");
    }

    if (typeof path === "string") {
      prop = elem.getPathMeta(elem.ctx, path) ?? prop;
    }
  }

  const loadAttr = (propkey: string, domkey: string, thiskey: string) => {
    const anyElem = elem as any;
    const old = anyElem[thiskey];

    if (dom.hasAttribute(domkey)) {
      anyElem[thiskey] = parseFloat(dom.getAttribute(domkey)!);
    } else if (prop) {
      anyElem[thiskey] = prop[propkey as keyof typeof prop];
    }

    if (anyElem[thiskey] !== old) {
      modified = true;
    }
  };

  for (const key of NumberConstraints) {
    const thiskey = key;
    const domkey = key;

    if (key === "range") {
      //handled later
      continue;
    }

    loadAttr(key, domkey, thiskey);
  }

  if (elem.range === undefined) {
    elem.range = [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  }

  const oldmin = elem.range[0];
  const oldmax = elem.range[1];

  const range = prop ? prop.range : undefined;
  if (range && !dom.hasAttribute("min")) {
    elem.range[0] = range[0];
  } else if (dom.hasAttribute("min")) {
    elem.range[0] = parseFloat(dom.getAttribute("min")!);
  }

  if (range && !dom.hasAttribute("max")) {
    elem.range[1] = range[1];
  } else if (dom.hasAttribute("max")) {
    elem.range[1] = parseFloat(dom.getAttribute("max")!);
  }

  if (elem.range[0] !== oldmin || elem.range[1] !== oldmax) {
    modified = true;
  }

  const oldint = elem.isInt;

  if (dom.getAttribute("integer")) {
    let val = dom.getAttribute("integer");
    val = ("" + val).toLowerCase();

    //handles anonymouse <numslider-x integer> case
    elem.isInt = val === "null" || val === "true" || val === "yes" || val === "1";
  } else if (prop && prop instanceof IntProperty) {
    elem.isInt = true;
  }

  if (!elem.isInt !== !oldint) {
    modified = true;
  }

  const oldedit = elem.editAsBaseUnit;

  if (elem.editAsBaseUnit === undefined) {
    if (prop && prop.flag & PropFlags.EDIT_AS_BASE_UNIT) {
      elem.editAsBaseUnit = true;
    } else {
      elem.editAsBaseUnit = false;
    }
  }

  if (!elem.editAsBaseUnit !== !oldedit) {
    modified = true;
  }

  if (modified) {
    elem.setCSS();

    if (onModifiedCallback) {
      onModifiedCallback.call(elem);
    }
  }
}
export function pushReportContext<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  key: string
): void {
  const api = elem.ctx.api;
  if (api.pushReportContext) {
    api.pushReportContext(key);
  }
}

export function popReportContext<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>
): void {
  const api = elem.ctx.api;
  if (api.popReportContext) api.popReportContext();
}

/** The widgets refreshing after a refused write, so a refresh that writes again stops there. */
const refreshingRefused = new WeakSet<object>();

/** Puts the model's value back into `elem` after the model refused its write (J97, J102). */
function refreshRefused<CTX extends ContextLike>(elem: AnyUIBase<CTX>): void {
  if (refreshingRefused.has(elem)) {
    return;
  }
  refreshingRefused.add(elem);
  try {
    elem.refreshPathWatches();
  } finally {
    refreshingRefused.delete(elem);
  }
}

/**
 * Writes to `path` if a mounted model answers it, and returns whether one does. The model keeps
 * its own history, so no DataPathSetOp is made; it hears the widget's undo run instead. A mass set
 * path is ignored.
 */
function setModelPathValue<CTX extends ContextLike>(
  elem: AnyUIBase<CTX>,
  ctx: CTX,
  path: string,
  val: unknown
): boolean {
  const mounted = mountedAt(ctx, path);
  if (mounted === undefined) {
    return false;
  }

  elem.pathSocketUpdate(ctx, path);
  elem.pushReportContext(elem._reportCtxName);
  try {
    writeModelPath(ctx, path, mounted.model, val, runId(elem));
  } catch (error) {
    if (!(error instanceof DataPathError)) {
      throw error;
    }
    refreshRefused(elem);
  } finally {
    elem.popReportContext();
  }
  return true;
}

export function setPathValue<T = unknown, CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  ctx: CTX,
  path: string,
  val: T
): void {
  if (setModelPathValue(elem, ctx, path, val)) {
    return;
  }

  elem.pathSocketUpdate(ctx, path);

  if (isReadOnlyPath(ctx, path)) {
    refreshRefused(elem);
    return;
  }

  if (elem.useDataPathUndo) {
    // The undo path runs on the toolstack, so it outlives this call. Push and pop
    // around the dispatch only, or two overlapping edits unbalance the stack.
    elem.pushReportContext(elem._reportCtxName);
    const running = elem.setPathValueUndo(ctx, path, val);
    elem.popReportContext();

    running.catch((error) => {
      if (error instanceof DataPathError) {
        return;
      }

      util.print_stack(error as Error);
      console.error(`failed to set datapath "${path}"`);
    });

    return;
  }

  elem.pushReportContext(elem._reportCtxName);

  try {
    if (elem.hasAttribute("mass_set_path")) {
      ctx.api.massSetProp(ctx, elem.getAttribute("mass_set_path")!, val);
      ctx.api.setValue(ctx, path, val);
    } else {
      ctx.api.setValue(ctx, path, val);
    }
  } catch (error) {
    elem.popReportContext();

    if (!(error instanceof DataPathError)) {
      throw error;
    }

    return;
  }

  elem.popReportContext();
}

export function getPathMeta<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  ctx: CTX,
  path: string
) {
  elem.pushReportContext(elem._reportCtxName);
  const ret = ctx.api.resolvePath(ctx, path);
  elem.popReportContext();

  return ret !== undefined ? ret.prop : undefined;
}

export function getPathDescription<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  ctx: CTX,
  path: string
): string | undefined {
  let ret;
  elem.pushReportContext(elem._reportCtxName);

  try {
    ret = ctx.api.getDescription(ctx, path);
  } catch (error) {
    elem.popReportContext();

    if (error instanceof DataPathError) {
      return undefined;
    } else {
      throw error;
    }
  }

  elem.popReportContext();
  return ret;
}

export function addPathWatch<CTX extends IContextBase>(
  elem: UIBase<CTX, any, any>,
  pathOrAttr: string = "datapath",
  opts?: DataPathWatcherOpts & { onChange?: PathWatchCallback }
): DataPathWatcher<CTX> | undefined {
  if (!elem._ctx) {
    return undefined;
  }

  const raw = elem.hasAttribute(pathOrAttr) ? elem.getAttribute(pathOrAttr)! : pathOrAttr;
  const path = normalizePath(raw);

  if (!path) {
    return undefined;
  }

  for (const w of elem._pathWatchers) {
    if (w.path === path) {
      return w;
    }
  }

  const onChange: PathWatchCallback = opts?.onChange ?? ((v, info) => elem.updateFromPath(v, info));

  /* ctx is passed as a getter so watchers survive context swaps */
  const w = elem._ctx.api.watch(() => elem._ctx, path, onChange, opts);
  elem._pathWatchers.push(w);

  return w;
}

export function refreshPathWatches<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>
): void {
  for (const w of elem._pathWatchers) {
    w.refresh();
  }
}

export function clearPathWatches<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>
): void {
  for (const w of elem._pathWatchers) {
    w.remove();
  }

  elem._pathWatchers.length = 0;
  elem._pathWatchInit = false;
}

export function updatePathWatchers<CTX extends ContextLike = ContextLike>(
  elem: AnyUIBase<CTX>,
  dataPathPolling: boolean
): void {
  if (!elem._ctx) {
    return;
  }

  const dp = elem.getAttribute("datapath");

  if (!elem._pathWatchInit || dp !== elem._watchedDataPathAttr) {
    elem.clearPathWatches();

    elem._pathWatchInit = true;
    elem._watchedDataPathAttr = dp;

    elem.watchPath();
  }

  const poll = elem.pollDataPath === true || (dataPathPolling && elem.pollDataPath !== false);

  if (poll) {
    for (const w of elem._pathWatchers) {
      // a mounted model's host notifies every change
      if (elem.pollDataPath === true || !mountedAt(elem._ctx, w.path)) {
        w.tick();
      }
    }
  }
}
