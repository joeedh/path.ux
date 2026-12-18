import { afterEach, beforeAll, beforeEach } from "vitest";
import { iconmanager, UIBase } from "../../scripts/core/ui_base";
import "../../scripts/pathux";
import { DataAPI } from "../../scripts/path-controller/controller/controller";
import { ToolStack } from "../../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../../scripts/path-controller/toolsys/toolsys";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
} from "../../scripts/path-controller/util/simple_events";
import { Vector3 } from "../../scripts/path-controller/util/vectormath";
import type { Container } from "../../scripts/core/ui";
import cconst from "../../scripts/config/const";

// Shared set-up for the slider-popup tests: a real DataAPI and ToolStack over a small model

/** Doubles as the data-api root, since path resolution starts at the context. */
export class Model {
  x = 5;
  y = 0.5;
  n = 3;
  v = new Vector3([1, 2, 3]);
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

export const env: { model: Model } = { model: undefined as unknown as Model };

function buildAPI() {
  const api = new DataAPI<never>();
  const def = api.mapStruct(Model);
  def.float("x", "x", "Radius").range(0, 100).step(1);
  def.float("y", "y", "Strength").range(0, 1).step(0.1);
  def.int("n", "n", "Count").range(-10, 10);
  def.vec3("v", "v", "Offset").range(-1000, 1000);
  api.rootContextStruct = def;
  buildToolSysAPI(api as unknown as DataAPI, false);
  return api;
}

/** Lets the toolstack runs that writes started finish. */
export async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise<void>((accept) => setTimeout(accept, 0));
  }
}

/** A container bound to the model, in the document. */
export function container(): Container<never> {
  const con = UIBase.createElement("container-x") as unknown as Container<never>;
  con.ctx = env.model as never;
  document.body.appendChild(con);
  con.checkInit();
  return con;
}

/** A pointer event with the `x` and `y` happy-dom leaves out. */
export function pointer(type: string, x = 0, y = 0, pointerId = 1, extra: PointerEventInit = {}) {
  const e = new PointerEvent(type, {
    clientX: x,
    clientY: y,
    pointerId,
    bubbles   : true,
    composed  : true,
    cancelable: true,
    ...extra,
  });
  Object.defineProperties(e, { x: { value: x }, y: { value: y } });
  return e;
}

/** Gives `elem` a fixed layout box, which happy-dom does not compute. */
export function rect(elem: Element, left: number, top: number, width: number, height: number) {
  const r = {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right : left + width,
    bottom: top + height,
  };
  elem.getBoundingClientRect = (() => r) as never;
  elem.getClientRects = (() => [r]) as never;
}

export function setupSliderTests() {
  beforeAll(() => {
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
    const model = new Model();
    model.api = buildAPI();
    model.toolstack = new ToolStack(model as never);
    model.toolstack.ctx = model as never;
    env.model = model;
    cconst.sliderPopups = false;
  });

  afterEach(() => {
    while (modalstack.length > 0) {
      popModalLight(modalstack[modalstack.length - 1]);
    }
    document.body.innerHTML = "";
    UIBase.mergeConsecutiveEdits = false;
  });
}
