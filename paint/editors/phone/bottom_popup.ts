import type { Container, CSSFont, PopupContainer, UIBase } from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import { tagOpener, type PhoneScope } from "./opener";
import { barButton } from "./tile";

/** A popup that rises from the bottom edge, as the command lists do. */
export interface BottomPopup {
  readonly popup: PopupContainer;
  /** The column under the head, which the caller fills. */
  readonly body: Container;
  close(): void;
}

/** Adds the grip bar that heads a sheet or a bottom popup, drawn from `host`'s theme. */
export function addGrip(head: Container, host: UIBase) {
  const px = (key: string) => `${host.getDefault(key) as number}px`;
  const grip = head.row();
  grip.noMarginsOrPadding();
  Object.assign(grip.style, {
    width       : px("GripWidth"),
    height      : px("GripHeight"),
    minHeight   : px("GripHeight"),
    margin      : `${px("GripMargin")} auto 0px auto`,
    borderRadius: px("GripHeight"),
    background  : host.getDefault("GripColor") as string,
  });
}

/**
 * Opens a popup across the bottom of the screen under a head with `title` and a close button. It
 * is as high as what it holds, up to the page y that `top` gives; with `modal` it always reaches
 * that high and dims what is behind it. The keyboard pushes it up. A press outside closes it and
 * goes no further, so it never paints. `scope` names it in the UX model. `host` is the bar that
 * opens it, whose `phonebar` theme values it is drawn with.
 */
export function openBottomPopup(
  host: UIBase,
  scope: PhoneScope,
  title: string,
  top: () => number,
  modal = false
): BottomPopup | undefined {
  const screen = host.getScreen();
  if (!screen) {
    return undefined;
  }
  const px = (key: string) => `${host.getDefault(key) as number}px`;
  // placed by its own edges, so the clamp, which a delay of 0 skips, has nothing to do
  const popup = screen.popup(host, 0, 0, false, 0);
  // the popup only places the box, which draws itself
  popup.frameless = true;
  popup.setCSS();
  popup.noMarginsOrPadding();
  popup.swallowOutsidePress();

  const view = window.visualViewport;
  const place = () => {
    // the page keeps its height under the keyboard, which only the visual viewport leaves out
    const foot = Math.min(window.innerHeight, view ? view.offsetTop + view.height : Infinity);
    const room = `${Math.max(foot - top(), 0)}px`;
    popup.style.bottom = `${window.innerHeight - foot}px`;
    popup.style.maxHeight = room;
    if (modal) {
      popup.style.height = room;
    }
  };
  Object.assign(popup.style, {
    top          : "",
    left         : "0px",
    width        : "100%",
    display      : "flex",
    flexDirection: "column",
  });
  place();
  // raw-listener: the keyboard and a rotation change the room, which no widget event reports
  window.addEventListener("resize", place);
  view?.addEventListener("resize", place);

  const box = popup.col();
  box.noMarginsOrPadding();
  box.background = host.getDefault("SheetBG") as string;
  Object.assign(box.style, {
    width       : "100%",
    minHeight   : "0px",
    flex        : "1 1 auto",
    boxSizing   : "border-box",
    borderTop   : `1px solid ${host.getDefault("border-color") as string}`,
    borderRadius: `${px("PopupRadius")} ${px("PopupRadius")} 0px 0px`,
    boxShadow   : host.getDefault(modal ? "ModalShadow" : "PickerShadow") as string,
  });

  addGrip(box, host);
  const head = box.row();
  head.noMarginsOrPadding();
  Object.assign(head.style, {
    width     : "100%",
    alignItems: "center",
    flexShrink: "0",
    padding   : `0px ${px("BarPadding")} 0px ${px("SheetTitleInset")}`,
    boxSizing : "border-box",
  });
  const name = head.label(title);
  name.font = host.getDefault("NameText") as CSSFont;
  Object.assign(name.style, {
    flexGrow    : "1",
    minWidth    : "0px",
    whiteSpace  : "nowrap",
    overflow    : "hidden",
    textOverflow: "ellipsis",
  });
  const close = () => {
    if (popup.isConnected) {
      popup.end();
    }
  };
  const cross = barButton(head.iconbutton(PaintIcons.CLOSE, `Close ${title}`, close));
  cross.setAttribute("data-popup-close", "");
  tagOpener(cross, "closes", scope);

  const body = box.col();
  body.noMarginsOrPadding();
  Object.assign(body.style, {
    width    : "100%",
    minHeight: "0px",
    flex     : "1 1 auto",
    padding  : `0px ${px("PopupPadding")} ${px("PopupPadding")}`,
    boxSizing: "border-box",
  });

  const onRemove = popup.onRemove;
  popup.onRemove = () => {
    window.removeEventListener("resize", place);
    view?.removeEventListener("resize", place);
    onRemove?.();
  };
  return { popup, body, close };
}
