import { afterEach, describe, expect, test, vi } from "vitest";
import { box, leftRight, pointer } from "./support";
import { createMenu } from "../../scripts/menu/menu_ops";
import { menuWrangler } from "../../scripts/menu/wrangler";
import { AreaDragTool } from "../../scripts/screen/FrameManager_ops";
import { modalstack } from "../../scripts/path-controller/util/simple_events";

// A menu row acts on its press, so the tool it starts also hears the release of that press

afterEach(() => {
  menuWrangler.menustack = [];
  menuWrangler.screen = undefined;
  vi.restoreAllMocks();
});

/** Two tiles, and the press of a menu row that runs `tool`. The button is still down. */
function pressRow(tool: "splitTool" | "removeAreaTool" | "hintPickerTool" | "areaDragTool") {
  const { screen, left, right } = leftRight();
  screen.sareas.active = left;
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

describe("the help picker started from a menu row", () => {
  test("outlives the release of the row, and ends with a press on empty space", () => {
    document.elementFromPoint = () => null;
    pressRow("hintPickerTool");
    send("pointermove", 22, 20);
    send("pointerup", 22, 20);
    expect(modalstack).toHaveLength(1);
    send("pointerdown", 100, 380);
    send("pointerup", 100, 380);
    expect(modalstack).toHaveLength(0);
  });
});

describe("areaDragTool started from a menu row", () => {
  /** Stands in for the layout happy-dom lacks: every point past x = 500 is on one drop box. */
  function dropBoxes() {
    const ends: unknown[] = [];
    vi.spyOn(AreaDragTool.prototype, "getActiveBox").mockImplementation(function (
      this: AreaDragTool,
      x
    ) {
      return x > 500 ? this.boxes[0] : undefined;
    });
    vi.spyOn(AreaDragTool.prototype, "doSplit").mockImplementation((box) => void ends.push(box));
    return ends;
  }

  test("outlives the release of the row, even on a drop box", () => {
    const drops = dropBoxes();
    pressRow("areaDragTool");
    send("pointermove", 600, 20);
    send("pointermove", 602, 20);
    send("pointerup", 602, 20);
    expect(modalstack).toHaveLength(1);
    expect(drops).toHaveLength(0);

    send("pointermove", 800, 380);
    send("pointerdown", 800, 380);
    send("pointerup", 800, 380);
    expect(modalstack).toHaveLength(0);
    expect(drops).toHaveLength(1);
  });

  test("ends with a tap on empty space, which sends no move", () => {
    const drops = dropBoxes();
    pressRow("areaDragTool");
    send("pointerup", 20, 20);
    send("pointerdown", 20, 20);
    expect(modalstack).toHaveLength(1);
    send("pointerup", 20, 20);
    expect(modalstack).toHaveLength(0);
    expect(drops).toHaveLength(0);
  });

  test("still ends with the release of a drag", () => {
    const drops = dropBoxes();
    for (const [x, count] of [
      [300, 0],
      [800, 1],
    ]) {
      pressRow("areaDragTool");
      send("pointermove", 30, 20);
      send("pointermove", x, 380);
      send("pointerup", x, 380);
      expect(modalstack).toHaveLength(0);
      expect(drops).toHaveLength(count);
    }
  });
});
