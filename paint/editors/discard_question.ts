import type { Container, UIBase } from "path.ux";

import type { DiscardKind, DiscardQuestion } from "../ops/unsaved_ops";

/** The popup's container, with the method that closes it. */
type Popup = Container & { end(): void };

/** The screen as far as the question needs it. */
interface PopupScreen {
  popup(owner: UIBase, x: number, y: number, closeOn: "click"): Popup;
}

// true whenever the flag is set, including after a save it cannot see (F23)
const TEXT: Record<DiscardKind, string> = {
  new : "Start a new picture, and lose any changes to this one that may not be saved?",
  open: "Open another file, and lose any changes to this picture that may not be saved?",
};

const DISCARD: Record<DiscardKind, string> = {
  new : "paint.discard_and_new()",
  open: "paint.discard_and_open()",
};

/**
 * The question before New and Open, as a popup over the screen with Discard and Cancel. A press
 * outside it or Escape closes it as Cancel does, and keeps the picture.
 */
export function discardQuestion(
  screenOf: () => (UIBase & PopupScreen) | undefined
): DiscardQuestion {
  let open: Popup | undefined;
  const close = () => {
    open?.end();
    open = undefined;
  };
  return {
    ask(kind) {
      close();
      const screen = screenOf();
      if (!screen) {
        return;
      }
      const popup = screen.popup(
        screen,
        window.innerWidth / 2 - 160,
        window.innerHeight / 3,
        "click"
      );
      popup.label(TEXT[kind]);
      const row = popup.row();
      row.tool(DISCARD[kind]);
      row.tool("paint.keep_unsaved()");
      open = popup;
    },
    close,
  };
}
