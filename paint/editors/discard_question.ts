import type { Container, UIBase } from "path.ux";

import type { DiscardKind, DiscardQuestion } from "../ops/unsaved_ops";

/** The popup's container, with the method that closes it. */
export type QuestionPopup = Container & { end(): void };

/** The screen as far as the question needs it. */
export interface PopupScreen {
  popup(
    owner: UIBase,
    x: number,
    y: number,
    closeOn: "click",
    delay?: number
  ): QuestionPopup & { frameless: boolean };
}

// true whenever the flag is set, which it can be with nothing unsaved: after an undo back to the
// file, or after an edit made while a save ran and then undone (F23, J68)
const TEXT: Record<DiscardKind, string> = {
  new : "Start a new picture, and lose any changes to this one that may not be saved?",
  open: "Open another file, and lose any changes to this picture that may not be saved?",
};

/** The command each question's Discard runs. */
export const DISCARD: Record<DiscardKind, string> = {
  new : "paint.discard_and_new()",
  open: "paint.discard_and_open()",
};

/** The desktop's question: one line of text over the two buttons. */
function drawQuestion(screen: UIBase & PopupScreen, kind: DiscardKind): QuestionPopup {
  const popup = screen.popup(screen, window.innerWidth / 2 - 160, window.innerHeight / 3, "click");
  popup.label(TEXT[kind]);
  const row = popup.row();
  row.tool(DISCARD[kind]);
  row.tool("paint.keep_unsaved()");
  return popup;
}

/**
 * The question before New and Open, as a popup over the screen with Discard and Cancel. A press
 * outside it or Escape closes it as Cancel does, and keeps the picture. `draw` builds the popup.
 */
export function discardQuestion(
  screenOf: () => (UIBase & PopupScreen) | undefined,
  draw: (screen: UIBase & PopupScreen, kind: DiscardKind) => QuestionPopup = drawQuestion
): DiscardQuestion {
  let open: QuestionPopup | undefined;
  const close = () => {
    open?.end();
    open = undefined;
  };
  // the screen closes the popup at a press outside it before the press reaches its target, so
  // the presses that came while it was up are noted ahead of the screen
  const pressedWhileOpen = new WeakSet<Event>();
  const note = (e: Event) => {
    if (open?.isConnected) {
      pressedWhileOpen.add(e);
    }
  };
  let listening = false;
  return {
    ask(kind) {
      close();
      if (!listening) {
        listening = true;
        // raw-listener: notes the press for openAt, and takes nothing from it
        window.addEventListener("pointerdown", note, { capture: true });
      }
      const screen = screenOf();
      if (screen) {
        open = draw(screen, kind);
      }
    },
    close,
    openAt: (e) => pressedWhileOpen.has(e),
  };
}
