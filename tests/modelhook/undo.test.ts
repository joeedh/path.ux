import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { UIBase } from "../../scripts/core/ui_base";
import { DataPathError } from "../../scripts/path-controller/controller/controller";
import { keymap } from "../../scripts/path-controller/util/events";
import { Vector3 } from "../../scripts/path-controller/util/vectormath";
import type { Container } from "../../scripts/core/ui";
import type { DropBox } from "../../scripts/menu/dropbox";
import type { ColorPicker, ColorPickerButton } from "../../scripts/widgets/ui_colorpicker2";
import type { NumSlider, NumSliderWithTextBox } from "../../scripts/widgets/ui_numsliders";
import type { VectorPanel } from "../../scripts/widgets/ui_widgets2";
import type { Check } from "../../scripts/widgets/ui_widgets";
import type { TextBox } from "../../scripts/widgets/ui_textbox";
import {
  FakeModel,
  captureModal,
  ev,
  key,
  mount,
  moveTo,
  open,
  refresh,
  settle,
  stubDom,
  type,
  type Root,
} from "./support";

// A mounted model keeps its own history: a widget's writes go to it with the widget's undo run,
// and nothing lands on path.ux's toolstack

let model: FakeModel;
let ctx: Root;

beforeAll(stubDom);

beforeEach(() => {
  model = new FakeModel();
  ({ ctx } = open(model));
});

afterEach(() => {
  expect(ctx.toolstack.length).toBe(0);
  document.body.innerHTML = "";
  UIBase.dataPathPolling = true;
});

describe("writes", () => {
  test("go to the model, whatever useDataPathUndo says", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    for (const undo of [true, false]) {
      slider.useDataPathUndo = undo;
      model.clear();
      slider.setValue(undo ? 1 : 2);
      await settle();
      expect(model.writes).toEqual([`x ${undo ? 1 : 2}`]);
    }
  });

  test("through setPathValueUndo go to the model too", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    model.clear();
    await slider.setPathValueUndo(ctx as never, "doc.x", 3);
    expect(model.writes).toEqual(["x 3"]);
  });

  test("a held arrow key is one run per repeat, and one when edits merge", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    model.clear();
    for (let i = 0; i < 3; i++) {
      key(slider, keymap.Right);
      await settle();
    }
    expect(model.writes.length).toBe(3);
    expect(model.runs.length).toBe(3);

    slider.mergeConsecutiveEdits = true;
    model.clear();
    key(slider, keymap.Right);
    key(slider, keymap.Right);
    expect(model.writes.length).toBe(2);
    expect(model.runs.length).toBe(1);
  });

  test("a drag is one run, and the next drag another", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    const modal = captureModal(slider);
    const runs = [];
    for (let i = 0; i < 2; i++) {
      model.clear();
      slider.dragStart(ev({ x: 100 }) as PointerEvent);
      await moveTo(slider, modal, [130, 160]);
      modal.handlers!.on_pointerup(ev({ x: 160 }));
      expect(model.writes.length).toBeGreaterThan(1);
      expect(model.runs.length).toBe(1);
      runs.push(model.runs[0]);
    }
    expect(runs[0]).not.toBe(runs[1]);
  });

  test("that change nothing are skipped, component by component", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    model.clear();
    slider.setPathValue(ctx as never, "doc.x", 0.0123456);
    panel.setPathValue(ctx as never, "doc.loc", new Vector3([1, 2, 3]));
    slider.setPathValue(ctx as never, "doc.flags[P]", true);
    expect(model.writes).toEqual([]);
    panel.setPathValue(ctx as never, "doc.loc", new Vector3([1, 2, 4]));
    expect(model.writes).toEqual(["loc [1,2,4]"]);
  });

  test("ignore a mass set path", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x", {
      mass_set_path: "doc.objects[{$.x}].x",
    });
    for (const undo of [true, false]) {
      slider.useDataPathUndo = undo;
      model.clear();
      slider.setValue(undo ? 0.5 : 0.25);
      expect(model.writes).toEqual([undo ? "x 0.5" : "x 0.25"]);
    }
  });
});

describe("a refused write", () => {
  for (const error of [new DataPathError("refused"), new Error("ScriptError: Busy")]) {
    test(`puts the model's value back (${error.message})`, async () => {
      const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
      const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
      model.refuse = error;
      slider.setValue(9);
      expect(slider.value).toBe(0.0123456);
      const inner = panel.sliders[0] as unknown as NumSlider<never>;
      inner.setValue(9);
      expect(Array.from(panel.value as never)).toEqual([1, 2, 3]);
      expect(inner.value).toBe(1);
    });
  }

  test("of a read-only property never reaches the model", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.locked");
    model.clear();
    slider.setValue(9);
    expect(model.log).toEqual([]);
    expect(slider.value).toBe(7);
  });
});

describe("clicking back into a field while typing", () => {
  const press = (dom: HTMLElement) => dom.dispatchEvent(new PointerEvent("pointerdown"));
  const focus = (dom: HTMLElement) => dom.dispatchEvent(new FocusEvent("focus"));

  async function typeTwice(dom: HTMLInputElement, between = () => {}) {
    press(dom);
    focus(dom);
    await type(dom, "4", "42");
    between();
    press(dom);
    await type(dom, "423");
  }

  test("continues the run of a text box", async () => {
    const box = await mount<TextBox<never>>(ctx, "textbox-x", "doc.x");
    model.clear();
    await typeTwice(box.dom);
    expect(model.writes.length).toBe(3);
    expect(model.runs.length).toBe(1);
  });

  test("continues the run of a slider's text box", async () => {
    const slider = await mount<NumSliderWithTextBox<never>>(ctx, "numslider-textbox-x", "doc.x");
    model.clear();
    await typeTwice(slider._textbox.dom);
    expect(model.writes.length).toBe(3);
    expect(model.runs.length).toBe(1);
  });

  test("continues the run of a vector's text box", async () => {
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const slider = panel.sliders[0] as unknown as NumSliderWithTextBox<never>;
    model.clear();
    await typeTwice(slider._textbox.dom);
    expect(model.writes.length).toBe(3);
    expect(model.runs.length).toBe(1);
  });

  test("starts a run when another widget wrote in between", async () => {
    const box = await mount<TextBox<never>>(ctx, "textbox-x", "doc.x");
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.count");
    model.clear();
    await typeTwice(box.dom, () => slider.setValue(8));
    expect(model.runs.length).toBe(3);
  });
});

describe("enums and flags", () => {
  test("an enum's button writes its key, and not the one that goes off", async () => {
    const con = await mount<Container<never>>(ctx, "colframe-x");
    con.checkenum("doc.mode" as never, "Mode");
    await refresh(con);
    const checks: Check<never>[] = [];
    const visit = (w: UIBase<never>) => {
      if ("checked" in w) checks.push(w as unknown as Check<never>);
      w._forEachChildWidget(visit as never);
    };
    visit(con);
    expect(checks.map((c) => !!c.checked)).toEqual([false, true, false]);
    model.clear();
    checks[2].checked = true;
    await settle();
    expect(model.writes).toEqual(["mode[C] true"]);
    expect(model.values.mode).toBe(2);
  });

  test("a dropdown writes the item's value", async () => {
    const box = await mount<DropBox<never>>(ctx, "dropbox-x", "doc.mode");
    model.clear();
    box.prop = ctx.api.resolvePath(ctx as never, "doc.mode")!.prop as never;
    const open = box as unknown as {
      _build_menu(): Promise<void>;
      _menu: { _onselect(id: unknown): Promise<void> };
    };
    await open._build_menu();
    await open._menu._onselect(2);
    expect(model.writes).toEqual(["mode 2"]);
  });
});

describe("colors", () => {
  test("a color button's four components are cut to the model's three", async () => {
    const button = await mount<ColorPickerButton<never>>(ctx, "color-picker-button-x", "doc.color");
    model.clear();
    button.setRGBA([0.1, 0.25, 0.5, 1]);
    expect(model.writes.length).toBe(1);
    expect((model.values.color as number[]).length).toBe(3);
  });

  test("opening a color button's popup writes nothing", async () => {
    // a color whose trip through HSV doesn't come back exactly
    model.values.color = [0.213, 0.4, 0.6];
    const button = await mount<ColorPickerButton<never>>(ctx, "color-picker-button-x", "doc.color");
    const popup = await mount<Container<never>>(ctx, "container-x");
    (ctx as unknown as { screen: unknown }).screen = { popup: () => popup };
    model.clear();
    button._onClickButton(new MouseEvent("mousedown"));
    await refresh(popup);
    expect(model.log).toEqual([]);
    let picker: ColorPicker<never> | undefined;
    popup._forEachChildWidget((w) => {
      if (w.tagName === "COLORPICKER-X") picker = w as unknown as ColorPicker<never>;
    });
    expect(picker!.field.rgba[0]).toBeCloseTo(0.213);
  });
});

describe("polling", () => {
  test("skips a mounted path, unless the widget asks for it", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    const own = await mount<NumSlider<never>>(ctx, "numslider-x", "x");
    model.clear();
    model.values.x = 4;
    ctx.x = 6;
    slider.update();
    own.update();
    expect(model.calls.getValue).toBeUndefined();
    expect(slider.value).toBe(0.0123456);
    expect(own.value).toBe(6);

    slider.pollDataPath = true;
    slider.update();
    expect(slider.value).toBe(4);
  });

  test("a change made outside the widgets shows once the host notifies it", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    model.values.x = 4;
    ctx.api.notifyChange("doc.x");
    await settle();
    expect(slider.value).toBe(4);
  });
});
