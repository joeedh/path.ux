import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
  pushModalLight,
  pushPointerModal,
  singleMouseEvent,
} from "../../scripts/path-controller/util/simple_events";
import { ToolOp } from "../../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../../scripts/path-controller/toolsys/toolstack";
import type { ContextLike } from "../../scripts/path-controller/controller/controller_abstract";
import { UIBase } from "../../scripts/core/ui_base";
import "../../scripts/pathux";

// A cancelled pointer ends the modal it started at once, through the handler set's cancel path,
// and never through its release handlers

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
});

function pointerEvent(type: string, pointerId = 1, pointerType = "touch") {
  return new PointerEvent(type, { pointerId, pointerType, bubbles: true, composed: true });
}

function cancelOnWindow(type = "pointercancel", pointerId = 1) {
  const e = type === "touchcancel" ? new Event("touchcancel") : pointerEvent(type, pointerId);
  window.dispatchEvent(e);
}

/** An element whose pointer capture always succeeds, as happy-dom's may not. */
function captureTarget() {
  const elem = document.createElement("div");
  document.body.appendChild(elem);
  elem.setPointerCapture = () => {};
  elem.releasePointerCapture = () => {};
  return elem;
}

describe("the modal layer", () => {
  test("a set with only release handlers is popped, and the next release commits nothing", () => {
    const log: string[] = [];
    const state = pushModalLight({
      on_pointerup: () => log.push("up"),
      on_mouseup  : () => log.push("mouseup"),
    });

    cancelOnWindow();
    expect(modalstack.includes(state)).toBe(false);

    window.dispatchEvent(pointerEvent("pointerup"));
    window.dispatchEvent(new MouseEvent("mouseup"));
    expect(log).toEqual([]);
  });

  test("a touchcancel ends a set with an on_mouseup and never calls it", () => {
    const log: string[] = [];
    const state = pushModalLight({
      on_mouseup: () => log.push("mouseup"),
      on_cancel: () => {
        log.push("cancel");
        popModalLight(state);
      },
    });

    cancelOnWindow("touchcancel");
    expect(log).toEqual(["cancel"]);
    expect(modalstack.length).toBe(0);
  });

  test("a set's cancel handler runs once for a pointercancel then a touchcancel", () => {
    let calls = 0;
    // a set that leaves itself up, so the second event finds it still live
    pushModalLight({
      on_pointercancel: () => {
        calls++;
      },
    });

    cancelOnWindow("pointercancel");
    cancelOnWindow("touchcancel");
    expect(calls).toBe(1);
  });

  test("in pointer mode a cancel runs once for a pointercancel then a lost capture", () => {
    const elem = captureTarget();
    let calls = 0;
    pushPointerModal({ on_pointercancel: () => calls++ }, elem, 7);

    elem.dispatchEvent(pointerEvent("pointercancel", 7));
    elem.dispatchEvent(pointerEvent("lostpointercapture", 7));
    expect(calls).toBe(1);
  });

  test("in pointer mode a lost capture before the release is a cancel", () => {
    const elem = captureTarget();
    const log: string[] = [];
    const state = pushPointerModal(
      {
        on_pointerup: () => log.push("up"),
        on_cancel: () => {
          log.push("cancel");
          popModalLight(state);
        },
      },
      elem,
      3
    );

    elem.dispatchEvent(pointerEvent("lostpointercapture", 3));
    expect(log).toEqual(["cancel"]);
  });

  test("the lost capture that follows a release is not a cancel", () => {
    const elem = captureTarget();
    const log: string[] = [];
    pushPointerModal(
      { on_pointerup: () => log.push("up"), on_cancel: () => log.push("cancel") },
      elem,
      3
    );

    elem.dispatchEvent(pointerEvent("pointerup", 3));
    elem.dispatchEvent(pointerEvent("lostpointercapture", 3));
    expect(log).toEqual(["up"]);
  });

  test("in pointer mode another pointer's cancel is ignored", () => {
    const elem = captureTarget();
    let calls = 0;
    pushPointerModal({ on_cancel: () => calls++ }, elem, 3);

    cancelOnWindow("pointercancel", 4);
    expect(calls).toBe(0);
  });

  test("a pen's modal ignores a palm's touchcancel", () => {
    const elem = captureTarget();
    let calls = 0;
    pushPointerModal({ on_cancel: () => calls++ }, elem, 3);

    elem.dispatchEvent(pointerEvent("pointermove", 3, "pen"));
    cancelOnWindow("touchcancel");
    expect(calls).toBe(0);
  });

  test("a pen modal seeded at its press ignores a palm's touchcancel before the pen moves", () => {
    const elem = captureTarget();
    let calls = 0;
    pushPointerModal({ on_cancel: () => calls++ }, elem, 3, true, "pen");

    cancelOnWindow("touchcancel");
    expect(calls).toBe(0);
  });

  test("a touchcancel reaches an on_pointercancel that filters its pointer as that pointer", () => {
    for (const then of ["pointercancel", "nothing"]) {
      const elem = captureTarget();
      const seen: [string, number][] = [];
      const state = pushPointerModal(
        {
          // as paint's ops do: another pointer's cancel is not this gesture's
          on_pointercancel: (e: PointerEvent) => {
            if (e instanceof PointerEvent && e.pointerId === 7) {
              seen.push([e.type, e.pointerId]);
              popModalLight(state);
            }
          },
        },
        elem,
        7
      );

      cancelOnWindow("touchcancel");
      if (then === "pointercancel") {
        cancelOnWindow("pointercancel", 7);
      }

      expect(seen).toEqual([["pointercancel", 7]]);
      expect(modalstack.length).toBe(0);
    }
  });

  test("a lost capture reaches on_pointercancel as the modal's own pointer", () => {
    const elem = captureTarget();
    const seen: [string, number][] = [];
    const state = pushPointerModal(
      {
        on_pointercancel: (e: PointerEvent) => {
          seen.push([e.type, e.pointerId]);
          popModalLight(state);
        },
      },
      elem,
      5
    );

    elem.dispatchEvent(pointerEvent("lostpointercapture", 5));
    expect(seen).toEqual([["pointercancel", 5]]);
  });

  test("a widget modal over a tool modal cancels first, and nothing pops out of order", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const order: string[] = [];
    const tool = pushModalLight({
      on_cancel: () => {
        order.push("tool");
        popModalLight(tool);
      },
    });
    const widget = pushModalLight({
      on_cancel: () => {
        order.push("widget");
        popModalLight(widget);
      },
    });

    cancelOnWindow();

    expect(order).toEqual(["widget", "tool"]);
    expect(modalstack.length).toBe(0);
    expect(warn).not.toHaveBeenCalledWith("Error in popModalLight; called in wrong order");
    warn.mockRestore();
  });

  test("a cancelled touch is no mouseup to singleMouseEvent", () => {
    const log: string[] = [];
    singleMouseEvent(() => log.push("up"), "mouseup");
    singleMouseEvent(() => log.push("cancel"), "cancel");

    cancelOnWindow("touchcancel");
    expect(log).toEqual(["cancel"]);
    window.dispatchEvent(new MouseEvent("mouseup"));
  });
});

describe("UIBase.pushModal", () => {
  test("a widget's set with no cancel path is ended through the widget", () => {
    const widget = UIBase.createElement("container-x") as UIBase;
    document.body.appendChild(widget);
    let ups = 0;
    widget.pushModal({ on_pointerup: () => ups++ });

    cancelOnWindow();
    expect(widget.modalRunning).toBe(false);
    window.dispatchEvent(pointerEvent("pointerup"));
    expect(ups).toBe(0);
  });
});

const ctx = { state: {}, api: {}, toolstack: undefined, screen: {} } as unknown as ContextLike;

/** An undoable modal op that commits on release. */
class DragOp extends ToolOp {
  cancelled: boolean | undefined;
  undone = false;
  committed = false;

  static tooldef() {
    return {
      toolpath: "test_touch_cancel.drag",
      uiname  : "Drag",
      is_modal: true,
      inputs  : {},
      outputs : {},
    };
  }

  undoPre() {}

  undo() {
    this.undone = true;
  }

  exec() {}

  on_pointerup() {
    this.committed = true;
    this.modalEnd(false);
  }

  override modalEnd(was_cancelled?: boolean) {
    this.cancelled ??= !!was_cancelled;
    super.modalEnd(was_cancelled);
  }
}

describe("ToolOp", () => {
  test("an op with no on_pointercancel ends cancelled, and its undoable step is taken back", async () => {
    const screen = captureTarget();
    (ctx as unknown as { screen: unknown }).screen = screen;
    const ts = new ToolStack(ctx);
    (ctx as unknown as { toolstack: unknown }).toolstack = ts;

    const op = new DragOp();
    await ts.execTool(ctx, op, pointerEvent("pointerdown", 9) as PointerEvent);
    expect(op.modalRunning).toBe(true);

    screen.dispatchEvent(pointerEvent("pointercancel", 9));
    await new Promise((accept) => setTimeout(accept, 0));

    expect(op.cancelled).toBe(true);
    expect(op.committed).toBe(false);
    expect(op.undone).toBe(true);
    expect(modalstack.length).toBe(0);
  });

  test("a pen stroke's op ignores a palm's touchcancel that comes before the pen moves", async () => {
    const screen = captureTarget();
    (ctx as unknown as { screen: unknown }).screen = screen;
    const ts = new ToolStack(ctx);
    (ctx as unknown as { toolstack: unknown }).toolstack = ts;

    const op = new DragOp();
    await ts.execTool(ctx, op, pointerEvent("pointerdown", 9, "pen") as PointerEvent);
    cancelOnWindow("touchcancel");
    expect(op.modalRunning).toBe(true);

    screen.dispatchEvent(pointerEvent("pointerup", 9, "pen"));
    expect(op.committed).toBe(true);
  });
});
