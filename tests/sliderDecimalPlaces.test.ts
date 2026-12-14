import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import { keymap } from "../scripts/path-controller/util/events";
import type {
  NumSlider,
  NumSliderSimpleBase,
  NumSliderWithTextBox,
} from "../scripts/widgets/ui_numsliders";

// A slider bound to a datapath writes the value it shows: rounded to its decimal places, in its
// display unit, whether the value comes from a drag, an arrow, a key or the text box (J101).
// The model itself does not round, and a value it delivers is kept as it is

/** Doubles as the data-api root, since path resolution starts at the context. */
class Model {
  radius = 10;
  amount = 0;
  length = 0;
  loose = 0;
  fraction = 0.5;
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

let model: Model;
/** Every value the model's properties were set to, by path. */
let writes: Record<string, number[]>;

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
  _setModalAreaClass({ lock() {}, unlock() {} });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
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
  writes = { radius: [], amount: [], length: [], loose: [], fraction: [] };
  const api = new DataAPI<never>();
  const def = api.mapStruct(Model);
  const record = (key: string) => (value: number) => writes[key].push(value);
  def
    .float("radius", "radius", "Radius")
    .range(1, 256)
    .step(0.37)
    .decimalPlaces(0)
    .noUnits()
    .on("change", record("radius"));
  def
    .float("amount", "amount", "Amount")
    .range(-1000, 1000)
    .step(0.037)
    .decimalPlaces(2)
    .noUnits()
    .on("change", record("amount"));
  // stored in meters, shown in centimeters to one place
  def
    .float("length", "length", "Length")
    .range(-1000, 1000)
    .step(0.0037)
    .decimalPlaces(1)
    .baseUnit("meter")
    .displayUnit("centimeter")
    .on("change", record("length"));
  // decimalPlaces left at the default
  def
    .float("loose", "loose", "Loose")
    .range(-1000, 1000)
    .step(0.037)
    .noUnits()
    .on("change", record("loose"));
  // both bounds lie off the two-place grid
  def
    .float("fraction", "fraction", "Fraction")
    .range(0.001, 0.999)
    .step(0.037)
    .decimalPlaces(2)
    .noUnits()
    .on("change", record("fraction"));
  api.rootContextStruct = def;
  buildToolSysAPI(api as unknown as DataAPI, false);
  model.api = api;
  model.toolstack = new ToolStack(model as never);
  model.toolstack.ctx = model as never;
});

afterEach(() => {
  document.body.innerHTML = "";
});

type Handlers = Record<string, (e: unknown) => void>;

function mount<T extends UIBase<never>>(tag: string, path: string) {
  const widget = UIBase.createElement(tag) as unknown as T;
  widget.setAttribute("datapath", path);
  document.body.appendChild(widget);
  widget.ctx = model as never;
  widget.checkInit();
  widget.update();
  flushPathNotifications();
  const modal: { handlers?: Handlers } = {};
  widget.pushModal = ((h: Handlers) => {
    modal.handlers = h;
  }) as never;
  widget.popModal = (() => {
    modal.handlers = undefined;
  }) as never;
  return { widget, modal };
}

async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise<void>((accept) => setTimeout(accept, 0));
  }
}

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

const whole = (values: number[]) => values.every((v) => Number.isInteger(v));
const places = (values: number[], n: number) =>
  values.every((v) => Math.abs(v * 10 ** n - Math.round(v * 10 ** n)) < 1e-6);

/** Drags `widget` (a NumSlider) from x 100 across `xs`, then releases. */
async function dragRoller(widget: NumSlider, modal: { handlers?: Handlers }, xs: number[]) {
  rect(widget, 200);
  widget.dragStart(ev({ x: 100, y: 10 }) as never);
  for (const x of xs) {
    (widget as unknown as { last_time: number }).last_time = 0;
    modal.handlers!.on_pointermove(ev({ x }));
    await settle();
  }
  modal.handlers!.on_pointerup(ev({ x: xs[xs.length - 1] }));
  await settle();
}

describe("a drag writes values rounded to the property's decimal places", () => {
  test("a realtime drag of numslider-x writes whole numbers at every move", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "radius");
    widget.realtime = true;
    await dragRoller(widget, modal, [113, 127, 141, 163]);
    expect(writes.radius.length).toBeGreaterThan(1);
    expect(whole(writes.radius)).toBe(true);
    expect(model.radius).not.toBe(10);
    expect(widget.value).toBe(model.radius);
  });

  test("a drag of numslider-x that writes at its end writes a whole number", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "radius");
    widget.realtime = false;
    await dragRoller(widget, modal, [113, 127, 141]);
    expect(writes.radius.length).toBeGreaterThan(0);
    expect(whole(writes.radius)).toBe(true);
  });

  test("a drag of numslider-simple-base-x writes whole numbers", async () => {
    const { widget, modal } = mount<NumSliderSimpleBase<never>>(
      "numslider-simple-base-x",
      "radius"
    );
    rect(widget, 200);
    const canvas = (widget as unknown as { canvas: HTMLCanvasElement }).canvas;
    canvas.width = 200;
    canvas.height = 20;
    widget.realtime = true;
    widget._startModal(ev({ x: 37 }) as never);
    for (const x of [53, 91, 117]) {
      modal.handlers!.pointermove(ev({ x }));
      await settle();
    }
    modal.handlers!.pointerup(ev({ x: 117 }));
    await settle();
    expect(writes.radius.length).toBeGreaterThan(1);
    expect(whole(writes.radius)).toBe(true);
  });

  test("with decimalPlaces(2), a drag writes at most two decimals", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "amount");
    widget.realtime = true;
    await dragRoller(widget, modal, [113, 127, 141, 163]);
    expect(writes.amount.length).toBeGreaterThan(1);
    expect(writes.amount.some((v) => !Number.isInteger(v))).toBe(true);
    expect(places(writes.amount, 2)).toBe(true);
  });

  test("with a display unit, the value is rounded in that unit", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "length");
    widget.realtime = true;
    await dragRoller(widget, modal, [113, 127, 141, 163]);
    expect(writes.length.length).toBeGreaterThan(1);
    // one place in centimeters is three places in meters
    expect(places(writes.length, 3)).toBe(true);
    expect(places(writes.length, 2)).toBe(false);
  });
});

describe("other inputs agree with a drag", () => {
  test("an arrow click and arrow keys write rounded values", async () => {
    const { widget } = mount<NumSlider>("numslider-x", "amount");
    rect(widget, 200);
    widget._on_click!(ev({ x: 198, y: 10 }) as never);
    await settle();
    key(widget, keymap["Right"]);
    await settle();
    expect(writes.amount.length).toBe(2);
    expect(places(writes.amount, 2)).toBe(true);
    expect(places(writes.amount, 1)).toBe(false);
  });

  test("a value typed into numslider-textbox-x is rounded", async () => {
    const { widget } = mount<NumSliderWithTextBox>("numslider-textbox-x", "radius");
    const tbox = widget._textbox;
    tbox.dom.dispatchEvent(new FocusEvent("focus"));
    tbox.dom.value = "10.6";
    tbox.dom.dispatchEvent(new Event("input"));
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(model.radius).toBe(11);
  });
});

describe("a step the rounding would swallow moves one shown unit", () => {
  test("arrow clicks and keys of a 0.37 step on a whole-number field move by one", async () => {
    const { widget } = mount<NumSlider>("numslider-x", "radius");
    rect(widget, 200);
    // the right arrow, then the left arrow with Shift, which takes a tenth of the step
    widget._on_click!(ev({ x: 198, y: 10 }) as never);
    await settle();
    expect(model.radius).toBe(11);
    widget._on_click!(ev({ x: 2, y: 10, shiftKey: true }) as never);
    await settle();
    expect(model.radius).toBe(10);
    key(widget, keymap["Left"]);
    await settle();
    expect(model.radius).toBeLessThan(10);
    expect(whole(writes.radius)).toBe(true);
  });

  test("a simple slider's arrow keys move by one", async () => {
    const { widget } = mount<NumSliderSimpleBase<never>>("numslider-simple-base-x", "radius");
    for (const [name, shift] of [
      ["Right", false],
      ["Right", true],
      ["Left", true],
    ] as const) {
      const e = new KeyboardEvent("keydown", { shiftKey: shift });
      Object.defineProperty(e, "keyCode", { value: keymap[name] });
      widget.dispatchEvent(e);
      await settle();
    }
    expect(writes.radius).toEqual([11, 12, 11]);
  });
});

describe("a property that did not set decimalPlaces is not rounded", () => {
  test("a drag writes the values it reaches", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "loose");
    widget.realtime = true;
    await dragRoller(widget, modal, [113, 127, 141, 163]);
    expect(writes.loose.length).toBeGreaterThan(1);
    expect(places(writes.loose, 4)).toBe(false);
  });
});

describe("Escape puts back the start value as it was", () => {
  test("a drag from 10.92 cancelled by Escape leaves 10.92", async () => {
    model.radius = 10.92;
    const { widget, modal } = mount<NumSlider>("numslider-x", "radius");
    widget.realtime = true;
    rect(widget, 200);
    widget.dragStart(ev({ x: 100, y: 10 }) as never);
    for (const x of [140, 180]) {
      (widget as unknown as { last_time: number }).last_time = 0;
      modal.handlers!.on_pointermove(ev({ x }));
      await settle();
    }
    expect(model.radius).not.toBe(10.92);
    const esc = new KeyboardEvent("keydown");
    Object.defineProperty(esc, "keyCode", { value: 27 });
    modal.handlers!.on_keydown(esc);
    await settle();
    expect(model.radius).toBe(10.92);
  });

  test("a simple slider's drag from 10.92 cancelled by Escape leaves 10.92", async () => {
    model.radius = 10.92;
    const { widget, modal } = mount<NumSliderSimpleBase<never>>(
      "numslider-simple-base-x",
      "radius"
    );
    rect(widget, 200);
    const canvas = (widget as unknown as { canvas: HTMLCanvasElement }).canvas;
    canvas.width = 200;
    canvas.height = 20;
    widget.realtime = true;
    widget._startModal(ev({ x: 120 }) as never);
    await settle();
    expect(model.radius).not.toBe(10.92);
    const esc = new KeyboardEvent("keydown");
    Object.defineProperty(esc, "keyCode", { value: keymap["Escape"] });
    modal.handlers!.keydown(esc);
    await settle();
    expect(model.radius).toBe(10.92);
  });
});

describe("the model does not round", () => {
  test("a value delivered from the model stays as it is, and the slider writes nothing", async () => {
    const { widget } = mount<NumSliderSimpleBase<never>>("numslider-simple-base-x", "radius");
    model.radius = 10.92;
    model.api.notifyChange("radius");
    flushPathNotifications();
    widget.update();
    await settle();
    expect(widget.value).toBe(10.92);
    expect(writes.radius).toEqual([]);
    expect(model.toolstack.length).toBe(0);
  });

  test("a write through the data API is not rounded", () => {
    model.api.setValue(model as never, "radius", 10.92);
    expect(model.radius).toBe(10.92);
  });
});

describe("negative values round like positive ones", () => {
  test("a drag below zero with decimalPlaces(2) writes at most two decimals", async () => {
    model.amount = -5;
    const { widget, modal } = mount<NumSlider>("numslider-x", "amount");
    widget.realtime = true;
    await dragRoller(widget, modal, [87, 73, 59, 37]);
    expect(writes.amount.length).toBeGreaterThan(1);
    expect(writes.amount.every((v) => v < 0)).toBe(true);
    expect(writes.amount.some((v) => !Number.isInteger(v))).toBe(true);
    expect(places(writes.amount, 2)).toBe(true);
  });

  test("an arrow below zero writes a rounded value", async () => {
    model.amount = -5.004;
    const { widget } = mount<NumSlider>("numslider-x", "amount");
    rect(widget, 200);
    widget._on_click!(ev({ x: 2, y: 10 }) as never);
    await settle();
    expect(writes.amount.length).toBe(1);
    expect(writes.amount[0]).toBeLessThan(-5);
    expect(places(writes.amount, 2)).toBe(true);
  });
});

describe("a press that moves nothing writes nothing", () => {
  test("numslider-x with realtime off leaves 0.12345 and the undo stack alone", async () => {
    model.amount = 0.12345;
    const { widget, modal } = mount<NumSlider>("numslider-x", "amount");
    widget.realtime = false;
    await dragRoller(widget, modal, []);
    expect(model.amount).toBe(0.12345);
    expect(writes.amount).toEqual([]);
    expect(model.toolstack.length).toBe(0);
  });

  test("a drag that does move still writes once at its end", async () => {
    model.amount = 0.12345;
    const { widget, modal } = mount<NumSlider>("numslider-x", "amount");
    widget.realtime = false;
    await dragRoller(widget, modal, [113, 127, 141]);
    expect(writes.amount.length).toBe(1);
    expect(places(writes.amount, 2)).toBe(true);
  });
});

// a bound off the grid gives way to the nearest shown value inside the range, so the slider
// still writes what it shows
describe("a bound off the rounding grid", () => {
  test("a drag past a maximum of 0.999 writes 0.99", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "fraction");
    widget.realtime = true;
    await dragRoller(widget, modal, [180, 260, 400, 600, 900]);
    expect(model.fraction).toBe(0.99);
    expect(writes.fraction.every((v) => v <= 0.99)).toBe(true);
    expect(places(writes.fraction, 2)).toBe(true);
  });

  test("a drag past a minimum of 0.001 writes 0.01", async () => {
    const { widget, modal } = mount<NumSlider>("numslider-x", "fraction");
    widget.realtime = true;
    await dragRoller(widget, modal, [20, -60, -200, -400, -700]);
    expect(model.fraction).toBe(0.01);
    expect(places(writes.fraction, 2)).toBe(true);
  });

  test("a simple slider pressed at its right end writes 0.99", async () => {
    const { widget, modal } = mount<NumSliderSimpleBase<never>>(
      "numslider-simple-base-x",
      "fraction"
    );
    rect(widget, 200);
    const canvas = (widget as unknown as { canvas: HTMLCanvasElement }).canvas;
    canvas.width = 200;
    canvas.height = 20;
    widget.realtime = true;
    widget._startModal(ev({ x: 400 }) as never);
    modal.handlers!.pointerup(ev({ x: 400 }));
    await settle();
    expect(model.fraction).toBe(0.99);
  });
});
