import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { UIBase } from "../../scripts/core/ui_base";
import { keymap } from "../../scripts/path-controller/util/events";
import { modalstack, popModalLight } from "../../scripts/path-controller/util/simple_events";
import type { NumSlider, NumSliderWithTextBox } from "../../scripts/widgets/ui_numsliders";
import type { VectorPanel } from "../../scripts/widgets/ui_widgets2";
import type { Check, IconButton } from "../../scripts/widgets/ui_widgets";
import type { HueField, SatValField } from "../../scripts/widgets/ui_colorpicker2";
import type { ListBox } from "../../scripts/widgets/ui_listbox";
import type { DragBox } from "../../scripts/widgets/dragbox";
import { ModalTabMove, type TabBar } from "../../scripts/widgets/ui_tabs";
import {
  FakeModel,
  ev,
  giveRect,
  key,
  mount,
  open,
  pointer,
  settle,
  stubDom,
  type Root,
} from "../modelhook/support";

// A drag on a widget that the browser cancels ends at once with its value or position back where
// the press found it, and the next tap commits nothing

let model: FakeModel;
let ctx: Root;

beforeAll(stubDom);

beforeEach(() => {
  model = new FakeModel();
  ({ ctx } = open(model));
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
});

function cancel(type = "pointercancel") {
  window.dispatchEvent(
    type === "touchcancel"
      ? new TouchEvent("touchcancel")
      : new PointerEvent(type, { pointerId: 1 })
  );
}

/** Moves a NumSlider's real modal drag through `xs`, past its 35 ms throttle. */
async function dragTo(slider: NumSlider<never>, xs: number[]) {
  for (const x of xs) {
    slider.last_time = 0;
    pointer(document.body, "pointermove", x);
    await settle();
  }
}

/** A tap that would commit if the drag were still up. */
function tap(x: number) {
  pointer(document.body, "pointerdown", x);
  pointer(document.body, "pointerup", x);
}

describe("NumSlider", () => {
  test("a cancelled drag writes the start value back, and the model takes the drag back", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    giveRect(slider);
    model.clear();

    slider.dragStart(ev({ x: 100, y: 100 }) as PointerEvent);
    await dragTo(slider, [130, 160]);
    expect(model.values.x).not.toBe(0.0123456);

    cancel();
    expect(slider.modalRunning).toBe(false);
    expect(model.log.at(-1)).toBe("end cancelled");
    expect(model.values.x).toBe(0.0123456);

    const before = model.log.length;
    tap(300);
    await settle();
    expect(model.log.length).toBe(before);
    expect(ctx.toolstack.length).toBe(0);
  });

  test("a cancelled press on an arrow takes the arrow's write back", async () => {
    model.restores = false;
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const outer = panel.sliders[0] as unknown as NumSliderWithTextBox<never>;
    const slider = (outer.numslider ?? outer) as NumSlider<never>;
    giveRect(slider);
    model.clear();

    pointer(slider, "pointerdown", 198);
    expect(model.writes.length).toBe(1);

    // the press's own pointer, which `pointer` leaves at id 0
    window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 0 }));
    expect(model.log.at(-1)).toBe("end cancelled");
    // the widget's write put it back, not the model
    expect(model.values.loc).toEqual([1, 2, 3]);
    expect(slider.mdown).toBe(false);
  });

  test("another finger's cancel leaves an arrow press alone", async () => {
    model.restores = false;
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const outer = panel.sliders[0] as unknown as NumSliderWithTextBox<never>;
    const slider = (outer.numslider ?? outer) as NumSlider<never>;
    giveRect(slider);
    model.clear();

    pointer(slider, "pointerdown", 198);
    const written = model.values.loc;
    window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 2 }));

    expect(model.log.at(-1)).not.toBe("end cancelled");
    expect(model.values.loc).toEqual(written);
  });

  test("with no model, Escape on a drag from an arrow keeps the arrow's step", async () => {
    const slider = UIBase.createElement("numslider-x") as unknown as NumSlider<never>;
    document.body.appendChild(slider);
    slider.ctx = ctx as never;
    slider.checkInit();
    slider.setValue(5);
    giveRect(slider);

    pointer(slider, "pointerdown", 198);
    const stepped = slider.value;
    expect(stepped).not.toBe(5);

    slider.dragStart(ev({ x: 198, y: 100 }) as PointerEvent, false);
    await dragTo(slider, [230, 260]);
    key(window, keymap.Escape);

    expect(slider.modalRunning).toBe(false);
    expect(slider.value).toBe(stepped);
  });

  test("a simple slider's cancelled drag puts the start value back", async () => {
    model.extra.range = [0, 1];
    const outer = await mount<UIBase<never>>(ctx, "numslider-simple-x", "doc.x");
    const slider = (outer as unknown as { numslider: UIBase<never> }).numslider as UIBase<never> & {
      _startModal(e: unknown): void;
      canvas: HTMLCanvasElement;
    };
    giveRect(slider);
    slider.canvas.width = 200;
    slider.canvas.height = 20;
    model.clear();

    slider._startModal(ev({ x: 100 }));
    pointer(document.body, "pointermove", 150);
    cancel("touchcancel");

    expect(slider.modalRunning).toBe(false);
    expect(model.log.at(-1)).toBe("end cancelled");
    expect(model.values.x).toBe(0.0123456);
  });
});

describe("a slider on the plain data api", () => {
  test("a cancelled realtime drag leaves at most one step, which changes nothing", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "x");
    giveRect(slider);
    slider.realtime = true;

    slider.dragStart(ev({ x: 100, y: 100 }) as PointerEvent);
    await dragTo(slider, [130, 160]);
    cancel();
    await settle();

    expect(ctx.x).toBe(5);
    expect(ctx.toolstack.length).toBeLessThanOrEqual(1);
  });
});

/** Stands a colour field's canvas at the origin, as happy-dom lays nothing out. */
function placeCanvas(field: { canvas: HTMLCanvasElement }) {
  field.canvas.getClientRects = (() => [{ x: 0, y: 0, width: 200, height: 20 }]) as never;
}

describe("the colour fields", () => {
  test("a hue drag ends on a cancel, and Escape and the cancel both put the hue back", () => {
    for (const end of ["cancel", "escape"]) {
      const field = UIBase.createElement("huefield-x") as unknown as HueField<never>;
      document.body.appendChild(field);
      placeCanvas(field);
      field.hsva[0] = 0.25;
      const heard: number[] = [];
      field._onchange = (hsva) => heard.push(hsva ? hsva[0] : field.hsva[0]);

      field.dispatchEvent(new MouseEvent("mousedown", { clientX: 150, clientY: 5 }));
      expect(field.hsva[0]).not.toBe(0.25);

      if (end === "cancel") {
        cancel();
      } else {
        key(window, keymap.Escape);
      }

      expect(field.modalRunning).toBe(false);
      expect(field.hsva[0]).toBe(0.25);
      expect(heard.at(-1)).toBe(0.25);
    }
  });

  test("a sat/val drag puts the colour back on a cancel", () => {
    const field = UIBase.createElement("satvalfield-x") as unknown as SatValField<never>;
    document.body.appendChild(field);
    placeCanvas(field);
    field.hsva[1] = 0.5;
    field.hsva[2] = 0.5;

    field.canvas.dispatchEvent(new MouseEvent("mousedown", { clientX: 1, clientY: 1 }));
    cancel();

    expect(field.modalRunning).toBe(false);
    expect([field.hsva[1], field.hsva[2]]).toEqual([0.5, 0.5]);
  });
});

describe("Check", () => {
  async function mountCheck() {
    const check = await mount<Check<never>>(ctx, "check-x", "x");
    const span = check.shadow.querySelector("span")!;
    span.getBoundingClientRect = (() => ({ left: 0, top: 0, right: 50, bottom: 20 })) as never;
    return { check, span };
  }

  const at = (type: string, x: number) =>
    new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 10 });

  test("a press draws the box pressed and changes nothing; the release over it toggles it", async () => {
    const { check, span } = await mountCheck();
    const was = check.checked;

    span.dispatchEvent(at("pointerdown", 10));
    expect(check._down).toBe(true);
    expect(check.checked).toBe(was);

    span.dispatchEvent(at("pointerup", 10));
    expect(check._down).toBe(false);
    expect(check.checked).toBe(!was);
  });

  test("a cancelled press puts the box back and writes nothing", async () => {
    const { check, span } = await mountCheck();
    const was = check.checked;
    await settle();
    const steps = ctx.toolstack.length;

    span.dispatchEvent(at("pointerdown", 10));
    span.dispatchEvent(at("pointercancel", 10));
    await settle();

    expect(check._down).toBe(false);
    expect(check.checked).toBe(was);
    expect(ctx.toolstack.length).toBe(steps);
  });

  test("another pointer's release leaves a held press alone", async () => {
    const { check, span } = await mountCheck();
    const was = check.checked;

    span.dispatchEvent(at("pointerdown", 10));
    span.dispatchEvent(new PointerEvent("pointerup", { pointerId: 2, clientX: 10, clientY: 10 }));
    expect(check._down).toBe(true);

    span.dispatchEvent(at("pointerup", 10));
    expect(check.checked).toBe(!was);
  });

  test("a release off the widget does not toggle it", async () => {
    const { check, span } = await mountCheck();
    const was = check.checked;

    span.dispatchEvent(at("pointerdown", 10));
    span.dispatchEvent(at("pointerup", 300));

    expect(check._down).toBe(false);
    expect(check.checked).toBe(was);
  });
});

describe("buttons", () => {
  test("a cancelled touch on an icon button ends the press without a click", async () => {
    const button = await mount<IconButton<never>>(ctx, "iconbutton-x");
    let clicks = 0;
    button.onclick = () => clicks++;

    button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "touch" }));
    expect(button.modalRunning).toBe(true);

    cancel();
    expect(clicks).toBe(0);
    expect(button.modalRunning).toBe(false);
    expect(button._pressed).toBe(false);
  });

  test("a finger on an icon button leaves the browser its touches, so a scroll can start", async () => {
    const button = await mount<IconButton<never>>(ctx, "iconbutton-x");
    button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "touch" }));

    for (const type of ["touchstart", "touchmove"]) {
      const touch = new TouchEvent(type, { cancelable: true, bubbles: true, composed: true });
      button.dispatchEvent(touch);
      expect(touch.defaultPrevented, type).toBe(false);
    }
    cancel();
    expect(button.modalRunning).toBe(false);
  });

  test("a finger's release on an icon button clicks once", async () => {
    const button = await mount<IconButton<never>>(ctx, "iconbutton-x");
    let clicks = 0;
    button.onclick = () => clicks++;

    button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "touch" }));
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "touch" }));
    // the finger acts at its touchend, which is cancelled, so no click lands on what it opened
    expect(clicks).toBe(0);
    // own methods, as happy-dom's are not enumerable and the modal copies the event
    const end = new Event("touchend", { cancelable: true });
    Object.assign(end, {
      touches        : [],
      preventDefault : () => Event.prototype.preventDefault.call(end),
      stopPropagation: () => Event.prototype.stopPropagation.call(end),
    });
    window.dispatchEvent(end);
    expect(end.defaultPrevented).toBe(true);
    expect(clicks).toBe(1);
    expect(button.modalRunning).toBe(false);

    // the browser's own click after the release is dropped
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(clicks).toBe(1);
  });

  test("a mouse release on an icon button leaves the click to the DOM", async () => {
    const button = await mount<IconButton<never>>(ctx, "iconbutton-x");
    let clicks = 0;
    button.onclick = () => clicks++;

    button.dispatchEvent(
      new PointerEvent("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0 })
    );
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, pointerType: "mouse" }));
    expect(clicks).toBe(0);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(clicks).toBe(1);
  });

  test("a cancelled press on a button draws it released, without a click", async () => {
    const button = await mount<UIBase<never> & { _pressed: boolean }>(ctx, "button-x");
    let clicks = 0;
    button.onclick = () => clicks++;

    button.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, pointerType: "touch" }));
    expect(button._pressed).toBe(true);

    cancel();
    expect(clicks).toBe(0);
    expect(button.modalRunning).toBe(false);
    expect(button._pressed).toBe(false);
  });
});

describe("drags that move or size an element", () => {
  test("a ListBox resize goes back to its start size on a cancel", async () => {
    const list = await mount<ListBox<never>>(ctx, "listbox-x");
    list.resizable = true;
    list.style.width = "100px";
    list.style.height = "80px";

    (list as unknown as { _startResize(e: PointerEvent): void })._startResize(
      ev({ x: 0, y: 0 }) as PointerEvent
    );
    pointer(document.body, "pointermove", 60);
    cancel();

    expect(list.modalRunning).toBe(false);
    expect([list.style.width, list.style.height]).toEqual(["100px", "80px"]);
  });

  test("a DragBox goes back where it was on a cancel and on Escape", async () => {
    for (const end of ["cancel", "escape"]) {
      const box = await mount<DragBox<never>>(ctx, "drag-box-x");
      box.style.left = "10px";
      box.style.top = "20px";

      box.dispatchEvent(new MouseEvent("mousedown"));
      for (const at of [0, 40]) {
        const move = new MouseEvent("mousemove");
        // happy-dom leaves out x and y
        Object.defineProperties(move, { x: { value: at }, y: { value: at } });
        window.dispatchEvent(move);
      }
      expect(box.style.left).not.toBe("10px");

      if (end === "cancel") {
        cancel();
      } else {
        key(window, keymap.Escape);
      }

      expect(box._modal).toBeUndefined();
      expect([box.style.left, box.style.top]).toEqual(["10px", "20px"]);
    }
  });

  test("a tab move puts the tab order back on a cancel and on Escape", async () => {
    for (const end of ["cancel", "escape"]) {
      const tbar = await mount<TabBar<never>>(ctx, "tabbar-x");
      const tabs = ["a", "b", "c"].map((id) => tbar.addTab(id, id, "", true));

      const tool = new ModalTabMove<never>(tabs[0], tbar, tbar);
      tbar.tool = tool;
      tool.pushModal(tbar, false);
      tbar.swapTabs(tabs[0], tabs[1]);

      if (end === "cancel") {
        cancel();
      } else {
        key(window, keymap.Escape);
      }

      expect(tool.finished).toBe(true);
      expect(tbar.tabs.map((t) => t.id)).toEqual(["a", "b", "c"]);
    }
  });
});
