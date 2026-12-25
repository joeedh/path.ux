import {
  getDataPathToolOp,
  ToolStack,
  UndoFlags,
  type AnyToolHandler,
  type ContextLike,
} from "path.ux";

import {
  DocOp,
  paintCtx,
  restoreSelection,
  selectionOf,
  type SelectionState,
} from "../ops/op_base";

type StepOf = Parameters<ToolStack["execTool"]>[1];

/** Why a step asked for before New or a load is refused. */
export const REPLACED = "The document was replaced before the change could be made";

// the steps already taught to keep what they began with
const taught = new WeakSet<object>();

/**
 * Makes a step that is no `DocOp` keep the selection it began with, as a `DocOp` does (F16): its
 * undo puts it back and its redo starts from it. Its own phases do it, since they run under the
 * stack's lock, so two undos or redos queued together each find their own step.
 */
function keepBegun(op: StepOf) {
  if (op instanceof DocOp || taught.has(op)) {
    return;
  }
  taught.add(op);
  let begun: SelectionState | undefined;
  const { undoPre, undo, redo } = op;
  op.undoPre = (ctx: ContextLike) => {
    begun ??= selectionOf(paintCtx(ctx).doc);
    return undoPre.call(op, ctx);
  };
  op.undo = async (ctx: ContextLike) => {
    await undo.call(op, ctx);
    if (begun) {
      restoreSelection(ctx, begun);
    }
  };
  op.redo = async (ctx: ContextLike) => {
    if (begun) {
      restoreSelection(ctx, begun);
    }
    await redo.call(op, ctx);
  };
}

/**
 * The tools that change nothing the flag protects, and would otherwise mark a picture that is
 * still to be kept: the save and export commands; the help picker; the library's Open and the
 * app's New and Open, whose dialog or file may not come; and the question's Cancel and Discard
 * before Open, which may find the flag clear again once a setting was put back. The view
 * commands are left out by their marker, `ViewOp.changesOnlyTheView`. A tool that marks only a
 * picture it replaces, or whose step marks it anyway (undo, redo), needs no entry.
 */
const NOT_EDITS = new Set([
  "app.open",
  "app.save",
  "app.save_as",
  "paint.export_png",
  "paint.new",
  "paint.open",
  "paint.discard_and_open",
  "paint.keep_unsaved",
  // the library's two-finger pinch, which changes only the view
  "panzoom.pinch",
  // the drags of a number slider's floating panel, whose writes are steps of their own
  "numslider.ruler",
  "numslider.track",
  // the press on the tool tile, whose slot's command is a step of its own
  "ui.marking_menu",
  // the help picker, which only shows help
  "help.pick",
]);

/** The document's edited flag, read and written through whichever document is current. */
export interface EditedFlag {
  get(): boolean;
  set(edited: boolean): void;
}

// the steps already taught to mark the document edited
const marking = new WeakSet<object>();

type Method = (...args: unknown[]) => unknown;

/**
 * Makes `op` mark the document edited each time it may change it: as it runs or starts its
 * gesture, and as it folds, undoes or redoes. A gesture with a handler is marked once, by
 * `PaintToolStack.onGestureStart`, however often it applies. A refused attempt reaches none of these. Any tool counts but those in `NOT_EDITS` and
 * the view commands, since the selection and the active layer that `NO_UNDO` tools change are
 * saved too (F23). The view is saved, but it is not work the flag protects.
 *
 * A withdrawn gesture puts back everything it changed, so it puts back the flag it found too:
 * after the stack's undo for an undoable op (toolstack.ts `_on_cancel`), at once for another. It
 * does so only if no other mark was counted while it ran, so another tool's change stays marked.
 */
function markEdits(op: StepOf, stack: PaintToolStack) {
  const toolpath = (op.constructor as unknown as { tooldef(): { toolpath: string } }).tooldef()
    .toolpath;
  const viewOnly = (op.constructor as { changesOnlyTheView?: boolean }).changesOnlyTheView;
  if (marking.has(op) || NOT_EDITS.has(toolpath) || viewOnly === true) {
    return;
  }
  marking.add(op);
  const methods = op as unknown as Record<string, Method | undefined>;
  const { modalEnd, undo } = methods;
  // the flag as the gesture found it and the count after its own mark, while a withdrawn
  // gesture waits for its undo
  let found: { edited: boolean; marks: number } | undefined;
  let withdrawn = false;
  for (const name of ["exec", "modalStart", "undo", "redo", "foldFrom"]) {
    const method = methods[name];
    if (typeof method === "function") {
      methods[name] = (...args: unknown[]) => {
        if (name === "exec" && stack.gestureOf(op)) {
          return method.apply(op, args);
        }
        const edited = stack.edited?.get();
        stack.markEdit();
        if (name === "modalStart" && edited !== undefined) {
          found = { edited, marks: stack.marks };
        }
        return method.apply(op, args);
      };
    }
  }
  const putBack = () => {
    if (found?.marks === stack.marks) {
      stack.edited?.set(found.edited);
    }
    found = undefined;
    withdrawn = false;
  };
  if (typeof undo === "function") {
    methods.undo = async (...args: unknown[]) => {
      if (!withdrawn && !stack.gestureOf(op)?.cancelled) {
        stack.markEdit();
      }
      await undo.apply(op, args);
      if (withdrawn) {
        putBack();
      }
    };
  }
  if (typeof modalEnd === "function") {
    methods.modalEnd = (...args: unknown[]) => {
      withdrawn = args[0] === true;
      const result = modalEnd.apply(op, args);
      if (!withdrawn || op.undoflag & UndoFlags.NO_UNDO) {
        if (withdrawn) {
          putBack();
        }
        found = undefined;
        withdrawn = false;
      }
      return result;
    };
  }
}

// the replacement count at which each taught step was last asked for
const asked = new WeakMap<object, number>();

/**
 * Makes `op` refuse to run or fold when the document was replaced after it was last asked for: a
 * value typed for one document is never written to another (F19). An undo or redo is not refused.
 */
function refuseIfReplaced(op: StepOf, stack: PaintToolStack) {
  const taughtAlready = asked.has(op);
  asked.set(op, stack.replacements);
  if (taughtAlready) {
    return;
  }
  const { historyPreflight } = op;
  op.historyPreflight = (...args: Parameters<StepOf["historyPreflight"]>) => {
    const action = args[1];
    if ((action === "exec" || action === "fold") && stack.replacements !== asked.get(op)) {
      return { reason: REPLACED };
    }
    return historyPreflight.apply(op, args);
  };
}

/**
 * Whether `a` and `b` are the same value: numbers and strings, vectors by element, curves by
 * `equals`. One object handed back is not, since it may have been changed in place (J87).
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return typeof a !== "object";
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if ("equals" in a && typeof a.equals === "function" && a.constructor === b.constructor) {
    return a.equals(b) === true;
  }
  if (Symbol.iterator in a && Symbol.iterator in b) {
    const x = Array.from(a as Iterable<unknown>);
    const y = Array.from(b as Iterable<unknown>);
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return false;
}

/**
 * Whether `op` is a bound control's write of the value its path already holds, such as the colour
 * picker setting itself to its button's colour as it opens (J91). Such a write is no edit.
 */
export function setsHeldValue(ctx: ContextLike, op: StepOf): boolean {
  if (!(op instanceof getDataPathToolOp())) {
    return false;
  }
  const inputs = op.inputs;
  if (inputs.massSetPath.getValue() || inputs.useFlagBit.getValue()) {
    return false;
  }
  const path = inputs.dataPath.getValue() as string;
  return sameValue(inputs.prop.getValue(), ctx.api.getValue(ctx, path));
}

/**
 * The app's toolstack. Every command attempt (a tool run, an undo, a redo or a rerun) first calls
 * `onAttempt`, which clears the refusal the status line shows; a refused attempt then sets its own
 * reason again through the refusal reporter. A bound control's edit, which goes through
 * `foldOrExec`, is not an attempt the status line speaks of.
 *
 * Selecting is no undo step (F16), so every step's undo puts back the active layer and the
 * selection it began with, and its redo starts from them. A `DocOp` does that itself. Any other
 * step (a bound control's edit, for one) is taught to by `keepBegun` when it runs.
 *
 * Each step also marks the document edited when it may change it, through `markEdits`, and
 * `marks` counts every such mark over the app's life; nothing resets it.
 */
export class PaintToolStack extends ToolStack {
  // set after construction: Array methods build instances of this class with no arguments
  onAttempt: (() => void) | undefined;
  edited: EditedFlag | undefined;
  /** How many times a step has marked the document edited, or a load replaced it. */
  marks = 0;
  /** How many times New or a load has replaced the document. */
  replacements = 0;
  /** How many old steps the memory limit has dropped; with `cur` it only grows at a push. */
  dropped = 0;

  override limitMemory(...args: Parameters<ToolStack["limitMemory"]>) {
    const length = this.length;
    const size = super.limitMemory(...args);
    this.dropped += length - this.length;
    return size;
  }

  /** Sets the edited flag and counts the mark. */
  markEdit() {
    this.marks++;
    this.edited?.set(true);
  }

  // the flag each marked gesture found, and the count after its own mark
  private _found = new Map<AnyToolHandler, { edited: boolean; marks: number }>();

  override onGestureStart(op: StepOf, handler: AnyToolHandler) {
    if (!marking.has(op)) {
      return;
    }
    const edited = this.edited?.get();
    this.markEdit();
    if (edited !== undefined) {
      this._found.set(handler, { edited, marks: this.marks });
    }
  }

  /** Puts back the flag a gesture found when it left nothing, unless another mark was counted. */
  override onGestureEnd(op: StepOf, handler: AnyToolHandler, cancelled: boolean) {
    const found = this._found.get(handler);
    this._found.delete(handler);
    const dropped = !(op.undoflag & UndoFlags.NO_UNDO) && !this.includes(op);
    if ((cancelled || dropped) && found?.marks === this.marks) {
      this.edited?.set(found.edited);
    }
  }

  private teach(op: StepOf) {
    keepBegun(op);
    markEdits(op, this);
    refuseIfReplaced(op, this);
  }

  override execTool(...args: Parameters<ToolStack["execTool"]>) {
    this.onAttempt?.();
    this.teach(args[1]);
    return super.execTool(...args);
  }

  override foldOrExec(...args: Parameters<ToolStack["foldOrExec"]>) {
    if (setsHeldValue(args[0], args[1])) {
      return Promise.resolve(false);
    }
    this.teach(args[1]);
    return super.foldOrExec(...args);
  }

  override execOrRedo(...args: Parameters<ToolStack["execOrRedo"]>) {
    this.onAttempt?.();
    this.teach(args[1]);
    return super.execOrRedo(...args);
  }

  override undo() {
    this.onAttempt?.();
    return super.undo();
  }

  override redo() {
    this.onAttempt?.();
    return super.redo();
  }

  override rerun(...args: Parameters<ToolStack["rerun"]>) {
    this.onAttempt?.();
    return super.rerun(...args);
  }
}
