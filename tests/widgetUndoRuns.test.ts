import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import cconst from "../scripts/config/const";
import "../scripts/pathux";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { keymap } from "../scripts/path-controller/util/events";
import { Vector3, Vector4 } from "../scripts/path-controller/util/vectormath";
import type {
  NumSlider,
  NumSliderSimpleBase,
  NumSliderWithTextBox,
} from "../scripts/widgets/ui_numsliders";
import type { Check, IconCheck } from "../scripts/widgets/ui_widgets";
import type { TextBox } from "../scripts/widgets/ui_textbox";
import type { TextArea } from "../scripts/widgets/ui_textarea";
import type { DropBox } from "../scripts/menu/dropbox";
import type { ColorPicker, HueField, SatValField } from "../scripts/widgets/ui_colorpicker2";
import type { Container } from "../scripts/core/ui";

// Each discrete user action on a bound widget is its own undo step, and a drag is one. The
// widgets run on a real DataAPI and ToolStack, so a step is an entry on the stack

/** Doubles as the data-api root, since path resolution starts at the context. */
class Model {
  x = 0;
  on = false;
  mode = 0;
  name = "";
  color = new Vector4([0.2, 0.4, 0.6, 1]);
  v = new Vector3([1, 2, 3]);
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  // what a widget's flash asks of its screen
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

let model: Model;

function buildAPI() {
  const api = new DataAPI<never>();
  const def = api.mapStruct(Model);
  def.float("x", "x").range(-1000, 1000);
  def.bool("on", "on");
  def.enum("mode", "mode", { A: 0, B: 1, C: 2 });
  def.string("name", "name");
  def.color4("color", "color", "Color");
  def.vec3("v", "v").range(-1000, 1000);
  api.rootContextStruct = def;
  buildToolSysAPI(api as unknown as DataAPI, false);
  return api;
}

type Handlers = Record<string, (e: unknown) => void>;

/** Bound to `path`, with its modal handlers captured rather than pushed onto a screen. */
function mount<T extends UIBase<never>>(tag: string, path?: string) {
  const widget = UIBase.createElement(tag) as unknown as T;
  if (path !== undefined) {
    widget.setAttribute("datapath", path);
  }
  document.body.appendChild(widget);
  widget.ctx = model as never;
  widget.checkInit();
  const modal: { handlers?: Handlers } = {};
  captureModal(widget, modal);
  return { widget, modal };
}

function captureModal(widget: UIBase<never>, modal: { handlers?: Handlers }) {
  widget.pushModal = ((h: Handlers) => {
    modal.handlers = h;
  }) as never;
  widget.popModal = (() => {
    modal.handlers = undefined;
  }) as never;
}

/** Lets the toolstack runs that a widget's writes started finish. */
async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise<void>((accept) => setTimeout(accept, 0));
  }
}

const steps = () => model.toolstack.length;

/** A pointer or key event the handlers can read. */
function ev(fields: Record<string, unknown> = {}) {
  return { x: 0, y: 0, shiftKey: false, preventDefault() {}, stopPropagation() {}, ...fields };
}

function key(target: EventTarget, keyCode: number) {
  const e = new KeyboardEvent("keydown");
  Object.defineProperty(e, "keyCode", { value: keyCode });
  target.dispatchEvent(e);
}

function rect(widget: Element, width: number, height = 20) {
  const r = { x: 0, y: 0, width, height, left: 0, top: 0, right: width, bottom: height };
  widget.getBoundingClientRect = (() => r) as never;
  widget.getClientRects = (() => [r]) as never;
}

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
  _setModalAreaClass({ lock() {}, unlock() {} });

  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === "measureText") return () => ({ width: 10 });
          if (key === "createImageData" || key === "getImageData") {
            return (w = 1, h = 1) => ({
              data  : new Uint8ClampedArray(w * h * 4),
              width : w,
              height: h,
            });
          }
          return () => undefined;
        },
        set: () => true,
      }
    );
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

beforeEach(() => {
  model = new Model();
  model.api = buildAPI();
  model.toolstack = new ToolStack(model as never);
  model.toolstack.ctx = model as never;
});

afterEach(() => {
  document.body.innerHTML = "";
  UIBase.mergeConsecutiveEdits = false;
});

/** Types `texts` into `tbox` as a realtime session, presses back in, types `last` and blurs. */
async function typeWithCaretClick(tbox: TextBox, texts: string[], last: string) {
  tbox.dom.dispatchEvent(new PointerEvent("pointerdown"));
  tbox.dom.dispatchEvent(new FocusEvent("focus"));
  for (const text of texts) {
    tbox.dom.value = text;
    tbox.dom.dispatchEvent(new Event("input"));
    await settle();
  }
  const before = steps();
  tbox.dom.dispatchEvent(new PointerEvent("pointerdown"));
  tbox.dom.value = last;
  tbox.dom.dispatchEvent(new Event("input"));
  await settle();
  tbox.dom.dispatchEvent(new FocusEvent("blur"));
  await settle();
  return { before, after: steps() };
}

describe("number slider", () => {
  /** A NumSlider on x, 200 px wide, so a press at x 198 lands on the right arrow. */
  function slider() {
    const { widget, modal } = mount<NumSlider>("numslider-x", "x");
    rect(widget, 200);
    return { widget, modal };
  }

  const clickArrow = (widget: NumSlider) => widget._on_click!(ev({ x: 198, y: 10 }) as never);

  test("two clicks on an arrow are two steps (J85)", async () => {
    const { widget } = slider();
    clickArrow(widget);
    await settle();
    clickArrow(widget);
    await settle();

    expect(model.x).toBeGreaterThan(0);
    expect(steps()).toBe(2);
    const afterOne = (
      model.toolstack[0] as unknown as { inputs: { prop: { getValue(): number } } }
    ).inputs.prop.getValue();
    await model.toolstack.undo();
    expect(model.x).toBe(afterOne);
  });

  test("three arrow keys are three steps", async () => {
    const { widget } = slider();
    for (const name of ["Right", "Left", "Right"]) {
      key(widget, keymap[name]);
      await settle();
    }
    expect(steps()).toBe(3);
  });

  test("a drag after an arrow click is a step of its own, and one step however far it moves", async () => {
    const { widget, modal } = slider();
    clickArrow(widget);
    await settle();

    widget.realtime = true;
    widget.dragStart(ev({ x: 100, y: 10 }) as never);
    for (const x of [120, 140, 160]) {
      (widget as unknown as { last_time: number }).last_time = 0;
      modal.handlers!.on_pointermove(ev({ x }));
      await settle();
    }
    modal.handlers!.on_pointerup(ev({ x: 160 }));
    await settle();

    expect(steps()).toBe(2);
  });

  test("a value typed after a double click is a step of its own", async () => {
    const { widget } = slider();
    clickArrow(widget);
    await settle();

    widget.swapWithTextbox();
    const tbox = document.body.querySelector("textbox-x") as TextBox;
    tbox.text = "42";
    tbox.onend!(true);
    await settle();

    expect(model.x).toBe(42);
    expect(steps()).toBe(2);
  });

  test("a paste after an arrow click is a step of its own", async () => {
    const { widget } = slider();
    clickArrow(widget);
    await settle();

    cconst.setClipboardData("value", "text/plain", "9");
    widget.clipboardPaste();
    await settle();

    expect(model.x).toBe(9);
    expect(steps()).toBe(2);
  });

  test("a press on an arrow that turns into a drag is one step", async () => {
    const { widget, modal } = slider();
    widget.realtime = true;
    const at = (type: string, x: number) => {
      const e = new PointerEvent(type, { clientX: x, clientY: 10 });
      // happy-dom has no x and y aliases, which the slider reads
      Object.defineProperties(e, { x: { value: x }, y: { value: 10 } });
      return e;
    };
    widget.dispatchEvent(at("pointerdown", 198));
    await settle();
    expect(steps()).toBe(1);

    widget.dispatchEvent(at("pointermove", 160));
    expect(modal.handlers).toBeDefined();
    for (const x of [140, 120]) {
      (widget as unknown as { last_time: number }).last_time = 0;
      modal.handlers!.on_pointermove(ev({ x }));
      await settle();
    }
    modal.handlers!.on_pointerup(ev({ x: 120 }));
    await settle();

    expect(model.x).not.toBe(0);
    expect(steps()).toBe(1);
  });
});

for (const end of ["on_pointerup", "on_pointerdown"]) {
  test(`a vector panel's axis drag ended by ${end} is one step, and the arrow clicks after it are steps of their own`, async () => {
    const { widget: panel } = mount<UIBase<never>>("vector-panel-x", "v");
    // the first delivery of the path schedules a rebuild, which builds the sliders anew
    for (let i = 0; i < 2; i++) {
      panel.update();
      await settle();
    }
    const first = (panel as unknown as { sliders: UIBase<never>[] }).sliders[0];
    const inner = (
      first.tagName === "NUMSLIDER-X"
        ? first
        : (first as unknown as { numslider: NumSlider }).numslider
    ) as NumSlider;
    const modal: { handlers?: Handlers } = {};
    captureModal(inner as never, modal);
    inner.ctx = model as never;
    rect(inner, 200);
    inner.realtime = true;
    let reaches = false;
    for (let w: UIBase<never> | undefined = inner; w; w = w.parentWidget) {
      reaches ||= w === panel;
    }
    expect(reaches).toBe(true);

    inner.dragStart(ev({ x: 100, y: 10 }) as never);
    for (const x of [120, 140]) {
      (inner as unknown as { last_time: number }).last_time = 0;
      modal.handlers!.on_pointermove(ev({ x }));
      await settle();
    }
    modal.handlers![end](ev({ x: 140 }));
    await settle();
    expect(model.v[0]).not.toBe(1);
    expect(steps()).toBe(1);

    for (let i = 0; i < 2; i++) {
      inner._on_click!(ev({ x: 198, y: 10 }) as never);
      await settle();
    }
    expect(steps()).toBe(3);
  });
}

test("a simple slider's drag after a key press is a step of its own", async () => {
  const { widget, modal } = mount<NumSliderSimpleBase<never>>("numslider-simple-base-x", "x");
  rect(widget, 200);
  key(widget, keymap["Right"]);
  await settle();

  widget._startModal(ev({ x: 50 }) as never);
  await settle();
  modal.handlers!.pointermove(ev({ x: 80 }));
  await settle();
  modal.handlers!.pointerup(ev({ x: 80 }));
  await settle();

  expect(steps()).toBe(2);
});

test("a simple slider's drag that writes only at its release is one step", async () => {
  const { widget, modal } = mount<NumSliderSimpleBase<never>>("numslider-simple-base-x", "x");
  rect(widget, 200);
  const canvas = (widget as unknown as { canvas: HTMLCanvasElement }).canvas;
  canvas.width = 200;
  canvas.height = 20;
  widget.loadNumConstraints();
  widget.realtime = false;
  widget._startModal(ev({ x: 50 }) as never);
  await settle();
  modal.handlers!.pointermove(ev({ x: 120 }));
  await settle();
  modal.handlers!.pointerup(ev({ x: 120 }));
  await settle();
  expect(steps()).toBe(1);
});

test("a simple slider's two arrow keys are two steps", async () => {
  const { widget } = mount<NumSliderSimpleBase<never>>("numslider-simple-base-x", "x");
  for (let i = 0; i < 2; i++) {
    key(widget, keymap["Right"]);
    await settle();
  }
  expect(steps()).toBe(2);
});

test("a press, Space and a press on a check are three steps", async () => {
  const { widget } = mount<Check<never>>("check-x", "on");
  const span = widget.shadow.querySelector("span")!;
  // a check toggles on the release over it
  const press = () => {
    span.dispatchEvent(new PointerEvent("pointerdown"));
    span.dispatchEvent(new PointerEvent("pointerup"));
  };
  press();
  await settle();
  key(widget, keymap["Space"]);
  await settle();
  press();
  await settle();

  expect(model.on).toBe(true);
  expect(steps()).toBe(3);
  await model.toolstack.undo();
  expect(model.on).toBe(false);
});

test("two presses on an icon check are two steps", async () => {
  const { widget } = mount<IconCheck<never>>("iconcheck-x", "on");
  widget._on_press();
  await settle();
  widget._on_press();
  await settle();
  expect(steps()).toBe(2);
});

test("Enter on an icon check writes its value, as a press does", async () => {
  const { widget } = mount<IconCheck<never>>("iconcheck-x", "on");
  // IconButton's Enter and Space call click()
  widget.click();
  await settle();
  expect(model.on).toBe(true);
  expect(steps()).toBe(1);
});

test("two picks in a drop box are two steps", async () => {
  const { widget } = mount<DropBox<never>>("dropbox-x", "mode");
  // the path watcher would deliver it on the next update
  widget.prop = model.api.resolvePath(model as never, "mode")!.prop as never;
  for (const id of [1, 2]) {
    await widget._build_menu();
    await (widget._menu as unknown as { _onselect(id: number): Promise<void> })._onselect(id);
    await settle();
  }
  expect(model.mode).toBe(2);
  expect(steps()).toBe(2);
});

describe("text box", () => {
  /** One editing session: focus, type `text`, and commit at blur. */
  async function edit(widget: TextBox, text: string) {
    widget.dom.dispatchEvent(new FocusEvent("focus"));
    widget.dom.value = text;
    widget.dom.dispatchEvent(new Event("input"));
    widget.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
  }

  test("two committed values are two steps", async () => {
    const { widget } = mount<TextBox>("textbox-x", "name");
    await edit(widget, "Soft");
    await edit(widget, "Hard");
    expect(model.name).toBe("Hard");
    expect(steps()).toBe(2);
  });

  test("a realtime session writes on each key and is one step", async () => {
    const { widget } = mount<TextBox>("textbox-x", "name");
    widget.realtime = true;
    widget.dom.dispatchEvent(new FocusEvent("focus"));
    for (const text of ["S", "So", "Sof", "Soft"]) {
      widget.dom.value = text;
      widget.dom.dispatchEvent(new Event("input"));
      await settle();
    }
    widget.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(model.name).toBe("Soft");
    expect(steps()).toBe(1);
  });

  test("two values committed in a number field's text box are two steps", async () => {
    const { widget } = mount<NumSliderWithTextBox>("numslider-textbox-x", "x");
    widget.update();
    const tbox = widget._textbox;
    for (const text of ["5", "7"]) {
      tbox.dom.dispatchEvent(new FocusEvent("focus"));
      tbox.dom.value = text;
      tbox.dom.dispatchEvent(new FocusEvent("blur"));
      await settle();
    }
    expect(model.x).toBe(7);
    expect(steps()).toBe(2);
  });

  test("a realtime session in a number field's text box is one step", async () => {
    const { widget } = mount<NumSliderWithTextBox>("numslider-textbox-x", "x");
    widget.update();
    const tbox = widget._textbox;
    tbox.dom.dispatchEvent(new FocusEvent("focus"));
    for (const text of ["1", "12", "123"]) {
      tbox.dom.value = text;
      tbox.dom.dispatchEvent(new Event("input"));
      await settle();
    }
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(model.x).toBe(123);
    expect(steps()).toBe(1);
  });

  test("a value typed after an arrow press that left the focus in the text box is a step of its own", async () => {
    const { widget } = mount<NumSliderWithTextBox>("numslider-textbox-x", "x");
    widget.realtime = false;
    widget.update();
    const tbox = widget._textbox;
    tbox.dom.dispatchEvent(new FocusEvent("focus"));

    // the slider's press calls preventDefault, so the text box keeps the focus
    const slider = widget.numslider as NumSlider;
    slider.ctx = model as never;
    slider.checkInit();
    rect(slider, 200);
    slider._on_click!(ev({ x: 198, y: 10 }) as never);
    await settle();
    tbox.dom.value = "50";
    tbox.dom.dispatchEvent(new Event("input"));
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();

    expect(model.x).toBe(50);
    expect(steps()).toBe(2);
  });

  test("a value typed and not committed before an arrow press is replaced by the press", async () => {
    const { widget } = mount<NumSliderWithTextBox>("numslider-textbox-x", "x");
    widget.realtime = false;
    widget.update();
    const tbox = widget._textbox;
    tbox.dom.dispatchEvent(new FocusEvent("focus"));
    tbox.dom.value = "50";
    tbox.dom.dispatchEvent(new Event("input"));

    const slider = widget.numslider as NumSlider;
    slider.ctx = model as never;
    slider.checkInit();
    rect(slider, 200);
    slider._on_click!(ev({ x: 198, y: 10 }) as never);
    await settle();
    // the press writes the box's text over with its own value, as on master
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();

    expect(model.x).not.toBe(50);
    expect(steps()).toBe(1);
  });

  test("a realtime typed value with a click inside the box to move the caret is one step", async () => {
    for (const tag of ["numslider-textbox-x", "textbox-x"]) {
      model.toolstack = new ToolStack(model as never);
      model.toolstack.ctx = model as never;
      const { widget } = mount<UIBase<never>>(tag, tag === "textbox-x" ? "name" : "x");
      widget.update();
      const tbox = (
        tag === "textbox-x" ? widget : (widget as unknown as NumSliderWithTextBox)._textbox
      ) as TextBox;
      tbox.dom.dispatchEvent(new PointerEvent("pointerdown"));
      tbox.dom.dispatchEvent(new FocusEvent("focus"));
      for (const text of ["1", "12"]) {
        tbox.dom.value = text;
        tbox.dom.dispatchEvent(new Event("input"));
        await settle();
      }
      tbox.dom.dispatchEvent(new PointerEvent("pointerdown"));
      tbox.dom.value = "123";
      tbox.dom.dispatchEvent(new Event("input"));
      await settle();
      tbox.dom.dispatchEvent(new FocusEvent("blur"));
      await settle();
      expect(steps(), tag).toBe(1);
    }
  });

  // the panel writes the vector, so the head carries the panel's run, not the field's
  test("a realtime value typed into a vector panel's axis with a caret click is one step", async () => {
    const { widget: panel } = mount<UIBase<never>>("vector-panel-x", "v");
    for (let i = 0; i < 2; i++) {
      panel.update();
      await settle();
    }
    const first = (panel as unknown as { sliders: UIBase<never>[] }).sliders[0];
    expect(first.tagName).toBe("NUMSLIDER-TEXTBOX-X");
    const field = first as unknown as NumSliderWithTextBox;
    field.realtime = true;
    const result = await typeWithCaretClick(field._textbox as TextBox, ["5", "56"], "567");
    expect(model.v[0]).toBe(567);
    expect(result).toEqual({ before: 1, after: 1 });
  });

  test("a number field made realtime after it was built writes each key", async () => {
    const widget = UIBase.createElement("numslider-textbox-x") as unknown as NumSliderWithTextBox;
    widget.setAttribute("datapath", "x");
    widget.realtime = false;
    document.body.appendChild(widget);
    widget.ctx = model as never;
    widget.checkInit();
    widget.update();
    widget.realtime = true;
    widget.update();

    const tbox = widget._textbox;
    tbox.dom.dispatchEvent(new FocusEvent("focus"));
    tbox.dom.value = "12";
    tbox.dom.dispatchEvent(new Event("input"));
    await settle();
    expect(model.x).toBe(12);
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(steps()).toBe(1);
  });

  test("keys typed after a press back into a number field's text box are a step of their own", async () => {
    const { widget } = mount<NumSliderWithTextBox>("numslider-textbox-x", "x");
    widget.update();
    const tbox = widget._textbox;
    const type = async (text: string) => {
      tbox.dom.value = text;
      tbox.dom.dispatchEvent(new Event("input"));
      await settle();
    };
    tbox.dom.dispatchEvent(new FocusEvent("focus"));
    await type("5");

    const slider = widget.numslider as NumSlider;
    slider.ctx = model as never;
    slider.checkInit();
    rect(slider, 200);
    slider._on_click!(ev({ x: 198, y: 10 }) as never);
    await settle();

    // the focus never left the text box, so the press back in is all that marks the new edit
    tbox.dom.dispatchEvent(new PointerEvent("pointerdown"));
    await type("9");
    expect(model.x).toBe(9);
    expect(steps()).toBe(3);
  });

  test("two focus sessions of a text area are two steps", async () => {
    const { widget } = mount<TextArea<never>>("text-area-x", "name");
    for (const text of ["Soft", "Hard"]) {
      widget.dom.dispatchEvent(new FocusEvent("focus"));
      widget.dom.value = text;
      widget.dom.dispatchEvent(new Event("input"));
      widget.dom.dispatchEvent(new FocusEvent("blur"));
      await settle();
    }
    expect(model.name).toBe("Hard");
    expect(steps()).toBe(2);
  });
});

describe("colour picker", () => {
  function picker() {
    const { widget: frame } = mount<Container<never>>("container-x");
    const widget = frame.colorPicker("color") as unknown as ColorPicker<never>;
    widget.ctx = model as never;
    widget.checkInit();
    const hue = widget.field.shadow.querySelector("huefield-x") as unknown as HueField<never>;
    const satval = widget.field.shadow.querySelector(
      "satvalfield-x"
    ) as unknown as SatValField<never>;
    return { widget, hue, satval };
  }

  /** Presses `field` at (x, y), moves once, and releases. */
  async function drag(field: HueField<never> | SatValField<never>, x: number, y: number) {
    const modal: { handlers?: Handlers } = {};
    captureModal(field as never, modal);
    rect(field.canvas, 200, 200);
    const target = field.tagName === "HUEFIELD-X" ? field : field.canvas;
    target.dispatchEvent(new MouseEvent("mousedown", { clientX: x, clientY: y }));
    await settle();
    modal.handlers!.on_mousemove(new MouseEvent("mousemove", { clientX: x + 20, clientY: y + 20 }));
    await settle();
    modal.handlers!.on_mouseup(new MouseEvent("mouseup"));
    await settle();
  }

  // the picker writes the colour, so the head carries the picker's run, not the field's
  test("a realtime value typed into its hue field with a caret click is one step", async () => {
    const { widget } = picker();
    widget.update();
    await settle();
    const field = (widget as unknown as { h: UIBase<never> }).h;
    // numslider-simple-x, a slider-with-text-box like numslider-textbox-x
    expect(field.tagName).toBe("NUMSLIDER-SIMPLE-X");
    const box = field as unknown as NumSliderWithTextBox;
    box.ctx = model as never;
    box.realtime = true;
    box.update();
    const start = Array.from(model.color);
    const result = await typeWithCaretClick(box._textbox as TextBox, ["0.5", "0.55"], "0.555");
    expect(Array.from(model.color)).not.toEqual(start);
    expect(result).toEqual({ before: 1, after: 1 });
  });

  test("a hue drag after a saturation drag is a step of its own (J86)", async () => {
    const { satval, hue } = picker();
    await drag(satval, 60, 60);
    expect(steps()).toBe(1);
    const afterSatVal = Array.from(model.color);

    await drag(hue, 40, 10);
    expect(Array.from(model.color)).not.toEqual(afterSatVal);
    expect(steps()).toBe(2);
  });

  test("a colour typed into its text box after a drag is a step of its own (J98)", async () => {
    const { widget, satval } = picker();
    await drag(satval, 60, 60);
    expect(steps()).toBe(1);

    const box = widget.cssText;
    box.dom.dispatchEvent(new FocusEvent("focus"));
    box.dom.value = "#ff0000";
    box.dom.dispatchEvent(new Event("input"));
    box.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();

    expect(model.color[0]).toBeCloseTo(1);
    expect(model.color[1]).toBeCloseTo(0);
    expect(steps()).toBe(2);
  });

  test("two arrow keys on the hue field are two steps", async () => {
    const { hue } = picker();
    for (let i = 0; i < 2; i++) {
      key(hue, keymap["Right"]);
      await settle();
    }
    expect(steps()).toBe(2);
  });

  test("three arrow keys on the saturation field are three steps", async () => {
    const { satval } = picker();
    for (const name of ["Left", "Down", "Left"]) {
      key(satval, keymap[name]);
      await settle();
    }
    expect(steps()).toBe(3);
  });

  test("a colour typed after a drag that left the focus in the text box is a step of its own", async () => {
    const { widget, satval } = picker();
    const box = widget.cssText;
    box.dom.dispatchEvent(new FocusEvent("focus"));
    box.dom.value = "#00ff00";
    box.dom.dispatchEvent(new Event("input"));
    await settle();

    // the field's press calls preventDefault, so the box keeps the focus through the drag
    await drag(satval, 60, 60);
    box.dom.dispatchEvent(new PointerEvent("pointerdown"));
    box.dom.value = "#ff0000";
    box.dom.dispatchEvent(new Event("input"));
    await settle();

    expect(model.color[0]).toBeCloseTo(1);
    expect(steps()).toBe(3);
  });

  test("a paste after a drag is a step of its own", async () => {
    const { widget, satval } = picker();
    await drag(satval, 60, 60);

    cconst.setClipboardData("color", "text/plain", "rgba(255, 0, 0, 1)");
    widget.clipboardPaste();
    await settle();

    expect(model.color[0]).toBeCloseTo(1);
    expect(model.color[1]).toBeCloseTo(0);
    expect(steps()).toBe(2);
  });
});

describe("the switch", () => {
  function twoArrowClicks(widget: NumSlider) {
    rect(widget, 200);
    return (async () => {
      for (let i = 0; i < 2; i++) {
        widget._on_click!(ev({ x: 198, y: 10 }) as never);
        await settle();
      }
    })();
  }

  test("UIBase.mergeConsecutiveEdits merges two arrow clicks into one step again", async () => {
    UIBase.mergeConsecutiveEdits = true;
    const { widget } = mount<NumSlider>("numslider-x", "x");
    await twoArrowClicks(widget);
    expect(steps()).toBe(1);
  });

  test("a widget's own false overrides the app's true", async () => {
    UIBase.mergeConsecutiveEdits = true;
    const { widget } = mount<NumSlider>("numslider-x", "x");
    widget.mergeConsecutiveEdits = false;
    await twoArrowClicks(widget);
    expect(steps()).toBe(2);
  });

  test("a container's true reaches the widgets inside it", async () => {
    const { widget: frame } = mount<Container<never>>("container-x");
    frame.mergeConsecutiveEdits = true;
    const widget = UIBase.createElement("numslider-x") as unknown as NumSlider;
    widget.setAttribute("datapath", "x");
    frame.add(widget as never);
    widget.ctx = model as never;
    widget.checkInit();
    expect(widget.mergeConsecutiveEdits).toBe(true);
    await twoArrowClicks(widget);
    expect(steps()).toBe(1);

    frame.mergeConsecutiveEdits = undefined;
    expect(widget.mergeConsecutiveEdits).toBe(false);
  });
});
