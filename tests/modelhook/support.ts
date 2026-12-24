/** A fake model mounted at `doc`, and what the model hook's suites need to drive widgets on it. */
import { expect } from "vitest";
import { iconmanager, UIBase } from "../../scripts/core/ui_base";
import "../../scripts/pathux";
import { DataAPI, DataPathError } from "../../scripts/path-controller/controller/controller";
import { flushPathNotifications } from "../../scripts/path-controller/controller/pathwatch";
import type { NumberWidget } from "../../scripts/core/base/ui_base_numeric";
import type { ModelPathInfo, PathModel } from "../../scripts/path-controller/controller/path_model";
import * as toolprop from "../../scripts/path-controller/toolsys/toolprop";
import { ToolStack } from "../../scripts/path-controller/toolsys/toolstack";
import { buildToolSysAPI } from "../../scripts/path-controller/toolsys/toolsys";
import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { Vector3 } from "../../scripts/path-controller/util/vectormath";

/** The data-api root, since path resolution starts at the context. */
export class Root {
  x = 5;
  vec = new Vector3([1, 2, 3]);
  api!: DataAPI<never>;
  toolstack!: ToolStack<never>;
  state = {};
  // what a widget's flash asks of its screen
  screen = { _enterPopupSafe() {}, _exitPopupSafe() {} } as never;

  toLocked() {
    return this;
  }
}

type Value = number | string | number[];

const { PropFlags, PropSubTypes, PropTypes } = toolprop;

const makers: Record<string, () => toolprop.ToolProperty> = {
  x     : () => new toolprop.FloatProperty(0),
  count : () => new toolprop.IntProperty(0),
  loc   : () => new toolprop.Vec3Property(new Vector3()),
  color: () => {
    const prop = new toolprop.Vec3Property(new Vector3());
    prop.subtype = PropSubTypes.COLOR as never;
    return prop;
  },
  mode  : () => new toolprop.EnumProperty(0, { enum: { A: 0, B: 1, C: 2 } as never }),
  flags : () => new toolprop.FlagProperty(0, { enum: { P: 1, Q: 2 } as never }),
  title : () => new toolprop.StringProperty(""),
  locked: () => {
    const prop = new toolprop.FloatProperty(0);
    prop.flag |= PropFlags.READ_ONLY;
    return prop;
  },
};

function withFields(prop: toolprop.ToolProperty, fields: Record<string, unknown>) {
  const { numeric, integer } = prop as Partial<NumberWidget>;
  for (const set of [numeric, numeric?.ui, integer]) {
    set?.assign(fields);
  }
  return prop;
}

const copyOf = (v: unknown) =>
  (typeof v === "object" ? Array.from(v as ArrayLike<number>) : v) as Value;

/** Keeps its values in meters and shows centimeters. Logs what it hears, oldest first. */
export class FakeModel implements PathModel<never> {
  log: string[] = [];
  calls: Record<string, number> = {};
  values: Record<string, Value> = {
    x     : 0.0123456,
    count : 3,
    loc   : [1, 2, 3],
    color : [0.2, 0.4, 0.6],
    mode  : 1,
    flags : 1,
    title : "n",
    locked: 7,
  };
  /** Set to make every write throw it. */
  refuse: Error | undefined;
  /** The category fields that `describe` sets on a property it makes. */
  extra: Record<string, unknown> = { range: [-1e6, 1e6] };
  /** Whether a cancelled drag puts the old value back, as a real model does. */
  restores = true;
  private props: Record<string, toolprop.ToolProperty> = {};

  private count(name: string) {
    this.calls[name] = (this.calls[name] ?? 0) + 1;
  }

  private split(path: string) {
    const m = /^(\w+)(?:\[(\w+)\])?$/.exec(path);
    if (m === null || !(m[1] in makers)) {
      throw new DataPathError(`no "${path}" in the document`);
    }
    return { name: m[1], key: m[2] as string | undefined };
  }

  private enumValue(name: string, key: string): number {
    this.describe(undefined as never, name);
    const prop = this.props[name] as toolprop.ToolProperty;
    return prop.has(toolprop.Enum) ? (prop.enum.values[key] as number) : NaN;
  }

  describe(_ctx: never, path: string): ModelPathInfo | undefined {
    this.count("describe");
    if (path === "gone") {
      return undefined;
    }
    const { name, key } = this.split(path);
    const prop = (this.props[name] ??= withFields(makers[name](), this.extra));
    if (key === undefined) {
      return { prop };
    }
    return { prop, subkey: /^\d+$/.test(key) ? Number(key) : key };
  }

  getValue(_ctx: never, path: string): unknown {
    this.count("getValue");
    const { name, key } = this.split(path);
    const value = this.values[name];
    if (key === undefined) {
      return copyOf(value);
    }
    if (Array.isArray(value)) {
      return value[Number(key)];
    }
    const bit = this.enumValue(name, key);
    return name === "mode" ? value === bit : ((value as number) & bit) !== 0;
  }

  setValue(_ctx: never, path: string, value: unknown, run?: string) {
    this.log.push(`set ${path} ${JSON.stringify(copyOf(value))} ${run}`);
    if (this.refuse) {
      throw this.refuse;
    }
    const { name, key } = this.split(path);
    const old = this.values[name];
    if (key === undefined) {
      this.values[name] = copyOf(value);
    } else if (Array.isArray(old)) {
      old[Number(key)] = value as number;
    } else if (name === "mode") {
      this.values.mode = this.enumValue(name, key);
    } else {
      const bit = this.enumValue(name, key);
      this.values.flags = value ? (old as number) | bit : (old as number) & ~bit;
    }
  }

  beginInteractive(_ctx: never, path: string): unknown {
    this.log.push(`begin ${path}`);
    const { name } = this.split(path);
    return { name, old: copyOf(this.values[name]) };
  }

  endInteractive(_ctx: never, token: unknown, cancelled: boolean) {
    this.log.push(cancelled ? "end cancelled" : "end committed");
    const { name, old } = token as { name: string; old: Value };
    if (cancelled && this.restores) {
      this.values[name] = old;
    }
  }

  /** The text keeps fewer digits than the value, as a real model's does. */
  formatNumber(_ctx: never, path: string, value: number, opts?: { exact?: boolean }) {
    this.count("formatNumber");
    this.split(path);
    return opts?.exact ? `${value} m` : `${(value * 100).toFixed(3)} cm`;
  }

  parseNumber(_ctx: never, _path: string, text: string) {
    const m = /^\s*(-?[\d.]+)\s*(cm|m)?\s*$/.exec(text);
    return m === null ? NaN : Number(m[1]) * (m[2] === "m" ? 1 : 0.01);
  }

  /** The writes logged since the last `clear`, without their run. */
  get writes(): string[] {
    return this.log.filter((l) => l.startsWith("set ")).map((l) => l.slice(4, l.lastIndexOf(" ")));
  }

  /** The distinct runs of the writes logged since the last `clear`. */
  get runs(): string[] {
    const sets = this.log.filter((l) => l.startsWith("set "));
    return [...new Set(sets.map((l) => l.slice(l.lastIndexOf(" ") + 1)))];
  }

  clear() {
    this.log = [];
    this.calls = {};
  }
}

/** A context with a real DataAPI and ToolStack, and `model` mounted at `doc`. */
export function open(model: PathModel<never> = new FakeModel()) {
  const root = new Root();
  const api = new DataAPI<never>();
  const def = api.mapStruct(Root);
  def.float("x", "x").range(-1000, 1000);
  def.vec3("vec", "vec").range(-1000, 1000);
  api.rootContextStruct = def;
  buildToolSysAPI(api as unknown as DataAPI, false);
  const unmount = api.mountModel("doc", model);
  root.api = api;
  root.toolstack = new ToolStack(root as never);
  root.toolstack.ctx = root as never;
  return { ctx: root, api, unmount };
}

/** Stands in for what happy-dom has no version of: canvases, icons and the modal area lock. */
export function stubDom() {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
  _setModalAreaClass({ lock() {}, unlock() {} });

  const image = (w = 1, h = 1) => ({
    data  : new Uint8ClampedArray(w * h * 4),
    width : w,
    height: h,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => {
          if (key === "measureText") return () => ({ width: 10 });
          if (key === "createImageData" || key === "getImageData") return image;
          return () => undefined;
        },
        set: () => true,
      }
    );
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
}

/** Lets toolstack runs and path notifications finish. */
export async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise<void>((accept) => setTimeout(accept, 0));
  }
  flushPathNotifications();
}

/** Puts a widget in the page and lets its paths deliver. */
export async function mount<T extends UIBase<never>>(
  ctx: Root,
  tag: string,
  path?: string,
  attrs: Record<string, string> = {}
): Promise<T> {
  const widget = UIBase.createElement(tag) as unknown as T;
  if (path !== undefined) {
    widget.setAttribute("datapath", path);
  }
  for (const name in attrs) {
    widget.setAttribute(name, attrs[name]);
  }
  document.body.appendChild(widget);
  widget.ctx = ctx as never;
  widget.checkInit();
  await refresh(widget);
  return widget;
}

/** Updates a widget and its children as the screen does, until its paths have delivered. */
export async function refresh(widget: UIBase<never>) {
  for (let i = 0; i < 3; i++) {
    widget.flushUpdate();
    await settle();
  }
}

/** A pointer or key event the modal handlers can read. */
export function ev(fields: Record<string, unknown> = {}) {
  return { x: 0, y: 0, shiftKey: false, preventDefault() {}, stopPropagation() {}, ...fields };
}

/** happy-dom lays nothing out, so a test gives a widget its size. */
export function giveRect(widget: Element, width = 200, height = 20) {
  const r = { x: 0, y: 0, width, height, left: 0, top: 0, right: width, bottom: height };
  widget.getBoundingClientRect = (() => r) as never;
  widget.getClientRects = (() => [r]) as never;
}

export function key(target: EventTarget, keyCode: number) {
  const e = new KeyboardEvent("keydown", { bubbles: true });
  Object.defineProperty(e, "keyCode", { value: keyCode });
  target.dispatchEvent(e);
}

/** A pointer event with the `x` and `y` happy-dom leaves out. */
export function pointer(target: EventTarget, type: string, x: number) {
  const e = new PointerEvent(type, { clientX: x, clientY: 10, bubbles: true });
  Object.defineProperties(e, { x: { value: x }, y: { value: 10 } });
  target.dispatchEvent(e);
}

export type Handlers = Record<string, (e: unknown) => void>;

/** Captures a widget's modal handlers rather than pushing them onto the window. */
export function captureModal(widget: UIBase<never>): { handlers?: Handlers } {
  const modal: { handlers?: Handlers } = {};
  widget.pushModal = ((h: Handlers) => {
    modal.handlers = h;
  }) as never;
  widget.popModal = (() => {
    modal.handlers = undefined;
  }) as never;
  return modal;
}

/** Moves a NumSlider's drag through `xs`, past its 35 ms throttle. */
export async function moveTo(slider: object, modal: { handlers?: Handlers }, xs: number[]) {
  for (const x of xs) {
    (slider as { last_time: number }).last_time = 0;
    expect(modal.handlers).toBeDefined();
    modal.handlers!.on_pointermove(ev({ x }));
    await settle();
  }
}

/** Types `texts` one after another into a field, as whole values. */
export async function type(dom: HTMLInputElement, ...texts: string[]) {
  for (const text of texts) {
    dom.value = text;
    dom.dispatchEvent(new Event("input"));
    await settle();
  }
}

export { PropTypes };
