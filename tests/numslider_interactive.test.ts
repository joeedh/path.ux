import { test, expect, beforeAll, afterEach } from "vitest";
import { iconmanager } from "../scripts/core/ui_base";
import "../scripts/pathux";
import { NumSlider, NumSliderSimpleBase } from "../scripts/widgets/ui_numsliders";
import { clearTimersAfterFile } from "./support/fileTimers";

/** Everything the model heard, oldest first. */
let log: string[] = [];
let value = 1;

/** A model with the interactive hooks; `hooks: false` leaves them out. */
function makeModel(hooks = true) {
  const model: Record<string, unknown> = {
    getValue      : () => value,
    setValue: (_ctx: unknown, path: string, v: number) => {
      value = v;
      log.push(`set ${path} ${v}`);
    },
    resolvePath   : () => undefined,
    getMeta       : () => undefined,
    getDescription: () => "",
  };
  if (hooks) {
    let next = 0;
    model.beginInteractive = (_ctx: unknown, path: string) => {
      log.push(`begin ${path}`);
      return ++next;
    };
    model.endInteractive = (_ctx: unknown, token: unknown, cancelled: boolean) => {
      log.push(`end ${String(token)} ${cancelled ? "cancelled" : "committed"}`);
    };
  }
  return model;
}

type Handlers = Record<string, (e: unknown) => void>;

/** Mounts a slider on `datapath="x"` and captures the modal handlers its drag pushes. */
function mount<T extends HTMLElement>(tag: string, model: Record<string, unknown>) {
  const slider = document.createElement(tag) as unknown as T & {
    ctx: unknown;
    useDataPathUndo: boolean;
    checkInit(): void;
    pushModal(h: Handlers): void;
    popModal(): void;
    _pathInteractive: unknown;
  };
  slider.setAttribute("datapath", "x");
  document.body.appendChild(slider);
  slider.ctx = { api: model, state: {}, toolstack: {}, screen: {} };
  slider.useDataPathUndo = false;
  slider.checkInit();
  const modal: { handlers?: Handlers } = {};
  slider.pushModal = (h: Handlers) => {
    modal.handlers = h;
  };
  slider.popModal = () => {
    modal.handlers = undefined;
  };
  return { slider, modal };
}

/** A pointer or key event the handlers can read. */
function ev(fields: Record<string, unknown> = {}) {
  return { x: 0, y: 0, shiftKey: false, preventDefault() {}, stopPropagation() {}, ...fields };
}

clearTimersAfterFile();

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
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

afterEach(() => {
  document.body.innerHTML = "";
  log = [];
  value = 1;
});

/** The slider's value when the last dragNumSlider pressed it. */
let start = 0;

/** Drags a NumSlider: press, two moves past the 35 ms throttle, then `finish`. */
async function dragNumSlider(model: Record<string, unknown>, finish: (h: Handlers) => void) {
  const { slider, modal } = mount<NumSlider>("numslider-x", model);
  log = [];
  start = slider.value as number;
  slider.dragStart(ev({ x: 10 }) as PointerEvent);
  expect(modal.handlers).toBeDefined();
  for (const x of [40, 80]) {
    (slider as unknown as { last_time: number }).last_time = 0;
    modal.handlers!.on_pointermove(ev({ x }));
  }
  finish(modal.handlers!);
  expect(modal.handlers).toBeUndefined();
  return slider;
}

test("a NumSlider drag's writes all come between beginInteractive and endInteractive", async () => {
  const slider = await dragNumSlider(makeModel(), (h) => h.on_pointerup(ev()));
  expect(log[0]).toBe("begin x");
  expect(log.at(-1)).toBe("end 1 committed");
  const sets = log.slice(1, -1);
  expect(sets.length).toBeGreaterThan(0);
  expect(sets.every((s) => s.startsWith("set x "))).toBe(true);
  expect(slider._pathInteractive).toBeUndefined();
});

test("Escape writes the start value inside the drag, then ends it cancelled", async () => {
  await dragNumSlider(makeModel(), (h) => h.on_keydown(ev({ keyCode: 27 })));
  expect(log[0]).toBe("begin x");
  expect(log.slice(1, -2).some((s) => s !== `set x ${start}`)).toBe(true);
  expect(log.at(-2)).toBe(`set x ${start}`);
  expect(log.at(-1)).toBe("end 1 cancelled");
});

test("a second press during a drag ends it as committed", async () => {
  await dragNumSlider(makeModel(), (h) => h.on_pointerdown(ev()));
  expect(log.at(-1)).toBe("end 1 committed");
});

test("a model without the hooks sees only the writes", async () => {
  const slider = await dragNumSlider(makeModel(false), (h) => h.on_pointerup(ev()));
  expect(log.length).toBeGreaterThan(0);
  expect(log.every((s) => s.startsWith("set x "))).toBe(true);
  expect(slider._pathInteractive).toBeUndefined();
});

test("a simple slider's drag begins before the press's write and ends after the last", () => {
  const { slider, modal } = mount<NumSliderSimpleBase>("numslider-simple-base-x", makeModel());
  // _setFromMouse needs a laid-out canvas; this test is about the order, not the values
  (slider as unknown as { _setFromMouse(e: unknown): void })._setFromMouse = (e: unknown) => {
    slider.setValue((e as { x: number }).x, true, true);
  };
  log = [];
  slider._startModal(ev({ x: 5 }) as PointerEvent);
  modal.handlers!.pointermove(ev({ x: 6 }));
  modal.handlers!.pointerup(ev());
  expect(log[0]).toBe("begin x");
  expect(log.at(-1)).toBe("end 1 committed");
  expect(log.slice(1, -1).every((s) => s.startsWith("set x "))).toBe(true);
  expect(log.slice(1, -1).length).toBeGreaterThan(0);
});

test("beginning a drag ends one the widget never ended, as committed", () => {
  const { slider } = mount<NumSlider>("numslider-x", makeModel());
  log = [];
  slider.beginPathInteractive();
  slider.beginPathInteractive();
  slider.endPathInteractive(false);
  slider.endPathInteractive(false);
  expect(log).toEqual(["begin x", "end 1 committed", "begin x", "end 2 committed"]);
});

test("a second press ends a NumSlider drag the way a release does", async () => {
  const slider = await dragNumSlider(makeModel(), (h) => h.on_pointerdown(ev()));
  expect(log.at(-1)).toBe("end 1 committed");
  // one break as the drag starts (beginUndoStep) and one as the second press ends it
  expect(slider.pathUndoGen).toBe(2);
});

/** Starts a simple slider drag with one move, without ending it. */
function startSimpleDrag() {
  const { slider, modal } = mount<NumSliderSimpleBase>("numslider-simple-base-x", makeModel());
  (slider as unknown as { _setFromMouse(e: unknown): void })._setFromMouse = (e: unknown) => {
    slider.setValue((e as { x: number }).x, true, true);
  };
  log = [];
  start = slider.value as number;
  slider._startModal(ev({ x: 5 }) as PointerEvent);
  modal.handlers!.pointermove(ev({ x: 6 }));
  return { slider, modal };
}

test("Escape on a simple slider writes the start value inside the drag, then ends it cancelled", () => {
  const { modal } = startSimpleDrag();
  modal.handlers!.keydown(ev({ keyCode: 27 }));
  expect(modal.handlers).toBeUndefined();
  expect(log[0]).toBe("begin x");
  expect(log.at(-2)).toBe(`set x ${start}`);
  expect(log.at(-1)).toBe("end 1 cancelled");
});

test("Enter on a simple slider ends the drag committed", () => {
  const { modal } = startSimpleDrag();
  modal.handlers!.keydown(ev({ keyCode: 13 }));
  expect(log.at(-1)).toBe("end 1 committed");
  expect(log.slice(1, -1).every((s) => s.startsWith("set x "))).toBe(true);
});

test("removing a slider mid-drag ends its drag as committed", () => {
  const { slider } = startSimpleDrag();
  slider.remove();
  expect(log.at(-1)).toBe("end 1 committed");
  expect(slider._pathInteractive).toBeUndefined();

  const { slider: ns, modal } = mount<NumSlider>("numslider-x", makeModel());
  log = [];
  ns.dragStart(ev({ x: 10 }) as PointerEvent);
  expect(modal.handlers).toBeDefined();
  ns.remove();
  expect(log).toEqual(["begin x", "end 1 committed"]);
});

test("a second press fires on_change as often as Enter does", () => {
  const firesOnExit = (exit: (h: Handlers) => void) => {
    const { slider, modal } = mount<NumSlider>("numslider-x", makeModel());
    slider.realtime = false;
    let fired = 0;
    slider.on_change = () => {
      fired++;
    };
    slider.dragStart(ev({ x: 10 }) as PointerEvent);
    (slider as unknown as { last_time: number }).last_time = 0;
    modal.handlers!.on_pointermove(ev({ x: 60 }));
    fired = 0;
    exit(modal.handlers!);
    expect(log.at(-1)).toMatch(/^end \d+ committed$/);
    return fired;
  };
  expect(firesOnExit((h) => h.on_pointerdown(ev()))).toBe(
    firesOnExit((h) => h.on_keydown(ev({ keyCode: 13 })))
  );
});

test("a drag whose modal fails to start is ended", () => {
  const { slider: ns } = mount<NumSlider>("numslider-x", makeModel());
  ns.pushModal = () => {
    throw new Error("no modal");
  };
  log = [];
  expect(() => ns.dragStart(ev({ x: 10 }) as PointerEvent)).toThrow("no modal");
  expect(log).toEqual(["begin x", "end 1 committed"]);
  expect(ns._pathInteractive).toBeUndefined();

  const { slider: simple } = mount<NumSliderSimpleBase>("numslider-simple-base-x", makeModel());
  simple.pushModal = () => {
    throw new Error("no modal");
  };
  log = [];
  expect(() => simple._startModal(undefined)).toThrow("no modal");
  expect(log).toEqual(["begin x", "end 1 committed"]);
});
