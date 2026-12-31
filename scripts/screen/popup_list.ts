import type { UIBase } from "../core/ui_base";
import type { Screen } from "./FrameManager";

/** Registers a floated element so `Screen.pickElement` checks it before the screen tree. */
export function addPopup(screen: Screen, popup: UIBase) {
  screen._popups.push(popup);
}

/** Unregisters an element `addPopup` registered; a second call is a no-op. */
export function removePopup(screen: Screen, popup: UIBase) {
  if (screen._popups.includes(popup)) {
    screen._popups.remove(popup);
  }
}
