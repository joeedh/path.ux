import { test, expect, beforeAll, afterEach } from "vitest";
import { iconmanager } from "../scripts/core/ui_base";
import "../scripts/pathux";
import { NumSlider } from "../scripts/widgets/ui_numsliders";

/** The value the model holds at `x`. */
let value = 1;

function makeModel() {
  return {
    getValue: () => value,
    setValue: (_ctx: unknown, _path: string, v: number) => {
      value = v;
    },
    resolvePath: () => undefined,
    getMeta: () => undefined,
    getDescription: () => "",
  };
}

type Handlers = Record<string, (e: unknown) => void>;

/** Mounts a NumSlider on `datapath="x"` and captures the modal handlers its drag pushes. */
function mount() {
  const slider = document.createElement("numslider-x") as unknown as NumSlider & {
    ctx: unknown;
    useDataPathUndo: boolean;
    pushModal(h: Handlers): void;
    popModal(): void;
  };
  slider.setAttribute("datapath", "x");
  document.body.appendChild(slider);
  slider.ctx = { api: makeModel(), state: {}, toolstack: {}, screen: {} };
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
  value = 1;
});

const exits: [string, (h: Handlers) => void][] = [
  ["release", (h) => h.on_pointerup(ev())],
  ["Enter", (h) => h.on_keydown(ev({ keyCode: 13 }))],
  ["Escape", (h) => h.on_keydown(ev({ keyCode: 27 }))],
  ["a second press", (h) => h.on_pointerdown(ev())],
];

/**
 * Drags a NumSlider with two moves past the 35 ms throttle, then ends the drag with
 * `exit`. Returns how often on_change fired during the moves and during the exit.
 */
function drag(realtime: boolean, exit: (h: Handlers) => void) {
  const { slider, modal } = mount();
  slider.realtime = realtime;
  const start = slider.value as number;
  let fired = 0;
  slider.on_change = () => {
    fired++;
  };
  slider.dragStart(ev({ x: 10 }) as PointerEvent);
  for (const x of [40, 80]) {
    (slider as unknown as { last_time: number }).last_time = 0;
    modal.handlers!.on_pointermove(ev({ x }));
  }
  const duringMoves = fired;
  fired = 0;
  exit(modal.handlers!);
  expect(modal.handlers).toBeUndefined();
  return { slider, start, duringMoves, onExit: fired };
}

for (const realtime of [false, true]) {
  for (const [name, exit] of exits) {
    test(`${name} fires on_change once when realtime is ${realtime}`, () => {
      const { onExit } = drag(realtime, exit);
      expect(onExit).toBe(1);
    });
  }

  test(`moves fire on_change only when realtime (realtime ${realtime})`, () => {
    const { duringMoves } = drag(realtime, exits[0][1]);
    expect(duringMoves).toBe(realtime ? 2 : 0);
  });

  test(`a release leaves the dragged value in the model (realtime ${realtime})`, () => {
    const { slider, start } = drag(realtime, exits[0][1]);
    expect(slider.value).not.toBe(start);
    expect(value).toBe(slider.value);
  });

  test(`Escape restores the start value in the model (realtime ${realtime})`, () => {
    const { slider, start } = drag(realtime, exits[2][1]);
    expect(slider.value).toBe(start);
    expect(value).toBe(start);
  });
}
