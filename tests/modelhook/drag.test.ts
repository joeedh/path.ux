import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import cconst from "../../scripts/config/const";
import { UIBase } from "../../scripts/core/ui_base";
import { keymap } from "../../scripts/path-controller/util/events";
import type {
  NumSlider,
  NumSliderSimple,
  NumSliderWithTextBox,
} from "../../scripts/widgets/ui_numsliders";
import type { VectorPanel } from "../../scripts/widgets/ui_widgets2";
import {
  FakeModel,
  captureModal,
  ev,
  giveRect,
  key,
  mount,
  moveTo,
  open,
  pointer,
  refresh,
  settle,
  stubDom,
  type Root,
} from "./support";

// A mounted model hears a slider's drag start and end, vector panels' sliders included, and every
// write of the drag comes between the two

let model: FakeModel;
let ctx: Root;
let unmount: () => void;

beforeAll(stubDom);

beforeEach(() => {
  model = new FakeModel();
  ({ ctx, unmount } = open(model));
});

afterEach(() => {
  expect(ctx.toolstack.length).toBe(0);
  document.body.innerHTML = "";
  cconst.useNumSliderTextboxes = true;
});

/** The NumSlider that drags component `i` of a panel, with its modal captured. */
function component(panel: VectorPanel<never>, i: number) {
  const outer = panel.sliders[i] as unknown as NumSliderWithTextBox<never>;
  const slider = (outer.numslider ?? outer) as NumSlider<never>;
  giveRect(slider);
  return { slider, modal: captureModal(slider) };
}

const start = (slider: NumSlider<never>, x = 100) =>
  slider.dragStart(ev({ x, y: x }) as PointerEvent);

const shown = (panel: VectorPanel<never>) => Array.from(panel.value as never as number[]);

/** Checks one whole drag: begin, writes of one run, end. */
function expectDrag(path: string, end: string) {
  expect(model.log[0]).toBe(`begin ${path}`);
  expect(model.log.at(-1)).toBe(end);
  const writes = model.log.slice(1, -1);
  expect(writes.length).toBeGreaterThan(0);
  expect(writes.every((l) => l.startsWith(`set ${path} `))).toBe(true);
  expect(model.runs.length).toBe(1);
}

for (const textboxes of [true, false]) {
  describe(`a vector panel's slider ${textboxes ? "with" : "without"} a text box`, () => {
    beforeEach(() => {
      cconst.useNumSliderTextboxes = textboxes;
    });

    test("drags the panel's path: begin, writes, end", async () => {
      const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
      expect(panel.sliders[0].tagName === "NUMSLIDER-TEXTBOX-X").toBe(textboxes);
      const { slider, modal } = component(panel, 1);
      model.clear();
      start(slider);
      await moveTo(slider, modal, [130, 160]);
      modal.handlers!.on_pointerup(ev({ x: 160 }));
      expectDrag("loc", "end committed");
      expect((model.values.loc as number[])[0]).toBe(1);
      expect((model.values.loc as number[])[1]).not.toBe(2);
    });

    test("Escape writes the start value, then ends cancelled", async () => {
      const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
      const { slider, modal } = component(panel, 1);
      model.clear();
      start(slider);
      await moveTo(slider, modal, [130, 160]);
      modal.handlers!.on_keydown(ev({ keyCode: keymap.Escape }));
      expectDrag("loc", "end cancelled");
      expect(model.writes.at(-1)).toBe("loc [1,2,3]");
      expect(shown(panel)).toEqual([1, 2, 3]);
    });

    test("a press and release that moves nothing writes nothing", async () => {
      const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
      const { slider, modal } = component(panel, 0);
      model.clear();
      start(slider);
      modal.handlers!.on_pointerup(ev({ x: 100 }));
      expect(model.log).toEqual(["begin loc", "end committed"]);
    });
  });
}

describe("a uniform slider", () => {
  async function openUniform() {
    model.extra.hasUniformSlider = true;
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const slider = panel.uslider as unknown as NumSlider<never>;
    giveRect(slider);
    return { panel, slider, modal: captureModal(slider) };
  }

  test("drags the whole vector: begin, writes, end", async () => {
    const { slider, modal } = await openUniform();
    model.clear();
    start(slider);
    for (const y of [130, 160]) {
      slider.last_time = 0;
      modal.handlers!.on_pointermove(ev({ y }));
    }
    modal.handlers!.on_pointerup(ev({ y: 160 }));
    expectDrag("loc", "end committed");
  });

  test("dragged to zero and cancelled, the panel shows the model's value again", async () => {
    const { panel, slider, modal } = await openUniform();
    start(slider);
    slider.setValue(1);
    slider.setValue(0);
    expect(shown(panel)).toEqual([0, 0, 0]);
    // the watchers hear nothing before the drag ends, so only the owner's refresh can show it
    modal.handlers!.on_keydown(ev({ keyCode: keymap.Escape }));
    expect(model.values.loc).toEqual([1, 2, 3]);
    expect(shown(panel)).toEqual([1, 2, 3]);
    expect((panel.sliders[1] as unknown as NumSlider<never>).value).toBe(2);
  });
});

describe("a slider with a datapath of its own", () => {
  test("drags that path", async () => {
    const outer = await mount<NumSliderWithTextBox<never>>(ctx, "numslider-textbox-x", "doc.x");
    const slider = outer.numslider as NumSlider<never>;
    giveRect(slider);
    const modal = captureModal(slider);
    model.clear();
    start(slider);
    await moveTo(slider, modal, [130, 160]);
    modal.handlers!.on_pointerup(ev({ x: 160 }));
    expectDrag("x", "end committed");
  });

  test("a simple slider's drag and Escape", async () => {
    model.extra.range = [0, 1];
    const outer = await mount<NumSliderSimple<never>>(ctx, "numslider-simple-x", "doc.x");
    const slider = outer.numslider as unknown as UIBase<never> & {
      _startModal(e: unknown): void;
      canvas: HTMLCanvasElement;
    };
    giveRect(slider);
    slider.canvas.width = 200;
    slider.canvas.height = 20;
    const modal = captureModal(slider);
    model.clear();
    slider._startModal(ev({ x: 100 }));
    modal.handlers!.pointermove(ev({ x: 150 }));
    modal.handlers!.keydown(ev({ keyCode: keymap.Escape }));
    expectDrag("x", "end cancelled");
    expect(model.values.x).toBe(0.0123456);
  });
});

describe("a press on an arrow", () => {
  async function pressArrow() {
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const { slider, modal } = component(panel, 0);
    model.clear();
    pointer(slider, "pointerdown", 198);
    return { panel, slider, modal };
  }

  test("is told to the model as a drag, which the release ends", async () => {
    await pressArrow();
    expect(model.log[0]).toBe("begin loc");
    expect(model.writes.length).toBe(1);
    // the pointer may have left the slider by then
    pointer(document.body, "pointerup", 400);
    expect(model.log.at(-1)).toBe("end committed");
    pointer(document.body, "pointerup", 400);
    expect(model.log.filter((l) => l.startsWith("end")).length).toBe(1);
  });

  test("ends once when the slider is removed, and the release does nothing", async () => {
    const { panel, slider } = await pressArrow();
    panel.remove();
    expect(model.log.at(-1)).toBe("end committed");
    document.body.appendChild(panel);
    await refresh(panel);
    // a drag the model hears of now must not be ended by the old press
    model.clear();
    slider.beginPathInteractive();
    pointer(document.body, "pointerup", 400);
    expect(model.log).toEqual(["begin loc"]);
    slider.endPathInteractive(false);
  });

  test("ends when the window loses the focus, but not when a widget does", async () => {
    const { slider } = await pressArrow();
    slider.dispatchEvent(new FocusEvent("blur"));
    expect(model.log.at(-1)).not.toBe("end committed");
    window.dispatchEvent(new FocusEvent("blur"));
    expect(model.log.at(-1)).toBe("end committed");
    pointer(document.body, "pointerup", 400);
    expect(model.log.filter((l) => l.startsWith("end")).length).toBe(1);
  });

  test("pressed again before its release ends each press once", async () => {
    const { slider } = await pressArrow();
    pointer(slider, "pointerdown", 198);
    pointer(document.body, "pointerup", 400);
    pointer(document.body, "pointerup", 400);
    const ends = model.log.filter((l) => !l.startsWith("set "));
    expect(ends).toEqual(["begin loc", "end committed", "begin loc", "end committed"]);
  });

  test("that becomes a drag is one drag, and Escape takes the arrow's write back", async () => {
    model.restores = false;
    const { panel, slider, modal } = await pressArrow();
    pointer(slider, "pointermove", 160);
    await moveTo(slider, modal, [140, 120]);
    modal.handlers!.on_keydown(ev({ keyCode: keymap.Escape }));
    pointer(document.body, "pointerup", 120);
    expectDrag("loc", "end cancelled");
    expect(model.log.filter((l) => l.startsWith("begin")).length).toBe(1);
    // the last write, not the model, put it back here
    expect(model.values.loc).toEqual([1, 2, 3]);
    expect(shown(panel)).toEqual([1, 2, 3]);
  });
});

describe("a drag always ends", () => {
  test("when the model refuses the last write", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    giveRect(slider);
    const modal = captureModal(slider);
    start(slider);
    await moveTo(slider, modal, [130]);
    model.refuse = new Error("ScriptError: Busy");
    modal.handlers!.on_keydown(ev({ keyCode: keymap.Escape }));
    expect(modal.handlers).toBeUndefined();
    expect(model.log.at(-1)).toBe("end cancelled");
    expect(slider.value).toBe(0.0123456);
  });

  test("when a listener throws", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    giveRect(slider);
    const modal = captureModal(slider);
    start(slider);
    await moveTo(slider, modal, [130]);
    slider.on_change = () => {
      throw new Error("listener");
    };
    expect(() => modal.handlers!.on_keydown(ev({ keyCode: keymap.Enter }))).toThrow("listener");
    expect(modal.handlers).toBeUndefined();
    expect(model.log.at(-1)).toBe("end committed");
  });

  test("a simple slider's too", async () => {
    const outer = await mount<NumSliderSimple<never>>(ctx, "numslider-simple-x", "doc.x");
    const slider = outer.numslider as unknown as UIBase<never> & { _startModal(e: unknown): void };
    const modal = captureModal(slider);
    slider._startModal(undefined);
    slider.on_change = () => {
      throw new Error("listener");
    };
    const escape = () => modal.handlers!.keydown(ev({ keyCode: keymap.Escape }));
    expect(escape).toThrow("listener");
    expect(model.log.at(-1)).toBe("end cancelled");
  });

  test("with the slider, when a rebuild removes it, modal included", async () => {
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const outer = panel.sliders[0] as unknown as NumSliderWithTextBox<never>;
    const slider = outer.numslider as NumSlider<never>;
    giveRect(slider);
    start(slider);
    expect(slider.modalRunning).toBe(true);
    slider.setValue(5);
    model.clear();
    panel.rebuild();
    expect(model.log).toEqual(["end committed"]);
    expect(slider.modalRunning).toBe(false);
    slider.last_time = 0;
    pointer(window, "pointermove", 190);
    key(window, keymap.Escape);
    expect(model.log).toEqual(["end committed"]);
  });

  test("a removed simple slider closes its modal too", async () => {
    const outer = await mount<NumSliderSimple<never>>(ctx, "numslider-simple-x", "doc.x");
    const slider = outer.numslider as unknown as UIBase<never> & { _startModal(e: unknown): void };
    slider._startModal(undefined);
    expect(slider.modalRunning).toBe(true);
    outer.remove();
    expect(slider.modalRunning).toBe(false);
    expect(model.log.at(-1)).toBe("end committed");
  });

  test("on the model it began on, when that one is unmounted", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    giveRect(slider);
    const modal = captureModal(slider);
    start(slider);
    await moveTo(slider, modal, [130]);
    unmount();
    const other = new FakeModel();
    ctx.api.mountModel("doc", other);
    modal.handlers!.on_pointerup(ev({ x: 130 }));
    expect(model.log.at(-1)).toBe("end committed");
    expect(other.log).toEqual([]);
  });
});

describe("the hooks", () => {
  test("a drag whose begin throws goes on with writes of one run", async () => {
    model.beginInteractive = () => {
      throw new Error("no drag");
    };
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    giveRect(slider);
    const modal = captureModal(slider);
    model.clear();
    start(slider);
    await moveTo(slider, modal, [130, 160]);
    modal.handlers!.on_pointerup(ev({ x: 160 }));
    expect(model.writes.length).toBeGreaterThan(1);
    expect(model.log.length).toBe(model.writes.length);
    expect(model.runs.length).toBe(1);
  });

  test("a host's own hooks on the api hear only the paths that aren't mounted", async () => {
    const heard: string[] = [];
    Object.assign(ctx.api, {
      beginInteractive: (_ctx: unknown, path: string) => heard.push(path),
      endInteractive  : () => heard.push("end"),
    });
    for (const path of ["doc.x", "x"]) {
      const slider = await mount<NumSlider<never>>(ctx, "numslider-x", path);
      slider.beginPathInteractive();
      slider.endPathInteractive();
    }
    expect(heard).toEqual(["x", "end"]);
    expect(model.log).toEqual(["begin x", "end committed"]);
    await settle();
  });
});
