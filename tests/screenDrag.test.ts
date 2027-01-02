import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { keymap } from "../scripts/path-controller/util/events";
import { modalstack, popModalLight } from "../scripts/path-controller/util/simple_events";
import { DropZones, type DropZone } from "../scripts/screen/dock/drop_zones";
import { FrameDrag, GripDrag, PanelDrag } from "../scripts/screen/dock/drags";
import { ScreenDrag } from "../scripts/screen/screen_drag";
import type { DragBox } from "../scripts/widgets/dragbox";
import { FakeModel, key, mount, open, stubDom, type Root } from "./modelhook/support";

// The drags that move a part of the screen: what each key does, and that a drag cleans up once,
// puts things back when cancelled and drops only on a release

let ctx: Root;

beforeAll(stubDom);

beforeEach(() => {
  ({ ctx } = open(new FakeModel()));
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
});

/** A pointer or mouse event at a place. happy-dom leaves out `x` and `y`. */
function at(type: string, x: number, y = x) {
  const e = type.startsWith("mouse") ? new MouseEvent(type) : new PointerEvent(type);
  Object.defineProperties(e, { x: { value: x }, y: { value: y } });
  window.dispatchEvent(e);
}

function makeZones() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const zone = { el, baseBg: "red", hitBg: "blue", x: 100, y: 100, w: 50, h: 50 };
  return { zone, zones: new DropZones([zone as unknown as DropZone]) };
}

describe("ScreenDrag", () => {
  test("only Escape ends it, as a cancel, and it cleans up once", () => {
    const ends: boolean[] = [];
    class Drag extends ScreenDrag {
      protected override onEnd(cancelled: boolean) {
        ends.push(cancelled);
      }
    }
    const drag = new Drag();
    drag.startFrom(document.body, undefined);

    key(window, keymap.Return);
    key(window, keymap.Space);
    expect(ends).toEqual([]);

    key(window, keymap.Escape);
    drag.end();
    expect(ends).toEqual([true]);
    expect(modalstack.length).toBe(0);
  });
});

describe("dock drags", () => {
  test("a panel drag drops on the zone under the release, or on none", () => {
    for (const [x, hit] of [
      [120, true],
      [20, false],
    ] as const) {
      const { zone, zones } = makeZones();
      const drops: unknown[] = [];
      const drag = new PanelDrag("title", zones, (...args) => drops.push(args));
      drag.place(0, 0);
      drag.startFrom(document.body, undefined);

      at("pointermove", x);
      expect(zone.el.style.background).toBe(hit ? "blue" : "red");
      at("pointerup", x);

      expect(drops).toEqual([[hit ? zone : undefined, x, x]]);
      expect(document.body.childElementCount).toBe(0);
    }
  });

  test("a cancelled panel drag drops nothing and takes its ghost away", () => {
    const drops: unknown[] = [];
    const drag = new PanelDrag("title", makeZones().zones, (...args) => drops.push(args));
    drag.startFrom(document.body, undefined);
    at("pointermove", 120);
    key(window, keymap.Escape);

    expect(drops).toEqual([]);
    expect(document.body.childElementCount).toBe(0);
  });

  test("a cancelled frame drag goes back, and a release over no zone stays", () => {
    for (const cancelled of [true, false]) {
      const frame = document.createElement("div");
      frame.style.left = "5px";
      const calls: string[] = [];
      const drag = new FrameDrag(frame, makeZones().zones, 0, 0, {
        moved: () => calls.push("moved"),
        ended: () => calls.push("ended"),
        drop : () => calls.push("drop"),
      });
      drag.startFrom(frame, undefined);
      at("pointermove", 30);

      if (cancelled) {
        key(window, keymap.Escape);
      } else {
        at("pointerup", 30);
      }
      expect(frame.style.left).toBe(cancelled ? "5px" : "30px");
      expect(calls).toEqual(["moved", "ended"]);
    }
  });

  test("a grip sizes its region away from the edge, within limits", () => {
    for (const [side, size] of [
      ["left", 240],
      ["right", 160],
      ["top", 260],
      ["bottom", 140],
    ] as const) {
      const sizes: number[] = [];
      const drag = new GripDrag(side, 200, 0, 0, (n) => sizes.push(n));
      drag.startFrom(document.body, undefined);
      at("pointermove", 40, 60);
      at("pointermove", side === "left" || side === "top" ? -500 : 500);
      key(window, keymap.Escape);
      expect(sizes, side).toEqual([size, 80, 200]);
    }
  });
});

describe("DragBox", () => {
  test("Enter and a second press end the drag where the box is", async () => {
    for (const end of ["enter", "press"]) {
      const box = await mount<DragBox<never>>(ctx, "drag-box-x");
      box.style.left = box.style.top = "10px";
      box.dispatchEvent(new MouseEvent("mousedown"));
      at("mousemove", 0);
      at("mousemove", 40);

      if (end === "enter") {
        key(window, keymap.Return);
      } else {
        box.dispatchEvent(new MouseEvent("mousedown"));
      }
      expect(box._modal).toBeUndefined();
      expect(modalstack.length).toBe(0);
      expect(box.style.left).toBe("50px");
    }
  });

  test("removing the box ends its drag", async () => {
    const box = await mount<DragBox<never>>(ctx, "drag-box-x");
    box.dispatchEvent(new MouseEvent("mousedown"));
    expect(modalstack.length).toBe(1);

    box.remove();
    expect(box._modal).toBeUndefined();
    expect(modalstack.length).toBe(0);
  });
});
