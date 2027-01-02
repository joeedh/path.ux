import { afterEach, describe, expect, test } from "vitest";
import { box, leftRight, pointer } from "./support";
import { createMenu } from "../../scripts/menu/menu_ops";
import { menuWrangler } from "../../scripts/menu/wrangler";
import { modalstack } from "../../scripts/path-controller/util/simple_events";

// A menu row acts on its press, so the tool it starts also hears the release of that press

afterEach(() => {
  menuWrangler.menustack = [];
  menuWrangler.screen = undefined;
});

/** Two tiles, and the press of a menu row that runs `tool`. The button is still down. */
function pressRow(tool: "splitTool" | "removeAreaTool") {
  const { screen, left, right } = leftRight();
  const menu = createMenu(screen.ctx, "", [["Run", () => screen[tool]()]]);
  document.body.appendChild(menu);
  menuWrangler.pushMenu(menu);
  menu.items[0].dispatchEvent(pointer("pointerdown", 20, 20));
  return { screen, left, right };
}

const send = (type: string, x: number, y: number) => window.dispatchEvent(pointer(type, x, y));

describe.each([
  ["splitTool", 3],
  ["removeAreaTool", 1],
] as const)("%s started from a menu row", (tool, tiles) => {
  test("acts on the tile of the next press", () => {
    const { screen } = pressRow(tool);
    send("pointerup", 20, 20);
    expect(modalstack).toHaveLength(1);
    send("pointermove", 100, 380);
    send("pointerdown", 100, 380);
    expect(screen.sareas).toHaveLength(tiles);
    expect(modalstack).toHaveLength(0);
  });

  test("leaves the tile under the release of the row alone", () => {
    const { screen, left } = pressRow(tool);
    send("pointermove", 100, 380);
    send("pointerup", 100, 380);
    expect(screen.sareas).toHaveLength(2);

    send("pointermove", 800, 380);
    send("pointerdown", 800, 380);
    expect(screen.sareas).toHaveLength(tiles);
    expect(screen.sareas).toContain(left);
    expect(box(left)[3]).toBe(768);
  });

  test("acts on a press that no move came before", () => {
    const { screen } = pressRow(tool);
    send("pointerup", 20, 20);
    send("pointerdown", 100, 380);
    expect(screen.sareas).toHaveLength(tiles);
  });
});
