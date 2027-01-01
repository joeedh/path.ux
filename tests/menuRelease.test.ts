import { afterEach, beforeAll, describe, expect, test } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import { Menu } from "../scripts/menu/menu";
import { menuWrangler } from "../scripts/menu/wrangler";
import "../scripts/pathux";

// A release over a menu row whose press began outside the menu: the end of a press-drag-release on a
// dropdown, and letting go of the button that opened a right-click menu

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

afterEach(() => {
  menuWrangler.menustack = [];
  menuWrangler.closeOnMouseUp = undefined;
  menuWrangler.screen = undefined;
});

/** Builds an open one-row menu and returns what it picked, with a way to send its row an event. */
function setUp(closeOnMouseUp?: boolean) {
  const menu = UIBase.createElement("menu-x") as unknown as Menu;
  if (closeOnMouseUp !== undefined) {
    menu.closeOnMouseUp = closeOnMouseUp;
  }
  const picked: unknown[] = [];
  menu.on_select = (id) => void picked.push(id);
  const row = menu.addItem("Close", "close") as unknown as HTMLElement;
  document.body.appendChild(menu as unknown as Node);
  menuWrangler.pushMenu(menu);

  const send = (type: string) =>
    row.dispatchEvent(
      new PointerEvent(type, { bubbles: true, composed: true, pointerType: "mouse" })
    );
  return { picked, send, menu };
}

describe("a pointer released over a menu row", () => {
  test("selects the row in a menu that takes a press-drag-release", () => {
    const { picked, send } = setUp();
    send("pointerup");
    expect(picked).toEqual(["close"]);
  });

  test("selects nothing in a menu with closeOnMouseUp off", () => {
    const { picked, send } = setUp(false);
    send("pointerup");
    expect(picked).toEqual([]);
  });

  test("selects the row when the press began in the menu, as on a submenu row", () => {
    const { picked, send, menu } = setUp(false);
    menuWrangler.screen = {} as never;
    (menu as unknown as HTMLElement).addEventListener(
      "pointerdown",
      (e) => menuWrangler.on_pointerdown(e as PointerEvent),
      { once: true }
    );
    (menu as unknown as HTMLElement).dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, composed: true })
    );
    expect(picked).toEqual([]);
    send("pointerup");
    expect(picked).toEqual(["close"]);
  });

  test("leaves a press on the row to select it with closeOnMouseUp off", () => {
    const { picked, send } = setUp(false);
    send("pointerdown");
    send("pointerup");
    expect(picked).toEqual(["close"]);
  });
});
