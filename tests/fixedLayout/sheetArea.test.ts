import { describe, expect, test } from "vitest";
import { FirstEditor, startApp } from "./app";
import { Editor } from "../../scripts/simple/editor";
import { AreaFlags } from "../../scripts/screen/ScreenArea";
import type { Screen } from "../../scripts/screen/FrameManager";
import { scrollAboveKeyboard } from "../../scripts/screen/keyboard_viewport";

// L2 of the touch shell plan: sheet areas, and popupArea's flag and configure

/** An editor that notes its flag and whether it was configured when its init ran. */
class WatchedEditor extends Editor {
  static define() {
    return { tagname: "sheet-test-watched-x", areaname: "sheet_test_watched", uiname: "Watched" };
  }

  configured = false;
  atInit: { flag: number; configured: boolean } | undefined;

  init() {
    this.atInit = { flag: this.flag, configured: this.configured };
    super.init();
  }
}
Editor.register(WatchedEditor);

/** A sheet 200 px high with a 40 px head, above a 60 px strip. */
function openSheet(screen: Screen) {
  return screen.popupArea(FirstEditor, {
    sheet: { height: 200, bottomInset: 60, headHeight: 40 },
    flag : AreaFlags.NO_HEADER,
  });
}

/** An area's box as [x, y, width, height]. */
function box(sarea: { pos?: unknown; size?: unknown }) {
  const pos = sarea.pos as ArrayLike<number>;
  const size = sarea.size as ArrayLike<number>;
  return [pos[0], pos[1], size[0], size[1]];
}

describe("popupArea's flag and configure", () => {
  test("both reach the editor before its init", () => {
    const state = startApp(true);
    const sarea = state.screen!.popupArea(WatchedEditor, {
      flag     : AreaFlags.NO_HEADER,
      configure: (area) => {
        (area as WatchedEditor).configured = true;
      },
    });
    const area = sarea.area as WatchedEditor;
    expect(area.atInit!.configured).toBe(true);
    expect(area.atInit!.flag & AreaFlags.NO_HEADER).toBeTruthy();
    expect(area.header!.isConnected).toBe(false);
  });

  test("a popup made without a sheet keeps today's frame", () => {
    const state = startApp(false);
    const sarea = state.screen!.popupArea(FirstEditor, { width: 300, height: 200 });
    expect(sarea.sheet).toBeUndefined();
    expect(sarea.style.boxShadow.replace(/\s+/g, "")).toBe("06px24pxrgba(0,0,0,0.45)");
    expect(sarea.style.borderWidth).toBe("1px");
    expect(sarea.style.borderStyle).toBe("solid");
    expect(sarea.chromeHeight).toBeGreaterThan(0);
  });
});

describe("a sheet", () => {
  test("spans the screen and sits on its bottom inset, also after a resize", () => {
    const state = startApp(true);
    const screen = state.screen!;
    const sarea = openSheet(screen);
    const [w, h] = [screen.size[0], screen.size[1]];

    expect(box(sarea)).toEqual([0, h - 60 - 200, w, 200]);
    expect(sarea.sheet!.head.isConnected).toBe(true);
    expect(sarea.chromeHeight).toBe(40);
    // the editor starts below the head
    expect(box(sarea.area!)).toEqual([0, h - 60 - 200 + 40, w, 160]);

    screen.on_resize([w, h], [w - 100, h - 50]);
    expect(box(sarea)).toEqual([0, h - 50 - 60 - 200, w - 100, 200]);
  });

  test("a new height or inset places it again", () => {
    const state = startApp(true);
    const screen = state.screen!;
    const sarea = openSheet(screen);
    const h = screen.size[1];

    sarea.sheet!.height = 300;
    expect(box(sarea)[1]).toBe(h - 60 - 300);
    sarea.sheet!.bottomInset = 0;
    expect(box(sarea)[1]).toBe(h - 300);
  });

  test("Escape hides it and keeps its editor; show brings it back; close removes it", () => {
    const state = startApp(true);
    const screen = state.screen!;
    const sarea = openSheet(screen);
    const area = sarea.area;

    sarea.on_keydown(new KeyboardEvent("keydown", { keyCode: 27 } as KeyboardEventInit));
    expect(sarea.hidden).toBe(true);
    expect(sarea.sheet!.shown).toBe(false);
    expect(screen.sareas).toContain(sarea);
    expect(sarea.area).toBe(area);

    sarea.sheet!.show();
    expect(sarea.hidden).toBe(false);
    sarea.sheet!.hide();
    expect(sarea.hidden).toBe(true);

    sarea.close();
    expect(screen.sareas).not.toContain(sarea);
    // a closed sheet no longer follows the screen
    screen.on_resize(screen.size, [screen.size[0] - 10, screen.size[1]]);
  });

  test("a hidden sheet is scrolled as it was when it shows again", () => {
    const state = startApp(true);
    const sarea = openSheet(state.screen!);
    const scroller = document.createElement("div");
    sarea.shadow.appendChild(scroller);
    scroller.scrollTop = 60;

    sarea.sheet!.hide();
    // a browser drops the offset of an element with no box, as a hidden sheet's are
    scroller.scrollTop = 0;
    sarea.sheet!.show();
    expect(scroller.scrollTop).toBe(60);
  });

  test("is not saved with the layout", () => {
    const state = startApp(true);
    const screen = state.screen!;
    const sarea = openSheet(screen);
    expect(screen.sareas).toContain(sarea);
    expect(screen.savedAreas).not.toContain(sarea);
  });

  test("its borders stay immovable under a fixed layout", () => {
    const state = startApp(true);
    const sarea = openSheet(state.screen!);
    for (const border of sarea._borders) {
      expect(border.movable).toBe(false);
    }
  });
});

describe("findScreenArea", () => {
  test("skips a hidden sheet, and nothing else", () => {
    const state = startApp(true);
    const screen = state.screen!;
    const mesh = screen.sareas[0];
    const sarea = openSheet(screen);
    const x = 10;
    const y = sarea.pos[1] + 10;

    expect(screen.findScreenArea(x, y)).toBe(sarea);
    sarea.sheet!.hide();
    expect(screen.findScreenArea(x, y)).toBe(mesh);

    // a hidden area that is not a sheet is still found, as before
    sarea.close();
    mesh.hidden = true;
    expect(screen.findScreenArea(x, y)).toBe(mesh);
    mesh.hidden = false;
  });
});

describe("a text field in a sheet", () => {
  test("is scrolled above the keyboard inside the sheet's editor", () => {
    const original = window.visualViewport;
    // the keyboard leaves the top 300 px of the window
    Object.defineProperty(window, "visualViewport", {
      value       : { offsetTop: 0, height: 300 },
      configurable: true,
    });
    try {
      const state = startApp(true);
      const sarea = openSheet(state.screen!);
      // the editor's scrolling column, across the area's shadow root as a real editor's is
      const column = document.createElement("div");
      column.style.overflowY = "auto";
      Object.defineProperty(column, "scrollHeight", { value: 1000 });
      Object.defineProperty(column, "clientHeight", { value: 160 });
      const field = document.createElement("input");
      field.getBoundingClientRect = () => ({ top: 380, bottom: 400 }) as DOMRect;
      column.appendChild(field);
      sarea.shadow.appendChild(column);

      scrollAboveKeyboard(field);
      expect(column.scrollTop).toBe(108);
    } finally {
      Object.defineProperty(window, "visualViewport", { value: original, configurable: true });
    }
  });
});
