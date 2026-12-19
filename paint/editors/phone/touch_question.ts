import type { CSSFont, UIBase } from "path.ux";

import type { DiscardKind } from "../../ops/unsaved_ops";
import { DISCARD, type PopupScreen, type QuestionPopup } from "../discard_question";
import { PhoneTopBar, fileNameOf } from "./top_bar";

// the unsaved flag can be set with nothing unsaved (discard_question.ts), so the text says "may"
const TEXT: Record<DiscardKind, { title: string; loses: string; discard: string }> = {
  new: {
    title  : "Start a new picture?",
    loses  : "Starting a new one discards them.",
    discard: "Discard and start",
  },
  open: {
    title  : "Open another picture?",
    loses  : "Opening a file discards them.",
    discard: "Discard and open",
  },
};

/** The question before New and Open at a finger's size, across the middle of the phone's screen. */
export function drawTouchQuestion(screen: UIBase & PopupScreen, kind: DiscardKind): QuestionPopup {
  const bar = (screen as unknown as { sareas: { area?: unknown }[] }).sareas
    .map((sarea) => sarea.area)
    .find((area) => area instanceof PhoneTopBar) as unknown as UIBase;
  const num = (key: string) => bar.getDefault(key) as number;
  const font = (key: string) => bar.getDefault(key) as CSSFont;
  const { title, loses, discard } = TEXT[kind];

  const margin = num("PickerMargin");
  const popup = screen.popup(screen, margin, window.innerHeight * 0.34, "click", 0);
  popup.frameless = true;
  popup.setCSS();
  popup.noMarginsOrPadding();
  popup.style.width = `${window.innerWidth - margin * 2}px`;
  popup.setAttribute("data-question", kind);

  const box = popup.col();
  box.noMarginsOrPadding();
  box.background = bar.getDefault("PickerBG") as string;
  Object.assign(box.style, {
    width       : "100%",
    boxSizing   : "border-box",
    padding     : `${num("PickerPadding")}px`,
    gap         : `${num("PickerGap")}px`,
    border      : `1px solid ${bar.getDefault("border-color") as string}`,
    borderRadius: `${num("border-radius")}px`,
    boxShadow   : bar.getDefault("ModalShadow") as string,
  });

  const name = fileNameOf(
    (screen.ctx as { state?: { currentFileRef: unknown } }).state?.currentFileRef
  );
  const head = box.label(title);
  head.font = font("NameText");
  const text = box.label(`${name} may have changes that are not saved. ${loses}`);
  text.font = font("SegmentText");
  // a label's text is as wide as it runs (Label.init); this one wraps at the box's edge
  text.checkInit();
  text.dom.style.width = "100%";

  const row = box.row();
  row.noMarginsOrPadding();
  Object.assign(row.style, {
    width         : "100%",
    justifyContent: "flex-end",
    gap           : `${num("PickerMargin")}px`,
  });
  const cancel = row.tool("paint.keep_unsaved()");
  cancel?.overrideClass("phonebox");
  cancel?.setCSS();
  const lose = row.tool(DISCARD[kind], { label: discard });
  lose?.overrideClass("phoneboxdark");
  lose?.setCSS();
  return popup;
}
