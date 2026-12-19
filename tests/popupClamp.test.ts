import { describe, expect, test } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import "../scripts/core/ui_containers";
import { clampPopup } from "../scripts/screen/FrameManager_popup";
import type { Screen } from "../scripts/screen/FrameManager";

// A popup is moved back inside the screen by how far what it holds runs over, measured from the
// contents rather than the container: a menu does not size the popup container it sits in

/** Gives `el` a fixed box on the page. */
function place(el: Element, left: number, top: number, width: number, height: number) {
  const rect = new DOMRect(left, top, width, height);
  el.getBoundingClientRect = () => rect;
  el.getClientRects = () => [rect] as unknown as DOMRectList;
}

/** A 2 x 10 popup container at (345, 613) holding a 92 x 60 menu at (346, 613). */
function popupWithMenu() {
  const popup = UIBase.createElement("container-x") as UIBase;
  place(popup, 345, 613, 2, 10);
  popup.style.left = "345px";
  popup.style.top = "613px";
  const menu = document.createElement("div");
  place(menu, 346, 613, 92, 60);
  popup.shadow.appendChild(menu);
  return popup;
}

const screen = { size: [393, 727], doOnce: () => {} } as unknown as Screen;

describe("clampPopup", () => {
  test("moves a popup left by its contents' overrun, though the container itself fits", async () => {
    const popup = popupWithMenu();
    clampPopup(screen, popup, 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    // the menu's right edge (438) comes to 10 px inside the screen's 393
    expect(popup.style.left).toBe(`${345 - (438 - 383)}px`);
    expect(popup.style.top).toBe("613px");
  });

  test("leaves a popup whose contents fit where it is", async () => {
    const popup = UIBase.createElement("container-x") as UIBase;
    place(popup, 40, 40, 100, 100);
    popup.style.left = "40px";
    clampPopup(screen, popup, 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(popup.style.left).toBe("40px");
  });

  test("does not count what a clipping element hides", async () => {
    const popup = UIBase.createElement("container-x") as UIBase;
    place(popup, 40, 40, 300, 300);
    popup.style.left = "40px";
    popup.style.top = "40px";
    const frame = document.createElement("div");
    frame.style.overflow = "hidden";
    place(frame, 40, 40, 300, 300);
    // a scrolled grid far taller than its frame
    const rows = document.createElement("div");
    place(rows, 40, 40, 300, 5000);
    frame.appendChild(rows);
    popup.shadow.appendChild(frame);
    // computed style is read only for an attached element
    document.body.appendChild(popup);
    clampPopup(screen, popup, 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(popup.style.top).toBe("40px");
    popup.remove();
  });
});
