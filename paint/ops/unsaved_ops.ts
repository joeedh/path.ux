import { ToolOp, UndoFlags, type ContextLike } from "path.ux";

// F23: New and Open ask before they throw away unsaved work. None of these ops is an undo step:
// they change nothing themselves, and the library's New and Open they queue empty the stack

/** What the question asks about: a new file, or opening one. */
export type DiscardKind = "new" | "open";

/** The app's side of the question, which shows it in a popup (editors/discard_question.ts). */
export interface DiscardQuestion {
  /** Asks before `kind`, closing a question already open. */
  ask(kind: DiscardKind): void;
  close(): void;
  /** Whether the question was up when `e` was sent, though the press has closed it since. */
  openAt(e: Event): boolean;
}

let question: DiscardQuestion | undefined;

/** Sets what asks the question. Without one, New and Open with unsaved work do nothing. */
export function setDiscardQuestion(to: DiscardQuestion | undefined) {
  question = to;
}

/** Whether the question was up when the press `e` was sent; the canvas drops such a press (F25). */
export function questionOpenAt(e: Event): boolean {
  return question?.openAt(e) ?? false;
}

const LIBRARY: Record<DiscardKind, string> = { new: "app.new()", open: "app.open()" };

/** The app state's part in an Open, reached through the context the simple framework builds. */
interface OpenNote {
  armOpen?(): void;
}

/**
 * Runs the library's New or Open after the running op, without awaiting it: the stack's lock is
 * not reentrant, so it waits in the lock's queue until this op is done. An Open first notes the
 * picture, so a load from its dialog can refuse a picture that changed while the dialog was open.
 */
function queueLibrary(ctx: ContextLike, kind: DiscardKind) {
  if (kind === "open") {
    (ctx as { state?: OpenNote }).state?.armOpen?.();
  }
  ctx.api.execTool(ctx, LIBRARY[kind]).catch((error: unknown) => console.error(error));
}

/** New or Open: at once with nothing unsaved, and after the question otherwise. */
abstract class AskFirstOp extends ToolOp<{}, {}, ContextLike> {
  abstract readonly kind: DiscardKind;

  exec(ctx: ContextLike) {
    if (ctx.api.getValue(ctx, "doc.unsaved") === true) {
      question?.ask(this.kind);
    } else {
      queueLibrary(ctx, this.kind);
    }
  }
}

/** File > New. */
export class PaintNewOp extends AskFirstOp {
  readonly kind = "new";

  static tooldef() {
    return {
      uiname     : "New",
      toolpath   : "paint.new",
      description: "Start a new picture, asking first if the open one has unsaved changes",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/** File > Open. */
export class PaintOpenOp extends AskFirstOp {
  readonly kind = "open";

  static tooldef() {
    return {
      uiname     : "Open",
      toolpath   : "paint.open",
      description: "Open a file, asking first if the open picture has unsaved changes",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/** The question's Discard: closes it and runs the library's New or Open. */
abstract class DiscardOp extends ToolOp<{}, {}, ContextLike> {
  abstract readonly kind: DiscardKind;

  exec(ctx: ContextLike) {
    question?.close();
    // the flag is the document's, so the document New or Open puts in place starts clear; a
    // dismissed file dialog keeps the document, and its flag with it
    queueLibrary(ctx, this.kind);
  }
}

export class DiscardAndNewOp extends DiscardOp {
  readonly kind = "new";

  static tooldef() {
    return {
      uiname     : "Discard",
      toolpath   : "paint.discard_and_new",
      description: "Throw away the unsaved changes and start a new picture",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

export class DiscardAndOpenOp extends DiscardOp {
  readonly kind = "open";

  static tooldef() {
    return {
      uiname     : "Discard",
      toolpath   : "paint.discard_and_open",
      description: "Throw away the unsaved changes and open a file",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/** The question's Cancel: closes it and keeps the document. */
export class KeepUnsavedOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Cancel",
      toolpath   : "paint.keep_unsaved",
      description: "Keep the picture and its unsaved changes",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  exec() {
    question?.close();
  }
}
