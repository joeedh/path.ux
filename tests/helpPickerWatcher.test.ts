import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ToolTipViewer, type HelpPickerWatcher } from "../scripts/screen/tooltip_viewer";
import { ToolTip } from "../scripts/widgets/ui_widgets2";
import type { Screen } from "../scripts/screen/FrameManager";
import "../scripts/pathux";

// what an app that starts the help picker with a watcher hears of the run

let under: HTMLElement | null = null;

beforeEach(() => {
  vi.spyOn(ToolTip, "show").mockImplementation(() => ({ end() {} }) as unknown as ToolTip);
  document.elementFromPoint = () => under;
});

afterEach(() => {
  under = null;
  vi.restoreAllMocks();
});

function control(title: string) {
  const elem = document.createElement("div");
  elem.title = title;
  return elem;
}

function pointer(type: string, pointerId = 1, pointerType = "touch") {
  return new PointerEvent(type, { pointerId, pointerType });
}

function start(watched = true) {
  const heard: string[] = [];
  const watcher: HelpPickerWatcher = {
    shown : (element, touch) => heard.push(`shown ${(element as HTMLElement).title} ${touch}`),
    hidden: () => heard.push("hidden"),
    ended : () => heard.push("ended"),
  };
  const tool = new ToolTipViewer({} as Screen, watched ? watcher : undefined);
  return { tool, heard };
}

describe("a help picker's watcher", () => {
  test("hears each help come up and go, and the end once", () => {
    const { tool, heard } = start();
    under = control("A");
    tool.on_pointerdown(pointer("pointerdown"));
    under = control("B");
    tool.on_pointermove(pointer("pointermove"));
    tool.on_pointerup(pointer("pointerup"));
    expect(heard).toEqual(["shown A true", "hidden", "shown B true", "hidden"]);

    under = null;
    tool.on_pointerdown(pointer("pointerdown"));
    tool.on_pointerup(pointer("pointerup"));
    tool.finish();
    expect(heard.slice(4)).toEqual(["ended"]);
  });

  test("hears a cancelled finger take the help down, and the picker stays", () => {
    const { tool, heard } = start();
    under = control("A");
    tool.on_pointerdown(pointer("pointerdown"));
    tool.on_pointercancel(pointer("pointercancel"));
    expect(heard).toEqual(["shown A true", "hidden"]);
  });

  test("hears help that two fingers leave up as hidden, and then the end", () => {
    vi.useFakeTimers();
    const { tool, heard } = start();
    under = control("A");
    tool.on_pointerdown(pointer("pointerdown", 1));
    tool.on_pointerdown(pointer("pointerdown", 2));
    tool.on_pointerup(pointer("pointerup", 1));
    tool.on_pointerup(pointer("pointerup", 2));
    expect(heard).toEqual(["shown A true", "hidden", "ended"]);
    vi.useRealTimers();
  });

  test("hears the end with the help still up", () => {
    const { tool, heard } = start();
    under = control("A");
    tool.on_pointermove(pointer("pointermove", 1, "mouse"));
    tool.finish();
    expect(heard).toEqual(["shown A false", "hidden", "ended"]);
  });

  test("may be left out", () => {
    const { tool, heard } = start(false);
    under = control("A");
    tool.on_pointerdown(pointer("pointerdown"));
    tool.on_pointerup(pointer("pointerup"));
    tool.finish();
    expect(heard).toEqual([]);
  });
});
