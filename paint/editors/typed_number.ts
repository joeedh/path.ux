import { SliderWithTextbox, TextBox, type UIBase } from "path.ux";

import { PaintToolStack } from "../core/toolstack";

// The library now reads a number field's `realtime` at each key and keeps its inner textbox from
// writing (J85). The helper stays for the commit at Enter and the replaced-document check (F19)

/** How many times the document behind `widget` has been replaced, or 0 outside the app. */
function replacements(widget: UIBase): number {
  const stack = (widget.ctx as { toolstack?: unknown } | undefined)?.toolstack;
  return stack instanceof PaintToolStack ? stack.replacements : 0;
}

/**
 * Gives a function, called once per commit of `textbox`, that answers whether the document was
 * replaced since the edit being committed began: at its first keystroke, or at the focus if
 * nothing was typed. A value typed for one document is dropped, never written to another, and a
 * value typed after a replacement is written to the new document (F19).
 */
function replacedSinceEdit(textbox: TextBox): () => boolean {
  let began = replacements(textbox);
  let typing = false;
  textbox.dom.addEventListener("focus", () => {
    began = replacements(textbox);
    typing = false;
  });
  // raw-listener: reads only when an edit begins, and the text box takes the input itself
  textbox.dom.addEventListener("input", () => {
    if (!typing) {
      began = replacements(textbox);
      typing = true;
    }
  });
  return () => {
    const replaced = replacements(textbox) !== began;
    began = replacements(textbox);
    typing = false;
    return replaced;
  };
}

/**
 * Makes a number field's textbox write its value once, at Enter or blur, so a typed value is one
 * undo step (F18). The field's slider keeps following a drag. Throws if `widget` is no slider with
 * a textbox and an end handler, so a change in the library fails loudly.
 */
export function typedOnEnter(widget: Element): void {
  if (!(widget instanceof SliderWithTextbox) || !widget._textbox) {
    throw new Error(`typedOnEnter: ${widget.tagName.toLowerCase()} has no slider textbox`);
  }
  const { _textbox: textbox, numslider } = widget;
  const end = textbox.onend;
  if (!numslider || !end) {
    throw new Error(`typedOnEnter: ${widget.tagName.toLowerCase()} has no slider or end handler`);
  }
  // the field writes each key only while realtime, through its own handler; the inner textbox
  // is never realtime, so the two textbox lines are defensive
  widget.realtime = false;
  textbox.realtime = false;
  textbox.on_change = null;
  // the inner slider's undo generation keys the fold, and the textbox's end handler is the only
  // hook around the commit; a break on each side keeps a typed value out of the runs around it
  const wasReplaced = replacedSinceEdit(textbox);
  textbox.onend = (ok: boolean) => {
    const replaced = wasReplaced();
    if (!ok || replaced) {
      end(false);
      return;
    }
    numslider.undoBreakPoint();
    end(ok);
    numslider.undoBreakPoint();
  };
  // on a phone the slider's panel takes the typing, and asks before it writes (F19)
  let panelBegan = replacements(widget);
  widget.addEventListener("slidertypedbegin", () => {
    panelBegan = replacements(widget);
  });
  widget.addEventListener("slidertypedcommit", (e) => {
    if (replacements(widget) !== panelBegan) {
      e.preventDefault();
    }
    panelBegan = replacements(widget);
  });
}

/**
 * Makes a text field write its value once, at Enter or blur, as one undo step that folds with
 * no other: a field that writes each key makes each key a step (J63), and two commits of one
 * field fold into one step unless the widget's undo generation moves between them.
 */
export function textOnEnter(widget: Element): void {
  if (!(widget instanceof TextBox)) {
    throw new Error(`textOnEnter: ${widget.tagName.toLowerCase()} is no text box`);
  }
  const path = widget.getAttribute("datapath");
  if (!path) {
    throw new Error("textOnEnter: the text box has no datapath");
  }
  widget.realtime = false;
  // Escape puts the text back and writes nothing
  widget.revertOnAbort = true;
  // the text box calls onend in place of its own write, at blur with true and at Escape with false
  const wasReplaced = replacedSinceEdit(widget);
  widget.onend = (ok: boolean) => {
    const replaced = wasReplaced();
    if (!ok || replaced || widget.text === widget.getPathValue(widget.ctx, path)) {
      return;
    }
    widget.setPathValue(widget.ctx, path, widget.text);
    // the next commit is a step of its own, though the text box is the same
    widget.undoBreakPoint();
  };
}
