import { afterEach, beforeAll, describe, expect, test } from "vitest";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
} from "../scripts/path-controller/util/simple_events";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";
import { UIBase } from "../scripts/core/ui_base";
import type { PanZoomContainer } from "../scripts/widgets/ui_panzoom";
import { BoxSelectModalHandler, BoxSelectModalOp } from "../scripts/editors/nodeeditor/gesture_ops";
import type { NodeGraphView } from "../scripts/editors/nodeeditor/nodegraphview";
import "../scripts/pathux";

// a second touch on a pan-zoom container pinches it, whether the first touch started a gesture or
// nothing

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
});

function touch(type: string, pointerId: number, x: number, y = 0) {
  return new PointerEvent(type, {
    pointerId,
    pointerType: "touch",
    clientX    : x,
    clientY    : y,
    bubbles    : true,
    composed   : true,
    cancelable : true,
  });
}

function setup() {
  const screen = document.createElement("div");
  screen.setPointerCapture = () => {};
  screen.releasePointerCapture = () => {};
  document.body.appendChild(screen);
  const ctx = { state: {}, api: {}, screen } as unknown as ContextLike;
  (ctx as unknown as { toolstack: ToolStack }).toolstack = new ToolStack(ctx);

  const pz = UIBase.createElement("panzoom-x") as unknown as PanZoomContainer;
  pz.ctx = ctx as never;
  document.body.appendChild(pz);
  pz.checkInit();
  pz.setTransform(1, [0, 0]);
  return { ctx, screen, pz };
}

const settle = () => new Promise((accept) => setTimeout(accept, 0));

describe("PanZoomContainer", () => {
  test("two touches on it pinch the view", async () => {
    const { ctx, screen, pz } = setup();
    pz.dispatchEvent(touch("pointerdown", 1, 0));
    pz.dispatchEvent(touch("pointerdown", 2, 100));
    await settle();
    expect(ctx.toolstack.activeHandler).toBeDefined();

    screen.dispatchEvent(touch("pointermove", 1, -50));
    screen.dispatchEvent(touch("pointermove", 2, 150));
    expect(pz.transform.scale).toBeCloseTo(2);
  });

  test("a touch lifted while the container was removed does not pair with the next one", async () => {
    const { ctx, pz } = setup();
    pz.dispatchEvent(touch("pointerdown", 1, 0));
    pz.remove();
    document.body.appendChild(pz);

    pz.dispatchEvent(touch("pointerdown", 2, 100));
    await settle();
    expect(ctx.toolstack.activeHandler).toBeUndefined();
  });
});

describe("the node editor's gestures", () => {
  test("a second touch during a box select hands both fingers to the pinch", async () => {
    const { ctx, screen, pz } = setup();
    const view = { panzoom: pz } as unknown as NodeGraphView;
    const press = touch("pointerdown", 1, 0);
    const handler = new BoxSelectModalHandler(view, press);
    await ctx.toolstack.execTool(ctx, new BoxSelectModalOp(), press, { handler });
    expect(handler.running).toBe(true);

    screen.dispatchEvent(touch("pointerdown", 2, 100));
    await settle();
    await settle();
    expect(handler.running).toBe(false);
    expect(ctx.toolstack.activeHandler).toBeDefined();

    screen.dispatchEvent(touch("pointermove", 2, 200));
    expect(pz.transform.scale).toBeCloseTo(2);
  });
});
