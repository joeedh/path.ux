import { SliderWithTextbox } from "path.ux";

// Library fault: a built number field ignores `realtime` set after Container.prop (handler chosen
// in init(), ui_numsliders.ts:2029; inner textbox updated later). This helper goes when the
// library reads `realtime` at call time and passes it to the inner textbox as it is set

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
  // two writers send each key to the model: the composite's handler, chosen in init(), and the
  // inner textbox itself (ui_textbox.ts:72-74) until updateTextBox copies the outer realtime in
  widget.realtime = false;
  textbox.realtime = false;
  textbox.on_change = null;
  // the inner slider's undo generation keys the fold, and the textbox's end handler is the only
  // hook around the commit; a break on each side keeps a typed value out of the runs around it
  textbox.onend = (ok: boolean) => {
    if (!ok) {
      end(ok);
      return;
    }
    numslider.undoBreakPoint();
    end(ok);
    numslider.undoBreakPoint();
  };
}
