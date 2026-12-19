import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import cconst from "../scripts/config/const";
import { UIBase } from "../scripts/core/ui_base";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_widgets";
import { Menu } from "../scripts/menu/menu";
import { MenuWrangler } from "../scripts/menu/wrangler";
import type { Screen } from "../scripts/screen/FrameManager";

// On a phone the wrangler ends the menus at a press outside them. A press on a menu's own row is
// left to the row, which runs it

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

afterEach(() => {
  cconst.mobile = "auto";
});

/** A wrangler with one open menu, over a screen whose pick finds a widget under every point. */
function setUp() {
  cconst.mobile = true;
  const wrangler = new MenuWrangler();
  const under = UIBase.createElement("rowframe-x");
  wrangler.screen = { pickElement: () => under } as unknown as Screen;
  const menu = UIBase.createElement("menu-x") as unknown as Menu;
  wrangler.pushMenu(menu);
  const ended = vi.spyOn(wrangler, "endMenus").mockImplementation(() => {});
  return { wrangler, menu, ended };
}

/** Dispatches a touch pointerdown on `target`, handing it to the wrangler as the window would. */
function press(wrangler: MenuWrangler, target: EventTarget) {
  const event = new PointerEvent("pointerdown", { bubbles: true, composed: true, cancelable: true });
  target.addEventListener("pointerdown", (e) => wrangler.on_pointerdown(e as PointerEvent), {
    once: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe("a press on a phone while a menu is open", () => {
  test("on the menu's own row leaves the menu open and the press to the row", () => {
    const { wrangler, menu, ended } = setUp();
    const row = document.createElement("span");
    menu.shadowRoot!.appendChild(row);
    document.body.appendChild(menu as unknown as Node);

    const event = press(wrangler, row);
    expect(ended).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    (menu as unknown as HTMLElement).remove();
  });

  test("outside the menu ends it and goes no further", () => {
    const { wrangler, ended } = setUp();
    const outside = document.createElement("div");
    document.body.appendChild(outside);

    const event = press(wrangler, outside);
    expect(ended).toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
    outside.remove();
  });
});
