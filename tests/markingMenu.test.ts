import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolOp, UndoFlags, type CanRunResult } from "../scripts/path-controller/toolsys/toolop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import { setRefusalReporter } from "../scripts/path-controller/toolsys/refusal";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { getMeta, StdUXMeta } from "../scripts/core/base/ui_meta_tags";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import { MarkingMenu, MarkingMenuHandler } from "../scripts/menu/marking_menu";
import { machine, row, statesOf } from "../scripts/uxmodel/machine";
import { machineIssues } from "../scripts/uxmodel/machine_issues";
import { TOUCH } from "../scripts/uxmodel/library";
import "../scripts/pathux";

// The marking menu: the press as a state machine the UX model checks, what is prepared and
// what stays frozen, and the question asked again at the release

const model = { reason: undefined as string | undefined };
const ran: string[] = [];

class PanTool extends ToolOp {
  static tooldef() {
    return { uiname: "Pan", toolpath: "marks.pan", undoflag: UndoFlags.NO_UNDO, inputs: {} };
  }
  exec() {
    ran.push("marks.pan");
  }
}

class FitTool extends ToolOp {
  static tooldef() {
    return { uiname: "Fit", toolpath: "marks.fit", undoflag: UndoFlags.NO_UNDO, inputs: {} };
  }
  static canRun(): CanRunResult {
    return model.reason === undefined ? true : { reason: model.reason };
  }
  exec() {
    ran.push("marks.fit");
  }
}

// the handle is centred at (60, 500) on the 1024 x 768 page, so Pan stands over it and Fit beside
const CENTRE = [60, 500];
const PAN = [60, 300];
const FIT = [300, 490];
const NOWHERE = [60, 700];

const pointer = (type: string, [x, y]: number[]) =>
  new PointerEvent(type, {
    clientX    : x,
    clientY    : y,
    pointerId  : 1,
    pointerType: "touch",
    button     : 0,
    bubbles    : true,
    cancelable : true,
  });

const settle = async () => {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve();
  }
};

let menu: MarkingMenu;
let handle: HTMLElement;
let stack: ToolStack;
const tap = vi.fn();

beforeAll(() => {
  // no icon sheet loads here, so each gets a stand-in image
  for (const sheet of (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets) {
    sheet.image ||= { src: "" };
  }
});

beforeEach(() => {
  vi.useFakeTimers();
  model.reason = undefined;
  ran.length = 0;
  tap.mockClear();
  const registry = new ToolRegistry(undefined, "marking_menu_registry");
  registry.register(PanTool as never);
  registry.register(FitTool as never);
  const api = new DataAPI();
  api.registries = [...api.registries, registry];
  stack = new ToolStack();
  const ctx = { api, toolstack: stack, toLocked: () => ctx };
  const bar = UIBase.createElement("container-x") as UIBase;
  bar.ctx = ctx as never;
  document.body.appendChild(bar);
  handle = document.createElement("div");
  handle.getBoundingClientRect = () => new DOMRect(CENTRE[0] - 40, CENTRE[1] - 25, 80, 50);
  bar.shadow.appendChild(handle);
  menu = UIBase.createElement("marking-menu-x") as unknown as MarkingMenu;
  menu.slots = () => [
    { toolpath: "marks.pan()", label: "Pan", icon: 1, description: "Moves the picture." },
    { toolpath: "marks.fit()", label: "Fit", icon: 2 },
  ];
  menu.attach(bar, handle, tap);
});

afterEach(() => {
  menu.detach();
  document.body.replaceChildren();
  vi.useRealTimers();
});

const pressNow = () => (menu as unknown as { press: MarkingMenuHandler | undefined }).press;
const slotEl = (name: string) =>
  menu.shadow.querySelector<HTMLElement>(`[data-marking-slot="${name}"]`)!;
const marked = () =>
  menu.shadow.querySelector("[data-marked]")?.getAttribute("data-marking-slot") ?? undefined;

async function press() {
  handle.dispatchEvent(pointer("pointerdown", CENTRE));
  await settle();
  return pressNow()!;
}

/**
 * The press as the UX model's machine. A finger held still opens the fan, as one that moves does;
 * the menu's own work is a `does`, and only a release on a slot runs a command.
 */
const PressMachine = machine("marking_menu.press", "idle", [
  row("idle", "press", "pressed"),
  row("pressed", "release", "idle", { does: "tap" }),
  row("pressed", "hold", "open", { does: "open" }),
  row("pressed", "move", "open", { does: "open" }),
  row("pressed", "cancel", "idle", { restores: true }),
  row("pressed", "key:Escape", "idle", { restores: true }),
  row("open", "move", "open", { does: "mark" }),
  row("open", "release", "idle", { does: "runMarked" }),
  row("open", "cancel", "idle", { restores: true }),
  row("open", "key:Escape", "idle", { restores: true }),
]);

describe("the press", () => {
  test("as a machine, the UX model finds no fault in it for a finger", () => {
    const faults = machineIssues(PressMachine, TOUCH).filter((i) => i.kind !== "inert-row");
    expect(faults).toEqual([]);
  });

  test("the handler is that machine: each row leads where the table says and does what it names", async () => {
    const stateNow = () => (pressNow() === undefined ? "idle" : menu.isOpen ? "open" : "pressed");
    const send = async (on: string) => {
      const gesture = pressNow();
      if (on === "press") await press();
      if (on === "hold") vi.advanceTimersByTime(250);
      if (on === "move") gesture!.on_pointermove(pointer("pointermove", PAN));
      if (on === "release") gesture!.on_pointerup(pointer("pointerup", PAN));
      if (on === "cancel") gesture!.on_cancel();
      if (on === "key:Escape") gesture!.on_keydown({ key: "Escape" } as KeyboardEvent);
      await settle();
    };
    const reach: Record<string, string[]> = {
      idle   : [],
      pressed: ["press"],
      open   : ["press", "move"],
    };
    expect(Object.keys(reach).sort()).toEqual(statesOf(PressMachine).sort());
    for (const t of PressMachine.transitions) {
      const name = `${t.from} --${t.on}--> ${t.to}`;
      for (const on of reach[t.from]) {
        await send(on);
      }
      expect(stateNow(), name).toBe(t.from);
      ran.length = 0;
      tap.mockClear();
      await send(t.on);
      expect(stateNow(), name).toBe(t.to);
      expect(tap, name).toHaveBeenCalledTimes(t.does === "tap" ? 1 : 0);
      expect(ran, name).toEqual(t.does === "runMarked" ? ["marks.pan"] : []);
      if (pressNow()) {
        await send("cancel");
      }
    }
  });

  test("a small move and a short press stay a tap", async () => {
    const gesture = await press();
    gesture.on_pointermove(pointer("pointermove", [CENTRE[0] + 8, CENTRE[1] + 8]));
    vi.advanceTimersByTime(200);
    expect(menu.isOpen).toBe(false);
    gesture.on_pointerup(pointer("pointerup", CENTRE));
    expect(tap).toHaveBeenCalledTimes(1);
  });

  test("the browser's click after a press is dropped, and a key's is not", () => {
    const click = vi.fn();
    handle.addEventListener("click", click);
    handle.dispatchEvent(new MouseEvent("click", { detail: 1 }));
    expect(click).not.toHaveBeenCalled();
    handle.click();
    expect(click).toHaveBeenCalledTimes(1);
  });

  test("a press adds no undo step and keeps the redo entries", async () => {
    const step = (name: string) =>
      new (class extends ToolOp {
        static tooldef() {
          return { uiname: name, toolpath: `marks.${name}`, inputs: {} };
        }
        undoPre() {}
        undo() {}
        redo() {}
      })();
    vi.useRealTimers();
    const ctx = menu.ctx as never;
    await stack.execTool(ctx, step("one") as never);
    await stack.execTool(ctx, step("two") as never);
    await stack.undo();
    const before = [stack.length, stack.cur];
    const gesture = await press();
    gesture.on_pointermove(pointer("pointermove", PAN));
    gesture.on_cancel();
    await settle();
    expect([stack.length, stack.cur]).toEqual(before);
  });
});

describe("the fan", () => {
  test("is built before the press, and opening it adds nothing to it", async () => {
    expect(slotEl("Pan")).toBeTruthy();
    const gesture = await press();
    const before = menu.shadow.innerHTML;
    const boxes = [slotEl("Pan"), slotEl("Fit")];
    const slots = vi.fn(menu.slots);
    menu.slots = slots;
    const exec = vi.spyOn(menu.ctx.api, "createTool");
    vi.advanceTimersByTime(250);
    // it shows in the same task, with nothing awaited, asked or built
    expect(menu.isOpen).toBe(true);
    expect(menu.style.visibility).toBe("visible");
    expect(menu.shadow.innerHTML).toBe(before);
    expect([slotEl("Pan"), slotEl("Fit")]).toEqual(boxes);
    expect(slots).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    gesture.end(true);
  });

  test("the direction marks a slot; the centre and the far side mark none", async () => {
    const gesture = await press();
    const at = (p: number[]) => {
      gesture.on_pointermove(pointer("pointermove", p));
      return marked();
    };
    expect(at(PAN)).toBe("Pan");
    expect(at(FIT)).toBe("Fit");
    expect(at([CENTRE[0] + 10, CENTRE[1]])).toBeUndefined();
    expect(at(NOWHERE)).toBeUndefined();
    gesture.on_pointerup(pointer("pointerup", CENTRE));
    await settle();
    expect(ran).toEqual([]);
    expect(tap).not.toHaveBeenCalled();
  });

  test("a refusal that changes while it is open leaves the slots alone until it closes", async () => {
    const gesture = await press();
    gesture.on_pointermove(pointer("pointermove", PAN));
    const box = slotEl("Fit");
    model.reason = "Nothing to fit.";
    menu.refresh();
    expect(slotEl("Fit")).toBe(box);
    expect(box.getAttribute("aria-disabled")).toBe("false");
    gesture.end(true);
    menu.refresh();
    expect(slotEl("Fit").getAttribute("aria-disabled")).toBe("true");
    expect(slotEl("Fit").style.left).toBe(box.style.left);
  });

  test("the release asks again, and a refusal then runs nothing and gives its reason", async () => {
    const reported: string[] = [];
    setRefusalReporter((refusal) => reported.push(refusal.reason));
    try {
      const gesture = await press();
      gesture.on_pointermove(pointer("pointermove", FIT));
      expect(marked()).toBe("Fit");
      model.reason = "Nothing to fit.";
      gesture.on_pointerup(pointer("pointerup", FIT));
      await settle();
      expect(ran).toEqual([]);
      expect(reported).toEqual(["Nothing to fit."]);
    } finally {
      setRefusalReporter(undefined as never);
    }
  });

  test("each slot's tag names its command", () => {
    const tools = getMeta(slotEl("Pan"), StdUXMeta)!.tools as { fullPath?: string }[];
    expect(tools.map((tool) => tool.fullPath)).toEqual(["marks.pan()"]);
  });
});
