import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { iconmanager, UIBase } from "../scripts/core/ui_base";
import "../scripts/pathux";
import { DataAPI } from "../scripts/path-controller/controller/controller";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { flushPathNotifications } from "../scripts/path-controller/controller/pathwatch";
import { keymap } from "../scripts/path-controller/util/events";
import type { NumSlider, NumSliderWithTextBox } from "../scripts/widgets/ui_numsliders";
import type { TextBox } from "../scripts/widgets/ui_textbox";

// Text the model clamped or refused may stay in a field's text box only while the box has the
// focus. Once the focus leaves, the box shows the model's value (J102, and the read-only case
// of J97)

/** Doubles as the data-api root, since path resolution starts at the context. */
class Model {
  radius = 256;
  width = 1024;
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

let model: Model;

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
  const api = new DataAPI<never>();
  const def = api.mapStruct(Model);
  def.float("radius", "radius", "Radius").range(1, 256).step(1).decimalPlaces(0).noUnits();
  def.int("width", "width", "Width").range(1, 4096).readOnly();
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
  // a field's slider and text box build their own path watchers at their first update
  const field = widget as unknown as Partial<NumSliderWithTextBox>;
  for (const inner of [field.numslider, field._textbox]) {
    inner?.checkInit();
    inner?.update();
  }
  flushPathNotifications();
  return widget;
}

async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise<void>((accept) => setTimeout(accept, 0));
  }
  flushPathNotifications();
}

function key(target: EventTarget, keyCode: number) {
  const e = new KeyboardEvent("keydown");
  Object.defineProperty(e, "keyCode", { value: keyCode });
  target.dispatchEvent(e);
}

/** Focuses `tbox` and types `text` into it, a key at a time as input events. */
async function type(tbox: TextBox, text: string) {
  tbox.dom.dispatchEvent(new FocusEvent("focus"));
  for (let i = 1; i <= text.length; i++) {
    tbox.dom.value = text.slice(0, i);
    tbox.dom.dispatchEvent(new Event("input"));
    await settle();
  }
}

/** Ends the edit as Enter does: the key, then the blur it causes. */
function enter(tbox: TextBox) {
  key(tbox.dom, keymap["Enter"]);
  tbox.dom.dispatchEvent(new FocusEvent("blur"));
}

const fields = ["numslider-textbox-x", "numslider-simple-x"];

// a realtime field writes each key, while one with realtime off writes at the end of the edit,
// as the paint app's typed fields do
for (const tag of fields) {
  for (const realtime of [false, true]) {
    const build = (path: string) => {
      const field = mount<NumSliderWithTextBox>(tag, path);
      field.realtime = realtime;
      return { field, tbox: field._textbox };
    };

    describe(`${tag}, realtime ${realtime}: a typed value past the range`, () => {
      test("at the maximum, 999 then Enter leaves the maximum in the box", async () => {
        const { tbox } = build("radius");
        expect(tbox.text).toBe("256");
        await type(tbox, "999");
        enter(tbox);
        await settle();
        expect(model.radius).toBe(256);
        expect(tbox.text).toBe("256");
      });

      test("below the maximum, 999 then a blur leaves the maximum in the box", async () => {
        model.radius = 100;
        const { tbox } = build("radius");
        await type(tbox, "999");
        tbox.dom.dispatchEvent(new FocusEvent("blur"));
        await settle();
        expect(model.radius).toBe(256);
        expect(tbox.text).toBe("256");
      });

      test("Escape leaves the model's value in the box", async () => {
        const { tbox } = build("radius");
        tbox.revertOnAbort = true;
        await type(tbox, "999");
        key(tbox.dom, keymap["Escape"]);
        tbox.dom.dispatchEvent(new FocusEvent("blur"));
        await settle();
        expect(model.radius).toBe(256);
        expect(tbox.text).toBe("256");
      });
    });

    describe(`${tag}, realtime ${realtime}: a read-only number`, () => {
      for (const [name, end] of [
        ["Enter", enter],
        ["a blur", (tbox: TextBox) => tbox.dom.dispatchEvent(new FocusEvent("blur"))],
      ] as const) {
        test(`a digit ended by ${name} leaves the model's value in the box and the slider`, async () => {
          const { field, tbox } = build("width");
          await type(tbox, "9");
          end(tbox);
          await settle();
          expect(model.width).toBe(1024);
          expect(tbox.text).toBe("1024");
          expect(field.numslider.value).toBe(1024);
          expect(model.toolstack.length).toBe(0);
        });
      }
    });
  }

  test(`${tag}: while the box has the focus, the typed text stays`, async () => {
    const field = mount<NumSliderWithTextBox>(tag, "radius");
    field.realtime = false;
    const tbox = field._textbox;
    await type(tbox, "999");
    field.update();
    tbox.update();
    expect(tbox.text).toBe("999");
  });
}

describe("numslider-textbox-x on a read-only number", () => {
  test("a drag leaves the slider and the box at the model's value", async () => {
    const field = mount<NumSliderWithTextBox>("numslider-textbox-x", "width");
    const slider = field.numslider as NumSlider;
    const modal: { handlers?: Handlers } = {};
    slider.pushModal = ((h: Handlers) => {
      modal.handlers = h;
    }) as never;
    slider.popModal = (() => {
      modal.handlers = undefined;
    }) as never;
    const r = { x: 0, y: 0, width: 200, height: 20, left: 0, top: 0, right: 200, bottom: 20 };
    slider.getBoundingClientRect = (() => r) as never;
    slider.realtime = true;
    const ev = (x: number) => ({
      x,
      y       : 10,
      shiftKey: false,
      preventDefault() {},
      stopPropagation() {},
    });
    slider.dragStart(ev(100) as never);
    // an int's default step is 0.1, so each move must cover hundreds of pixels to change it
    for (const x of [600, 1100, 1600]) {
      (slider as unknown as { last_time: number }).last_time = 0;
      modal.handlers!.on_pointermove(ev(x));
    }
    modal.handlers!.on_pointerup(ev(1600));
    await settle();
    expect(model.width).toBe(1024);
    expect(slider.value).toBe(1024);
    expect(field._textbox.text).toBe("1024");
  });

  test("an arrow click leaves the slider and the box at the model's value", async () => {
    const field = mount<NumSliderWithTextBox>("numslider-textbox-x", "width");
    const slider = field.numslider as NumSlider;
    const r = { x: 0, y: 0, width: 200, height: 20, left: 0, top: 0, right: 200, bottom: 20 };
    slider.getBoundingClientRect = (() => r) as never;
    slider._on_click!({
      x       : 198,
      y       : 10,
      shiftKey: false,
      preventDefault() {},
      stopPropagation() {},
    } as never);
    await settle();
    expect(slider.value).toBe(1024);
    expect(field._textbox.text).toBe("1024");
  });
});

describe("a plain textbox-x bound to a number", () => {
  for (const [path, typed, shown] of [
    ["radius", "999", "256"],
    ["width", "9", "1024"],
  ] as const) {
    test(`on ${path}, ${typed} then a blur leaves ${shown}`, async () => {
      const tbox = mount<TextBox>("textbox-x", path);
      await type(tbox, typed);
      tbox.dom.dispatchEvent(new FocusEvent("blur"));
      await settle();
      expect(tbox.text).toBe(shown);
    });
  }
});

describe("a plain textbox-x after a parse error", () => {
  test("abc then 999 and a blur leaves the maximum once the OK flash ends", async () => {
    const tbox = mount<TextBox>("textbox-x", "radius");
    await type(tbox, "abc");
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(tbox._had_error).toBe(true);
    await type(tbox, "999");
    tbox.dom.dispatchEvent(new FocusEvent("blur"));
    await settle();
    expect(model.radius).toBe(256);
    // the OK flash runs for about 355ms
    await new Promise<void>((accept) => setTimeout(accept, 600));
    await settle();
    expect(tbox.text).toBe("256");
  });
});
