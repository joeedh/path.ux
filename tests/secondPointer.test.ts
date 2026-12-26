import { afterEach, beforeAll, describe, expect, test } from "vitest";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
  pushPointerModal,
} from "../scripts/path-controller/util/simple_events";
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import { ToolHandler } from "../scripts/path-controller/toolsys/toolhandler";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import type { HandedPointer } from "../scripts/path-controller/util/extra_pointers";
import { PinchViewHandler, PinchViewOp } from "../scripts/widgets/ui_pinch";
import "../scripts/pathux";

// D2: in pointer mode only the modal's own pointer reaches its on_pointer* handlers. A second
// pointer's press is offered to on_extrapointerdown before any element hears it, and a claimed
// pointer is routed by id. A hand-over ends one gesture and starts the next with both pointers

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
});

function pointer(type: string, pointerId: number, x = 0, y = 0, pointerType = "touch") {
  return new PointerEvent(type, {
    pointerId,
    pointerType,
    clientX : x,
    clientY : y,
    bubbles : true,
    composed: true,
  });
}

/** An element whose pointer capture is recorded, as happy-dom's may throw. */
function captureTarget() {
  const elem = document.createElement("div");
  document.body.appendChild(elem);
  const captured = new Set<number>();
  elem.setPointerCapture = (id: number) => void captured.add(id);
  elem.releasePointerCapture = (id: number) => void captured.delete(id);
  elem.hasPointerCapture = (id: number) => captured.has(id);
  return { elem, captured };
}

describe("routing by pointer id", () => {
  test("another pointer's events on the element do not reach on_pointer*", () => {
    const { elem } = captureTarget();
    const moves: number[] = [];
    pushPointerModal({ on_pointermove: (e: PointerEvent) => moves.push(e.pointerId) }, elem, 1);

    elem.dispatchEvent(pointer("pointermove", 1));
    elem.dispatchEvent(pointer("pointermove", 2));
    expect(moves).toEqual([1]);
  });

  test("a claim beats a widget that stops the press, and the claimed pointer is routed", () => {
    const { elem, captured } = captureTarget();
    const widget = document.createElement("button");
    document.body.appendChild(widget);
    const widgetHeard: string[] = [];
    for (const type of ["pointerdown", "pointermove", "pointerup"]) {
      widget.addEventListener(type, (e) => {
        widgetHeard.push(type);
        e.stopPropagation();
      });
    }

    const log: string[] = [];
    pushPointerModal(
      {
        on_extrapointerdown: (e: PointerEvent) => {
          log.push(`down ${e.pointerId}`);
          return true;
        },
        on_extrapointermove: (e: PointerEvent) => log.push(`move ${e.pointerId}`),
        on_extrapointerup  : (e: PointerEvent) => log.push(`${e.type} ${e.pointerId}`),
      },
      elem,
      1
    );

    widget.dispatchEvent(pointer("pointerdown", 2));
    expect(captured.has(2)).toBe(true);
    widget.dispatchEvent(pointer("pointermove", 2));
    widget.dispatchEvent(pointer("pointerup", 2));

    expect(widgetHeard).toEqual([]);
    expect(log).toEqual(["down 2", "move 2", "pointerup 2"]);
    expect(captured.has(2)).toBe(false);
  });

  test("a pointer the set does not claim reaches the widget", () => {
    const { elem } = captureTarget();
    const widget = document.createElement("button");
    document.body.appendChild(widget);
    let heard = 0;
    widget.addEventListener("pointerdown", () => heard++);
    let offered = 0;
    pushPointerModal(
      {
        on_extrapointerdown: () => {
          offered++;
          return false;
        },
      },
      elem,
      1
    );

    widget.dispatchEvent(pointer("pointerdown", 2));
    expect([offered, heard]).toEqual([1, 1]);
  });

  test("a claimed pointer's cancel reaches on_extrapointerup and leaves the modal up", () => {
    const { elem } = captureTarget();
    const log: string[] = [];
    const state = pushPointerModal(
      {
        on_extrapointerdown: () => true,
        on_extrapointerup  : (e: PointerEvent) => log.push(e.type),
        on_pointercancel   : () => log.push("own cancel"),
      },
      elem,
      1
    );

    elem.dispatchEvent(pointer("pointerdown", 2));
    window.dispatchEvent(pointer("pointercancel", 2));
    expect(log).toEqual(["pointercancel"]);
    expect(modalstack.includes(state)).toBe(true);
  });
});

describe("a pointer capture that fails", () => {
  test("releases the pointers a hand-over claimed when the modal falls back", () => {
    const { elem, captured } = captureTarget();
    elem.setPointerCapture = (id: number) => {
      if (id === 1) {
        throw new Error("no such pointer");
      }
      captured.add(id);
    };
    pushPointerModal({}, elem, 1, true, "touch", [2]);
    expect(captured.has(2)).toBe(false);
  });
});

const ctx = { state: {}, api: {}, toolstack: undefined, screen: {} } as unknown as ContextLike;

/** An undoable op whose gesture claims a second touch. */
class StrokeLikeOp extends ToolOp {
  undone = false;

  static tooldef() {
    return {
      toolpath: "test_second_pointer.stroke",
      uiname  : "Stroke",
      modal   : StrokeLikeHandler,
      inputs  : {},
      outputs : {},
    };
  }

  undoPre() {}

  undo() {
    this.undone = true;
  }

  exec() {}
}

class StrokeLikeHandler extends ToolHandler<StrokeLikeOp> {
  handedTo: Promise<boolean> | undefined;
  pinch = new PinchViewHandler();

  override on_extrapointerdown(e: PointerEvent) {
    const pointers: HandedPointer[] = [
      { pointerId: this.ownPointer!.id, pointerType: "touch", x: 0, y: 0 },
      { pointerId: e.pointerId, pointerType: "touch", x: e.clientX, y: e.clientY },
    ];
    const stack = this.ctx!.toolstack as unknown as ToolStack;
    this.handedTo = stack.handOver(this.ctx!, this, new PinchViewOp(), this.pinch, pointers);
    return true;
  }

  override on_pointerup() {
    this.end();
  }
}

function setup() {
  const { elem, captured } = captureTarget();
  (ctx as unknown as { screen: unknown }).screen = elem;
  const ts = new ToolStack(ctx);
  (ctx as unknown as { toolstack: unknown }).toolstack = ts;
  const view = { panX: 0, panY: 0, zoom: 1 };
  const host = {
    getView: () => ({ ...view }),
    setView: (panX: number, panY: number, zoom: number) =>
      Object.assign(view, { panX, panY, zoom }),
  };
  /** Presses with pointer 1, which starts the stroke. */
  const press = async () => {
    const op = new StrokeLikeOp();
    const handler = new StrokeLikeHandler();
    handler.pinch.host = host;
    await ts.execTool(ctx, op, pointer("pointerdown", 1) as PointerEvent, { handler });
    return { op, handler };
  };
  return { elem, captured, ts, view, host, press };
}

describe("ToolStack.handOver", () => {
  test("a second touch cancels the gesture, its undo runs, and the next one holds both pointers", async () => {
    const { elem, captured, ts, press } = setup();
    const { op, handler } = await press();

    elem.dispatchEvent(pointer("pointerdown", 2, 100, 0));
    expect(await handler.handedTo).toBe(true);

    expect(handler.cancelled).toBe(true);
    expect(op.undone).toBe(true);
    expect(ts.length).toBe(0);
    expect(handler.pinch.running).toBe(true);
    expect([...captured].sort()).toEqual([1, 2]);
  });

  test("a finger lifted during the gap starts nothing and releases both pointers", async () => {
    const { elem, captured, view, press } = setup();
    const { handler } = await press();

    elem.dispatchEvent(pointer("pointerdown", 2, 100, 0));
    window.dispatchEvent(pointer("pointerup", 2, 100, 0));

    expect(await handler.handedTo).toBe(false);
    expect(handler.pinch.running).toBeFalsy();
    expect(modalstack).toHaveLength(0);
    expect(captured.size).toBe(0);
    expect(view).toEqual({ panX: 0, panY: 0, zoom: 1 });
  });
});

describe("PinchViewOp", () => {
  async function pinch() {
    const env = setup();
    const { handler } = await env.press();
    env.elem.dispatchEvent(pointer("pointerdown", 2, 100, 0));
    await handler.handedTo;
    return { ...env, pinch: handler.pinch };
  }

  test("spreading the fingers zooms about their centroid", async () => {
    const { elem, view } = await pinch();
    // the centroid stays at (50, 0) and the distance doubles
    elem.dispatchEvent(pointer("pointermove", 1, -50, 0));
    elem.dispatchEvent(pointer("pointermove", 2, 150, 0));

    expect(view.zoom).toBeCloseTo(2);
    // the document point under the centroid, 50, is still under it
    expect((50 - view.panX) / view.zoom).toBeCloseTo(50);
  });

  test("moving both fingers pans by the centroid, and a lift keeps the view", async () => {
    const { elem, view, pinch: handler } = await pinch();
    elem.dispatchEvent(pointer("pointermove", 1, 10, 20));
    elem.dispatchEvent(pointer("pointermove", 2, 110, 20));
    elem.dispatchEvent(pointer("pointerup", 2, 110, 20));

    expect(handler.running).toBe(false);
    expect(view).toEqual({ panX: 10, panY: 20, zoom: 1 });
  });

  test("a cancel puts the view back", async () => {
    const { elem, view } = await pinch();
    elem.dispatchEvent(pointer("pointermove", 2, 300, 0));
    elem.dispatchEvent(pointer("pointercancel", 1));

    expect(view).toEqual({ panX: 0, panY: 0, zoom: 1 });
  });
});
