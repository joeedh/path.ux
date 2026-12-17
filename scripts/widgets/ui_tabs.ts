"use strict";

import { isMobileUI } from "../config/const";
import { JSONAny } from "../path-controller/util/jsonUtils";
import * as util from "../path-controller/util/util";
import * as events from "../path-controller/util/events";
import { ColumnFrame } from "../core/ui_containers";
import { keymap } from "../path-controller/util/events";
import { IContextBase } from "../core/context_base";
import { UIBase, iconmanager, loadUIData, saveUIData } from "../core/ui_base";
import { TOUCH_KEYS, closeHitAt, themeFlag } from "./tab_theme";
import { TouchTabGesture, touchTabDown } from "./tab_touch";
import { Icons } from "../icon_enum";
import { CSSFont } from "../core/cssfont";
import { Number2, Vector2 } from "../util/vectormath";

interface CloseRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export let tab_idgen = 1;
const debug = false;

function getpx(css: string): number {
  return parseFloat(css.trim().replace("px", ""));
}

const isForwardAttr = (n: string) => n.startsWith("data-");

/** Input to {@link layoutTabRows}. Every extent is along the bar, in device pixels. */
export interface TabRowInput {
  /** Extent of each tab, in tab order. */
  sizes: number[];
  /** Extent the rows have to fit into. */
  available: number;
  /** Space kept before the first tab of a row and after the last one. */
  pad: number;
}

/** Result of {@link layoutTabRows}. `rows` and `offsets` are parallel to the input sizes. */
export interface TabRowLayout {
  /** Row index of each tab, counting from zero. */
  rows: number[];
  /** Offset of each tab along the bar, measured from the start of the bar. */
  offsets: number[];
  /** Rows used; at least one, even for no tabs at all. */
  rowCount: number;
  /** Extent actually used by the widest row, leading and trailing pad included. */
  extent: number;
}

/**
 * Break a run of tabs into rows that each fit `available`.
 *
 * Greedy first-fit in tab order: a tab that would push its row past `available` starts the
 * next row instead. A row that is still empty always takes the tab it is offered, so a
 * single tab wider than the whole bar overflows its own row rather than looping forever.
 */
/**
 * How far a bar that cannot wrap may be scrolled along its own axis, in device pixels.
 *
 * Clamped rather than merely bounded, because `content - visible` goes negative the moment
 * everything fits: a bar with nothing hidden is a bar with nowhere to go, and it reads zero
 * from either end.
 */
export function clampTabScroll(scroll: number, content: number, visible: number): number {
  return Math.min(Math.max(scroll, 0), Math.max(0, content - visible));
}

/** How far a right-drag or a swipe must travel, in CSS pixels, before it is a pan. */
const PAN_SLOP = 4;

export function layoutTabRows({ sizes, available, pad }: TabRowInput): TabRowLayout {
  const rows: number[] = [];
  const offsets: number[] = [];

  let row = 0;
  let x = pad;
  let rowEmpty = true;
  let extent = pad * 2;

  for (const size of sizes) {
    if (!rowEmpty && x + size + pad > available) {
      row++;
      x = pad;
    }

    rows.push(row);
    offsets.push(x);

    x += size;
    rowEmpty = false;

    extent = Math.max(extent, x + pad);
  }

  return { rows, offsets, rowCount: row + 1, extent };
}

// TODO: integrate this more widely
class TabClickEvent<CTX extends IContextBase = IContextBase> extends PointerEvent {
  tab: TabItem<CTX>;
  _preventTabDragging = false;

  constructor(name: string, tab: TabItem<CTX>, e: PointerEvent) {
    super(name, e);
    if (e instanceof TabClickEvent) {
      this._preventTabDragging = e._preventTabDragging;
    }
    this.tab = tab;
  }

  preventTabDragging() {
    this._preventTabDragging = true;
    return this;
  }

  clone() {
    return new TabClickEvent(this.type, this.tab, this);
  }
}

export class TabItemContainer<CTX extends IContextBase = IContextBase> extends ColumnFrame<
  CTX,
  "TabItemContainer"
> {
  declare name: string;

  static define() {
    return {
      ...ColumnFrame.define(),
      tagname: "tab-item-container-x",
    };
  }

  declare parentTabs: TabContainer<CTX>;
  declare _tab: TabItem<CTX>;

  // forward data- custom attributes
  getAttribute(name: string): string | null {
    return isForwardAttr(name) ? this._tab.getAttribute(name) : super.getAttribute(name);
  }
  setAttribute(name: string, value: string): void {
    if (isForwardAttr(name)) {
      this._tab.setAttribute(name, value);
    } else {
      super.setAttribute(name, value);
    }
  }

  noSwitch(): this {
    this._tab.noSwitch = true as unknown as boolean; // Depending on UIBase types, noSwitch might not be officially exposed, but we carry behavior.
    return this;
  }

  get ontabclick(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabclick;
  }
  set ontabclick(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabclick = v;
  }

  get ontabdragmove(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabdragmove;
  }
  set ontabdragmove(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabdragmove = v;
  }

  get ontabdragstart(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabdragstart;
  }
  set ontabdragstart(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabdragstart = v;
  }

  get ontabdragend(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabdragend;
  }
  set ontabdragend(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabdragend = v;
  }

  get ontabclose(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabclose;
  }
  set ontabclose(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabclose = v;
  }

  get ontabcontextmenu(): ((e: PointerEvent) => void) | null {
    return this._tab.ontabcontextmenu;
  }
  set ontabcontextmenu(v: ((e: PointerEvent) => void) | null) {
    this._tab.ontabcontextmenu = v;
  }
}
UIBase.internalRegister(TabItemContainer);

class TabDragEvent extends PointerEvent {}

type TabDragEvents = {
  tabclick: TabClickEvent;
  tabdragstart: PointerEvent;
  tabdragmove: PointerEvent;
  tabdragend: PointerEvent;
  tabclose: PointerEvent;
  tabcontextmenu: PointerEvent;
};
/**
 * This is a kind of phantom buttom DOM element (elements are 100% drawn with canvas).
 **/
export class TabItem<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "TabItem"
> {
  name: string;
  icon: number | undefined;
  tooltip: string;
  movable: boolean;
  tbar!: TabBar<CTX>;
  noSwitch?: boolean;

  /** Whether the tab shows an inline close-X and accepts a `tabclose` event. */
  closable = false;
  /** Hit-test rect for the close-X, in TabBar canvas coords. Filled by `TabBar._layout`. */
  closeRect: CloseRect | undefined;
  /** Row this tab was placed on by `TabBar._layout`; always 0 unless the bar wraps. */
  row = 0;

  ontabclick: ((e: PointerEvent) => void) | null;
  ontabdragstart: ((e: PointerEvent) => void) | null;
  ontabdragmove: ((e: PointerEvent) => void) | null;
  ontabdragend: ((e: PointerEvent) => void) | null;
  ontabclose: ((e: PointerEvent) => void) | null = null;
  ontabcontextmenu: ((e: PointerEvent) => void) | null = null;

  dom: HTMLDivElement | undefined;
  extra: HTMLElement | undefined;
  extraSize: number | undefined;
  /** The label's width in device pixels, as the last layout measured it for drawing too. */
  textWidth = 0;

  size: Vector2;
  pos: Vector2;

  abssize: Vector2;
  abspos: Vector2;

  watcher?: { timer?: number };

  get parentTabBar(): TabBar<CTX> {
    return this.parentWidget as unknown as TabBar<CTX>;
  }

  constructor() {
    super();

    this.name = "";
    this.icon = undefined;
    this.tooltip = "";
    this.movable = true;
    this.closable = false;
    this.closeRect = undefined;

    this.ontabclick = null;
    this.ontabdragstart = null;
    this.ontabdragmove = null;
    this.ontabdragend = null;
    this.ontabclose = null;
    this.ontabcontextmenu = null;

    this.addEventListener("tabclick", (e: Event) => {
      if (this.ontabclick) return this.ontabclick(e as PointerEvent);
    });
    this.addEventListener("tabdragstart", (e: Event) => {
      if (this.ontabdragstart) return this.ontabdragstart(e as PointerEvent);
    });
    this.addEventListener("tabdragmove", (e: Event) => {
      if (this.ontabdragmove) return this.ontabdragmove(e as PointerEvent);
    });
    this.addEventListener("tabdragend", (e: Event) => {
      if (this.ontabdragend) return this.ontabdragend(e as PointerEvent);
    });
    this.addEventListener("tabclose", (e: Event) => {
      if (this.ontabclose) return this.ontabclose(e as PointerEvent);
    });
    this.addEventListener("tabcontextmenu", (e: Event) => {
      if (this.ontabcontextmenu) return this.ontabcontextmenu(e as PointerEvent);
    });

    this.dom = undefined;
    this.extra = undefined;
    this.extraSize = undefined;

    this.size = new Vector2();
    this.pos = new Vector2();

    this.abssize = new Vector2();
    this.abspos = new Vector2();

    this.addEventListener("pointerdown", (e) => {
      this.parentTabBar.on_pointerdown(e);
    });

    // forward click event too
    this.addEventListener("click", (e) => {
      // prevent tab bar from starting a drag move of tab button itself
      e.preventDefault();
      this.parentTabBar._doclick(e);
    });

    this.addEventListener("pointermove", (e) => {
      this.parentTabBar.on_pointermove(e);
    });

    this.addEventListener("pointerup", (e) => {
      this.parentTabBar.on_pointerup(e);
    });

    this.addEventListener("keydown", (e) => {
      const ke = e as KeyboardEvent;
      switch (ke.keyCode) {
        case keymap.Enter:
        case keymap.Space:
          this.parentTabBar.setActive(this, ke);
          break;
      }
    });
  }

  addEventListener<K extends keyof (TabDragEvents & HTMLElementEventMap)>(
    type: K,
    listener: (this: HTMLElement, ev: (TabDragEvents & HTMLElementEventMap)[K]) => any,
    options?: boolean | AddEventListenerOptions
  ): void;
  addEventListener(
    type: string,
    cb: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean
  ): void {
    super.addEventListener(type, cb, options);
  }

  init() {
    this.tabIndex = 1;
  }

  static define() {
    return {
      tagname: "tab-item-x",
    };
  }

  sendEvent(type: string, forwardEvent?: Event): Event {
    type EventConstructor = new (type: string, eventInitDict?: object) => Event;
    let cls: EventConstructor | typeof TabClickEvent | typeof TabDragEvent | typeof PointerEvent;

    if (type === "tabclick") {
      cls = TabClickEvent;
    } else if (type === "tabdragstart" || type === "tabdragend") {
      cls = TabDragEvent;
    } else if (forwardEvent && forwardEvent instanceof Event) {
      cls = forwardEvent.constructor as EventConstructor;
    } else {
      cls = PointerEvent;
    }

    const e2: { [key: string]: unknown } = {};

    if (forwardEvent) {
      for (const k in forwardEvent) {
        if (k === "defaultPrevented" || k === "cancelBubble") {
          continue;
        }

        e2[k] = forwardEvent[k as keyof typeof forwardEvent];
      }
    }

    e2.target = this;

    let eventObj: InstanceType<typeof cls> | undefined;

    if (cls === TabClickEvent) {
      eventObj = new cls(type, this, e2 as unknown as PointerEvent);
    } else {
      eventObj = new (cls as typeof PointerEvent)(type, e2);
    }

    this.dispatchEvent(eventObj);
    return eventObj;
  }

  getClientRects() {
    const r = this.tbar.getClientRects()[0];

    const s = this.abssize;
    const p = this.abspos;

    s.load(this.size);
    p.load(this.pos);

    if (r) {
      p[0] += r.x;
      p[1] += r.y;
    }

    return [
      {
        x     : p[0],
        y     : p[1],
        width : s[0],
        height: s[1],
        left  : p[0],
        top   : p[1],
        right : p[0] + s[0],
        bottom: p[1] + s[1],
      },
    ] as unknown as DOMRectList;
  }

  setCSS() {
    const dpi = UIBase.getDPI();
    const x = this.pos[0] / dpi;
    const y = this.pos[1] / dpi;
    const w = this.size[0] / dpi;
    const h = this.size[1] / dpi;

    if (this == this.parentTabBar.tabs.active) {
      this.saneStyle["focus-border-width"] = "0px";
    } else {
      this.saneStyle["focus-border-width"] = "2px";
    }

    this.saneStyle["background-color"] = "transparent";

    this.saneStyle["margin"] = this.style["padding"] = "0px";
    this.saneStyle["position"] = "absolute";
    this.saneStyle["pointer-events"] = "auto";

    this.saneStyle["left"] = x + "px";
    this.saneStyle["top"] = y + "px";
    this.saneStyle["width"] = w + "px";
    this.saneStyle["height"] = h + "px";
  }
}

UIBase.internalRegister(TabItem);

export class ModalTabMove<CTX extends IContextBase = IContextBase> extends events.EventHandler {
  dom: HTMLElement | UIBase<CTX>;
  tab: TabItem<CTX>;
  tbar: TabBar<CTX>;
  first: boolean;

  droptarget: Element | undefined | null;
  start_mpos: Vector2;
  mpos: [number, number] | undefined;

  dragtab: TabItem<CTX> | undefined;
  dragstate: boolean;
  finished: boolean;
  /** The tab order the drag found, which Escape and a cancelled pointer put back. */
  startOrder: TabItem<CTX>[];
  dragevent?: DragEvent;
  dragimg?: ImageData;
  dragcanvas?: HTMLCanvasElement & { visibleToPick?: boolean };
  drag_g?: CanvasRenderingContext2D | null;

  constructor(tab: TabItem<CTX>, tbar: TabBar<CTX>, dom: HTMLElement | UIBase<CTX>) {
    super();

    this.dom = dom;
    this.tab = tab;
    this.tbar = tbar;
    this.first = true;

    this.droptarget = undefined;
    this.start_mpos = new Vector2();
    this.mpos = undefined;

    this.dragtab = undefined;
    this.dragstate = false;
    this.finished = false;
    this.startOrder = tbar.tabs.slice();
  }

  /** Puts the tabs back in the order the drag found them, then ends the drag. */
  cancel() {
    const tabs = this.tbar.tabs;
    const order = this.startOrder;

    if (tabs.length === order.length && order.every((tab) => tabs.includes(tab))) {
      for (let i = 0; i < order.length; i++) {
        tabs[i] = order[i];
      }
    }

    this.finish();
  }

  finish() {
    if (debug) if (debug) console.log("finish");

    if (this.finished) {
      return;
    }

    this.finished = true;

    if (this.tbar.tool === this) {
      this.tbar.tool = undefined;
    }

    this.popModal();
    this.tbar.update(true);
  }

  popModal() {
    if (this.dragcanvas !== undefined) {
      this.dragcanvas.remove();
    }
    const ret = super.popModal();

    this.tab.sendEvent("tabdragend");

    return ret;
  }

  on_pointerenter(e: PointerEvent) {}

  on_pointerleave(e: PointerEvent) {}

  on_pointerstart(e: PointerEvent) {}

  on_pointerend(e: PointerEvent) {}

  on_pointerdown(e: PointerEvent) {
    this.finish();
  }

  on_pointercancel(e: PointerEvent) {
    this.cancel();
  }

  on_pointerup(e: PointerEvent) {
    this.finish();
  }

  on_pointermove(e: PointerEvent) {
    return this._on_move(e, e.x, e.y);
  }

  _dragstate(e: PointerEvent, x: number, y: number) {
    this.dragcanvas!.style["left"] = x + "px";
    this.dragcanvas!.style["top"] = y + "px";

    const ctx = this.tbar.ctx;
    const screen = ctx.screen;
    const elem = screen.pickElement(x, y);

    if (elem !== this.droptarget) {
      let e2 = new DragEvent("dragexit", this.dragevent);
      if (this.droptarget) {
        this.droptarget.dispatchEvent(e2);
      }

      e2 = new DragEvent("dragover", this.dragevent);
      this.droptarget = elem as unknown as Element;
      if (elem) {
        elem.dispatchEvent(e2);
      }
    }
  }

  _on_move(e: PointerEvent, x: number, y: number) {
    const r = this.tbar.getClientRects()[0];
    const dpi = UIBase.getDPI();

    if (r === undefined) {
      //element was removed during/before move
      this.finish();
      return;
    }

    if (this.dragstate) {
      this._dragstate(e, x, y);
      return;
    }

    x -= r.x;
    y -= r.y;

    let dx;
    let dy;

    x *= dpi;
    y *= dpi;

    if (this.first) {
      this.first = false;
      this.start_mpos[0] = x;
      this.start_mpos[1] = y;
    }
    if (this.mpos === undefined) {
      this.mpos = [0, 0];
      dx = dy = 0;
    } else {
      dx = x - this.mpos[0];
      dy = y - this.mpos[1];
    }

    if (debug) console.log(x, y, dx, dy);

    const tab = this.tab;
    const tbar = this.tbar;
    const axis = tbar.horiz ? 0 : 1;
    const wrapped = tbar.rowCount > 1;
    let disty;

    if (tbar.horiz) {
      tab.pos[0] += dx;
      if (wrapped) tab.pos[1] += dy; //the tab has to be able to reach the other rows
      disty = Math.abs(y - this.start_mpos[1]);
    } else {
      tab.pos[1] += dy;
      if (wrapped) tab.pos[0] += dx;
      disty = Math.abs(x - this.start_mpos[0]);
    }

    const limit = 50;
    const csize = tbar.horiz ? this.tbar.canvas.width : this.tbar.canvas.height;
    const cross = tbar.horiz ? this.tbar.canvas.height : this.tbar.canvas.width;

    //a wrapped bar is as deep as its rows are tall, so crossing to the bottom row must not
    //read as dragging the tab out of the bar
    const crossLimit = limit * 1.5 + (wrapped ? cross : 0);

    let dragok = tab.pos[axis] + tab.size[axis] < -limit || tab.pos[axis] >= csize + limit;
    dragok = dragok || disty > crossLimit;
    dragok = dragok && (this.tbar.draggable || Boolean(this.tbar.getAttribute("draggable")));

    //console.log(dragok, disty, this.tbar.draggable);

    if (dragok) {
      this.dragstate = true;
      this.dragevent = new DragEvent("dragstart", {
        dataTransfer: new DataTransfer(),
      });

      this.dragtab = tab;
      const g = this.tbar.g;
      this.dragimg = g.getImageData(~~tab.pos[0], ~~tab.pos[1], ~~tab.size[0], ~~tab.size[1]);
      this.dragcanvas = document.createElement("canvas");
      const g2 = (this.drag_g = this.dragcanvas.getContext("2d"))!;

      this.dragcanvas.visibleToPick = false;
      this.dragcanvas.width = ~~tab.size[0];
      this.dragcanvas.height = ~~tab.size[1];
      this.dragcanvas.style["width"] = tab.size[0] / dpi + "px";
      this.dragcanvas.style["height"] = tab.size[1] / dpi + "px";
      this.dragcanvas.style["position"] = UIBase.PositionKey;
      this.dragcanvas.style["left"] = e.x + "px";
      this.dragcanvas.style["top"] = e.y + "px";
      this.dragcanvas.style["zIndex"] = "500";
      document.body.appendChild(this.dragcanvas);
      g2.putImageData(this.dragimg, 0, 0);

      this.tbar.dispatchEvent(this.dragevent);

      return;
    }

    if (wrapped) {
      //Across rows the along-bar positions restart at the left of every row, so comparing
      //the dragged tab against its array neighbours says nothing. Swap with whatever tab
      //the pointer is over instead: after the swap that tab has taken the dragged tab's
      //slot, which is not where the pointer is, so nothing swaps again until the pointer
      //crosses another tab.
      const under = tbar.tabAt(x, y, tab);

      if (under?.movable) {
        tbar.swapTabs(tab, under);
      }
    } else {
      const ti = tbar.tabs.indexOf(tab);
      const next = ti < tbar.tabs.length - 1 ? tbar.tabs[ti + 1] : undefined;
      const prev = ti > 0 ? tbar.tabs[ti - 1] : undefined;

      if (next !== undefined && next.movable && tab.pos[axis] > next.pos[axis]) {
        tbar.swapTabs(tab, next);
      } else if (
        prev !== undefined &&
        prev.movable &&
        tab.pos[axis] < prev.pos[axis] + prev.size[axis] * 0.5
      ) {
        tbar.swapTabs(tab, prev);
      }
    }

    tbar.update(true);

    this.mpos[0] = x;
    this.mpos[1] = y;

    const e2 = tab.sendEvent("tabdragmove", e);

    if (e2.defaultPrevented) {
      this.finish();
    }
  }

  on_keydown(e: KeyboardEvent) {
    if (debug) console.log(e.keyCode);

    switch (e.keyCode) {
      case keymap.Escape:
        this.cancel();
        break;
      case keymap.Space: //space
      case keymap.Enter: //enter
      case keymap.Tab: //tab
        this.finish();
        break;
    }
  }
}

export class TabBar<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "TabBar"
> {
  _wrapperDiv?: HTMLDivElement;
  _contentsWrapper?: HTMLDivElement;
  iconsheet: number;
  movableTabs: boolean;
  tabFontScale: number;

  /** Wrap tabs that do not fit onto extra rows instead of running off the end. */
  multiRow = false;
  /**
   * Extent, in CSS pixels, the tabs have to fit into while `multiRow` is on: the bar's
   * width when it is horizontal, its height when it is vertical.
   *
   * It has to be supplied from outside. Every ancestor of the bar's canvas shrink-wraps to
   * that canvas (`TabContainer._remakeStyle` emits `align-self: flex-start`), so a bar that
   * measured its own parent would read back the width it just chose and oscillate. Feed it
   * something the bar's own size cannot move — the owning pane, say.
   */
  maxExtent: number | undefined = undefined;
  /** Rows the last layout used. 1 unless `multiRow` is on and the tabs overflowed. */
  rowCount = 1;

  /**
   * Scrolls a non-wrapping bar along its own axis, instead of running its last tabs off the
   * end where nothing can reach them.
   *
   * Needs {@link maxExtent} as well, and for the same reason wrapping does: a bar with no
   * idea how much room it has sizes itself to its tabs, and there is then nothing to scroll
   * within. Deliberately not a third thing to remember to switch on — a bar that has been
   * told its room and cannot wrap into more rows is exactly the bar with tabs out of reach.
   */
  scrollTabs = true;
  /** How far the tabs are scrolled along the bar's axis, in device pixels. Never negative. */
  scrollPos = 0;
  /** What the last layout measured: the tabs' whole extent, and how much of it is on screen. */
  scrollContent = 0;
  scrollVisible = 0;

  /** The right-drag in progress, if one is: where it began, and whether it has panned yet. */
  _pan?: { pointerId: number; last: number; start: number; moved: boolean };
  /** Where the midpoint of a two-finger swipe was last seen, in CSS pixels along the axis. */
  _swipe?: number;

  tabs: TabItem<CTX>[] & { active?: TabItem<CTX>; highlight?: TabItem<CTX> };

  _last_style_key?: string;
  r: number;

  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;

  _last_dpi?: number;
  _last_pos?: string;

  horiz: boolean;
  // @ts-ignore fix later
  on_change: ((tab: TabItem<CTX>, e?: Event) => void) | null;
  // @ts-ignore fix later
  onselect:
    | ((e: { tab?: TabItem<CTX>; defaultPrevented: boolean; preventDefault: () => void }) => void)
    | null;

  _tool?: ModalTabMove<CTX>;
  _last_p_key?: string;
  _size_cb?: () => void;
  /** The tooltip currently on the bar, so a pointer moving inside one tab is not re-setting it. */
  _tabToolTip?: string;
  /** Whether the last layout raised the tabs to `TabMinHeight`, so labels and icons centre. */
  _centred = false;
  /** The finger on the bar, until it scrolls, taps or long-presses. */
  _touchGesture?: TouchTabGesture;

  constructor() {
    super();

    const style = document.createElement("style");
    const canvas = document.createElement("canvas");

    this.iconsheet = 0;
    this.movableTabs = true;

    this.tabFontScale = 1.0;

    const tabsArr: any = [];
    tabsArr.active = undefined;
    tabsArr.highlight = undefined;
    this.tabs = tabsArr;

    this._last_style_key = undefined;

    canvas.style.width = "145px";
    canvas.style.height = "45px";

    this.r = this.getDefault("TabBarRadius", undefined, 8) as number;

    this.canvas = canvas;
    this.g = canvas.getContext("2d") as CanvasRenderingContext2D;

    this.canvas.style.touchAction = "none";

    style.textContent = `
    `;

    this.shadow.appendChild(style);
    this.shadow.appendChild(canvas);

    this._last_dpi = undefined;
    this._last_pos = undefined;

    this.horiz = true;
    this.on_change = null;
    this.onselect = null; //onselect is like onchange, but fires even if tab hasn't changed

    this.canvas.addEventListener(
      "pointermove",
      (e: Event) => {
        this.on_pointermove(e as PointerEvent);
      },
      false
    );

    this.canvas.addEventListener("pointerdown", (e: Event) => {
      this.on_pointerdown(e as PointerEvent);
    });

    this.canvas.addEventListener("pointerleave", () => {
      this._setHighlight(undefined);
      this._updateTabToolTip(undefined);
    });

    this.canvas.addEventListener("pointerup", (e: Event) => {
      this.on_pointerup(e as PointerEvent);
    });

    this.canvas.addEventListener("pointercancel", () => {
      this._cancelTouch();
    });

    // Suppress browser's native context menu — we route right-click into a
    // `tabcontextmenu` event on the targeted tab via on_pointerdown.
    this.canvas.addEventListener("contextmenu", (e: Event) => {
      e.preventDefault();
    });

    // Both non-passive: a bar with somewhere to scroll swallows the gesture, and a listener
    // that has already been declared passive cannot change its mind about that.
    this.canvas.addEventListener(
      "wheel",
      (e: Event) => {
        this.on_wheel(e as WheelEvent);
      },
      { passive: false }
    );

    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
      this.canvas.addEventListener(
        type,
        (e: Event) => {
          this.on_touch(e as TouchEvent);
        },
        { passive: false }
      );
    }
  }

  /**
   * The tab whose rectangle contains a canvas-space point, if any.
   *
   * Only worth asking once the bar has wrapped — on a single row a tab spans the canvas
   * across the bar, so the one-dimensional test in `_doelement` says the same thing.
   */
  tabAt(x: number, y: number, exclude?: TabItem<CTX>): TabItem<CTX> | undefined {
    for (const tab of this.tabs) {
      if (tab === exclude) {
        continue;
      }

      const inside =
        x >= tab.pos[0] &&
        x <= tab.pos[0] + tab.size[0] &&
        y >= tab.pos[1] &&
        y <= tab.pos[1] + tab.size[1];

      if (inside) {
        return tab;
      }
    }

    return undefined;
  }

  _doelement(e: PointerEvent, mx: number, my: number) {
    let hit: TabItem<CTX> | undefined;

    if (this.rowCount > 1) {
      //rows overlap along the bar, so only a rectangle test can tell them apart
      hit = this.tabAt(mx, my);
    } else {
      for (const tab of this.tabs) {
        let ok: boolean;

        if (this.horiz) {
          ok = mx >= tab.pos[0] && mx <= tab.pos[0] + tab.size[0];
        } else {
          ok = my >= tab.pos[1] && my <= tab.pos[1] + tab.size[1];
        }

        if (ok) {
          hit = tab;
        }
      }
    }

    //over no tab clears the highlight, or the last tab hovered stays lit
    this._setHighlight(hit);

    this._updateTabToolTip(hit);
  }

  /**
   * Put the pointed-at tab's tooltip on the bar. A tab is painted on the bar's canvas rather than
   * being a DOM node of its own, so there is nothing per-tab to hover: the bar carries one tooltip
   * and swaps it as the pointer crosses tabs. Without this `TabItem.tooltip` is only ever written.
   */
  _updateTabToolTip(tab: TabItem<CTX> | undefined) {
    const tooltip = tab ? tab.tooltip : "";

    if (tooltip === this._tabToolTip) {
      return;
    }

    this._tabToolTip = tooltip;
    this.description = tooltip;

    // The canvas fills the bar, so it — not the host — is what the pointer is over, and a native
    // tooltip is looked up from there.
    this.canvas.title = tooltip;
  }

  /** Sets the tab drawn as hovered, and redraws when it changes. */
  _setHighlight(tab: TabItem<CTX> | undefined) {
    if (this.tabs.highlight !== tab) {
      this.tabs.highlight = tab;
      this.update(true);
    }
  }

  _domouse(e: PointerEvent) {
    const r = this.canvas.getClientRects()[0];

    const ex = e.clientX || e.x;
    const ey = e.clientY || e.y;
    const rx = r.x;
    const ry = r.y;

    let mx = ex - rx;
    let my = ey - ry;

    const dpi = this.getDPI();

    mx *= dpi;
    my *= dpi;

    this._doelement(e, mx, my);

    const is_mdown = e.type === "mousedown" || e.type == "pointerdown";
    if (is_mdown && this.onselect && this._fireOnSelect().defaultPrevented) {
      e.preventDefault();
    }
  }

  /** Returns the canvas-space mouse coords for a pointer event. */
  _canvasCoords(e: PointerEvent): [number, number] {
    const r = this.canvas.getClientRects()[0];
    const dpi = this.getDPI();
    const ex = e.clientX || e.x;
    const ey = e.clientY || e.y;
    return [(ex - (r ? r.x : 0)) * dpi, (ey - (r ? r.y : 0)) * dpi];
  }

  /** Finds the tab whose close-X hit-test contains the given canvas-space coords. */
  _findCloseHit(mx: number, my: number): TabItem<CTX> | undefined {
    const pad = (this.getDefault("TabCloseHitPadding", undefined, 0) as number) * this.getDPI();
    return closeHitAt(this.tabs, mx, my, pad);
  }

  _doContextMenu(e: PointerEvent) {
    this._domouse(e);
    const ht = this.tabs.highlight;
    if (ht) {
      ht.sendEvent("tabcontextmenu", e);
    }
    e.preventDefault();
    e.stopPropagation();
  }

  /** Opens the tab under `e`, and with `allowMove` starts dragging it if tabs are movable. */
  _doclick(e: PointerEvent, allowMove = true) {
    this._domouse(e);

    if (e.defaultPrevented) {
      return;
    }

    if (debug) console.log("mdown");

    if (e.button !== 0) {
      return;
    }

    const [mx, my] = this._canvasCoords(e);
    const closeHit = this._findCloseHit(mx, my);
    if (closeHit) {
      closeHit.sendEvent("tabclose", e);
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    const ht = this.tabs.highlight;

    const acte: any = {};
    for (const k in e) {
      if (k === "defaultPrevented" || k === "cancelBubble") {
        continue;
      }

      acte[k] = (e as any)[k];
    }

    acte.target = ht;
    acte.pointerId = e.pointerId;

    const pointerActe = new PointerEvent("tabactive", acte);

    if (ht) {
      const e2 = ht.sendEvent("tabclick", e);

      if (e2.defaultPrevented) {
        pointerActe.preventDefault();
      }
    }

    if (ht !== undefined && this.tool === undefined) {
      this.setActive(ht, pointerActe);

      if (allowMove && this.movableTabs && !pointerActe.defaultPrevented) {
        this._startMove(ht, e);
      }

      e.preventDefault();
      e.stopPropagation();
    }
  }

  on_pointerdown(e: PointerEvent) {
    if (e.pointerType === "touch" && e.button === 0) {
      this._touchDown(e);
      return;
    }
    if (e.button === 2) {
      if (!this._startPan(e)) {
        this._doContextMenu(e);
      }
      return;
    }
    this._doclick(e);
  }

  /** A finger on the bar; see {@link touchTabDown}. */
  _touchDown(e: PointerEvent) {
    this._cancelTouch();
    this._doelement(e, ...this._canvasCoords(e));
    this._touchGesture = touchTabDown(this, e);
  }

  remove(trigger_on_destroy = true) {
    this._cancelTouch();
    super.remove(trigger_on_destroy);
  }

  /** Ends a finger's gesture with nothing coming of it. */
  _cancelTouch() {
    this._touchGesture?.cancel();
    this._touchGesture = undefined;
  }

  on_pointermove(e: PointerEvent) {
    if (this._touchGesture?.move(e)) {
      e.preventDefault();
      return;
    }

    if (this._panMove(e)) {
      return;
    }

    this._domouse(e);

    e.preventDefault();
    e.stopPropagation();
  }

  on_pointerup(e: PointerEvent) {
    if (this._touchGesture?.up(e)) {
      return;
    }

    const pan = this._pan;

    if (e.pointerId !== pan?.pointerId) {
      return;
    }

    this._pan = undefined;

    try {
      this.canvas.releasePointerCapture(pan.pointerId);
    } catch (error) {
      //nothing was captured; the listener on the canvas saw the whole drag anyway
    }

    //a right-click that went nowhere is still a right-click
    if (!pan.moved) {
      this._doContextMenu(e);
    }
  }

  /**
   * Starts a right-drag pan, or declines so the context menu opens as it did before this
   * existed.
   *
   * Declining keeps this from stealing the menu: on a bar whose tabs all fit, a right-click
   * still does only what it did before this existed. On one that scrolls, the menu is only
   * deferred — a right-click that never moves still opens it when the button comes back up.
   */
  _startPan(e: PointerEvent): boolean {
    if (this.maxScroll === 0) {
      return false;
    }

    const along = this.horiz ? e.x : e.y;

    this._pan = { pointerId: e.pointerId, last: along, start: along, moved: false };

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch (error) {
      //a pointer that cannot be captured still reports through the canvas listener
    }

    e.preventDefault();
    e.stopPropagation();

    return true;
  }

  /** Carry a right-drag along. Answers whether the event belonged to one. */
  _panMove(e: PointerEvent): boolean {
    const pan = this._pan;

    if (e.pointerId !== pan?.pointerId) {
      return false;
    }

    const along = this.horiz ? e.x : e.y;
    const delta = along - pan.last;
    pan.last = along;

    if (Math.abs(along - pan.start) > PAN_SLOP) {
      pan.moved = true;
    }

    //the tabs follow the pointer, so the offset into them moves against it
    this.setScroll(this.scrollPos - delta * this.getDPI());

    e.preventDefault();
    e.stopPropagation();

    return true;
  }

  /**
   * Scroll on a wheel, taking whichever axis the hardware reported the most of.
   *
   * A trackpad spells sideways as deltaX and a wheel spells it as deltaY, and over a row of
   * tabs both mean the same thing — move along it — so the bar reads whichever is larger
   * rather than insisting on the one that matches its own orientation.
   */
  on_wheel(e: WheelEvent) {
    if (this.maxScroll === 0) {
      return;
    }

    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;

    if (this.setScroll(this.scrollPos + delta * this.getDPI())) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  /**
   * Pan on a two-finger swipe, getting out of the way of a tab drag already under way.
   *
   * Two fingers on a tab bar cannot mean "move this tab" — the first one already started
   * that if it landed on one — so the second arriving cancels the drag rather than leaving a
   * tab following a finger that has stopped meaning it.
   */
  on_touch(e: TouchEvent) {
    if (e.type === "touchend" || e.type === "touchcancel" || e.touches.length !== 2) {
      this._swipe = undefined;
      return;
    }

    const first = e.touches[0];
    const second = e.touches[1];
    const along = this.horiz
      ? (first.clientX + second.clientX) * 0.5
      : (first.clientY + second.clientY) * 0.5;

    if (e.type === "touchstart" || this._swipe === undefined) {
      this._ensureNoModal();
      this._cancelTouch();
      this._swipe = along;

      if (this.maxScroll > 0) {
        e.preventDefault();
      }

      return;
    }

    const delta = along - this._swipe;
    this._swipe = along;

    if (this.setScroll(this.scrollPos - delta * this.getDPI())) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  static setDefault<T extends UIBase>(element: T): T {
    const e = element as unknown as TabBar;
    e.setAttribute("bar_pos", "top");
    e.updatePos(true);
    return element;
  }

  static define() {
    return {
      tagname: "tabbar-x",
      style  : "tabs",
    };
  }

  _ensureNoModal() {
    if (this.tool) {
      this.tool.finish();
      this.tool = undefined;
    }
  }

  get tool() {
    return this._tool;
  }

  set tool(v: ModalTabMove<CTX> | undefined) {
    //console.warn("SET TOOL", v, this._id);
    this._tool = v;
  }

  _startMove(
    tab: TabItem<CTX> | undefined = this.tabs.active,
    event?: PointerEvent,
    pointerId: number | undefined = event ? event.pointerId : undefined,
    pointerElem: HTMLElement | HTMLDocument | Window | TabItem<CTX> | undefined = tab
  ) {
    if (tab && this.movableTabs) {
      const e2 = event ? tab.sendEvent("tabdragstart", event) : new Event("tabdragstart");

      if (e2.defaultPrevented) {
        return;
      }

      if (this.tool) {
        this.tool.finish();
      }

      const edom = this.getScreen()!;
      const tool = (this.tool = new ModalTabMove<CTX>(tab, this, edom));

      if (event && pointerElem && pointerId !== undefined) {
        tool.pushPointerModal(pointerElem as unknown as HTMLElement, pointerId);
      } else {
        tool.pushModal(edom, false);
      }
    }
  }

  _fireOnSelect() {
    const e = this._makeOnSelectEvt();

    if (this.onselect) {
      this.onselect(e);
    }

    return e;
  }

  _makeOnSelectEvt() {
    return {
      tab             : this.tabs.highlight,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    /*
      return new MouseEvent("mousedown", {
        target : [this.tabs.highlight],
        tab : "sdfdsf"
      });

   */
  }

  getTab(name_or_id: string): TabItem<CTX> | undefined {
    for (const tab of this.tabs) {
      if (tab.id === name_or_id || tab.name === name_or_id) return tab;
    }

    return undefined;
  }

  clear() {
    for (const t of this.tabs) {
      if (t.dom) {
        t.dom.remove();
      }

      t.remove();
    }

    const tabsArr: TabItem<CTX>[] & { active?: TabItem<CTX>; highlight?: TabItem<CTX> } = [];
    tabsArr.active = undefined;
    tabsArr.highlight = undefined;
    this.tabs = tabsArr;
    this.setCSS();
    this._redraw();
  }

  saveData() {
    const taborder = [];

    for (const tab of this.tabs) {
      taborder.push(tab.name);
    }

    const act = this.tabs.active !== undefined ? this.tabs.active.name : "null";

    return {
      taborder: taborder,
      active  : act,
    };
  }

  loadData(obj: JSONAny): this {
    if (!obj.taborder) {
      return this;
    }

    const tabs = this.tabs;
    let active: TabItem<CTX> | undefined = undefined;
    const ntabs: any = [];

    ntabs.active = undefined;
    ntabs.highlight = undefined;

    for (const tname of obj.taborder) {
      const tab = this.getTab(tname);

      if (tab === undefined) {
        continue;
      }

      if (tab.name === obj.active) {
        active = tab;
      }

      ntabs.push(tab);
    }

    for (const tab of tabs) {
      if (ntabs.indexOf(tab) < 0) {
        ntabs.push(tab);
      }
    }

    this.tabs = ntabs;

    try {
      if (active !== undefined) {
        this.setActive(active);
      } else if (this.tabs.length > 0) {
        this.setActive(this.tabs[0]);
      }
    } catch (error) {
      util.print_stack(error as Error);
    }

    this.update(true);

    return this;
  }

  swapTabs(a: TabItem<CTX>, b: TabItem<CTX>) {
    const tabs = this.tabs;

    const ai = tabs.indexOf(a);
    const bi = tabs.indexOf(b);

    tabs[ai] = b;
    tabs[bi] = a;

    this.update(true);
  }

  addIconTab(icon: number, id: string, tooltip: string, movable: boolean = true) {
    const tab = this.addTab("", id, tooltip, movable);
    tab.icon = icon;

    return tab;
  }

  addTab(name: string, id: string, tooltip: string = "", movable: boolean = false) {
    const tab = UIBase.createElement<TabItem<CTX>>("tab-item-x", true);

    this.shadow.appendChild(tab);
    tab.parentWidget = this as unknown as UIBase<CTX>;

    tab.name = name;
    tab.id = id;
    tab.tooltip = tooltip;
    tab.movable = movable;
    tab.tbar = this;
    tab.checkInit();

    this.tabs.push(tab);
    this.update(true);

    if (this.tabs.length === 1) {
      this.setActive(this.tabs[0]);
    }

    return tab;
  }

  updatePos(force_update: boolean = false) {
    const pos: string | undefined = this.getAttribute("bar_pos") ?? undefined;

    if (pos !== this._last_pos || force_update) {
      this._last_pos = pos;

      this.horiz = pos === "top" || pos === "bottom";
      if (debug) console.log("tab bar position update", this.horiz);

      if (this.horiz) {
        this.style["width"] = "100%";
        delete this.saneStyle["height"];
      } else {
        this.style["height"] = "100%";
        delete this.saneStyle["width"];
      }

      this._redraw();
    }

    if (!this.parentWidget || !this._wrapperDiv) {
      return;
    }

    const contents = this._contentsWrapper;
    const shadow = this.parentWidget.shadow;

    if (contents?.parentNode !== shadow) {
      return;
    }

    //the bar comes after the contents for right/bottom placements,
    //before it for left/top
    const barAfterContents = pos === "right" || pos === "bottom";
    const barIsAfter = !!(
      this._wrapperDiv.compareDocumentPosition(contents) & Node.DOCUMENT_POSITION_PRECEDING
    );

    if (barAfterContents !== barIsAfter) {
      this._wrapperDiv.remove();

      if (barAfterContents) {
        shadow.appendChild(this._wrapperDiv);
      } else {
        shadow.insertBefore(this._wrapperDiv, contents);
      }

      contents.style.width = pos === "right" ? "100%" : "";

      this.setCSS();
      this._redraw();
    }
  }

  updateDPI(force_update: boolean = false) {
    const dpi = this.getDPI();

    if (dpi !== this._last_dpi) {
      if (debug) console.log("DPI update!");
      this._last_dpi = dpi;

      this.updateCanvas(true);
    }
  }

  updateCanvas(force_update: boolean = false) {
    const canvas = this.canvas;

    const dpi = this.getDPI();

    const rwidth = getpx(this.canvas.style["width"]);
    const rheight = getpx(this.canvas.style["height"]);

    const width = ~~(rwidth * dpi);
    const height = ~~(rheight * dpi);

    let update = force_update;
    update = update || canvas.width !== width || canvas.height !== height;

    if (update) {
      canvas.width = width;
      canvas.height = height;

      this._redraw();
    }
  }

  _getFont(tsize?: number) {
    let font = this.getDefault<CSSFont>("TabText");

    if (this.tabFontScale !== 1.0) {
      font = font.copy();
      font.size *= this.tabFontScale;
    }

    return font;
  }

  /**
   * The extent, in device pixels, `_layout` has to wrap into, or undefined when it should
   * lay the tabs out on one row as it always has.
   */
  _wrapExtent(dpi: number): number | undefined {
    const extent = this.maxExtent;

    if (!this.multiRow || extent === undefined || !isFinite(extent) || extent <= 0) {
      return undefined;
    }

    return extent * dpi;
  }

  /**
   * The extent, in device pixels, the tabs are scrolled *within*, or undefined when the bar
   * shows all of them at once and there is nothing to scroll.
   *
   * A wrapping bar never scrolls. Wrapping is already its answer to tabs that do not fit, and
   * a bar doing both would push whole rows past an edge with nothing on screen to say so.
   */
  _scrollExtent(dpi: number): number | undefined {
    const extent = this.maxExtent;

    if (
      this.multiRow ||
      !this.scrollTabs ||
      extent === undefined ||
      !isFinite(extent) ||
      extent <= 0
    ) {
      return undefined;
    }

    return extent * dpi;
  }

  /** How far this bar can scroll from the origin, in device pixels; 0 when it all fits. */
  get maxScroll(): number {
    return Math.max(0, this.scrollContent - this.scrollVisible);
  }

  /**
   * Scroll to an offset, clamped, laying out again only if it actually moved.
   *
   * Answers whether it moved, which is how a gesture decides whether it swallowed the event:
   * a wheel over a bar already at its end should scroll whatever is behind the bar instead.
   */
  setScroll(value: number): boolean {
    const next = clampTabScroll(value, this.scrollContent, this.scrollVisible);

    if (next === this.scrollPos) {
      return false;
    }

    this.scrollPos = next;
    this._layout();
    this._redraw();

    return true;
  }

  _layout() {
    if ((!this.ctx || !this.ctx.screen) && !this.isDead()) {
      this.doOnce(this._layout);
    }

    const g = this.g;

    if (debug) console.log("tab layout");

    const dpi = this.getDPI();

    const font = this._getFont();
    const tsize = font.size * dpi;

    g.font = font.genCSS(tsize);

    const axis = this.horiz ? 0 : 1;

    const sidePad = this.getDefault("TabSidePadding", undefined, 4) as number;
    const pad = sidePad * dpi + Math.ceil(tsize * 0.25);
    const hpad = this.getDefault("TabPadding", undefined, 0.0) as number;

    let x = pad;
    const y = 0.0;

    let h = tsize + Math.ceil(tsize * 0.5) + hpad;
    const iconsize = iconmanager.getTileSize(this.iconsheet);

    for (const tab of this.tabs) {
      if (tab.icon !== undefined) {
        h = Math.max(h, iconsize + 4);
        break;
      }
    }

    //only a bar raised above its text's own height centres, so the desktop does not move
    const minHeight = (this.getDefault("TabMinHeight", undefined, 0) as number) * dpi;
    this._centred = this.horiz && minHeight > h;
    h = Math.max(h, minHeight);

    const r2 = this.canvas.getClientRects()[0];

    let rx = 0;
    let ry = 0;
    if (r2) {
      rx = r2.x; //r2.x - r1.x;
      ry = r2.y; //r2.y - r1.y;
    }

    const makeTabWatcher = (tab: TabItem<CTX>) => {
      if (tab.watcher) {
        clearInterval(tab.watcher.timer);
      }

      const watcher = () => {
        let dead = !this.tabs.includes(tab);
        dead = dead || this.isDead();

        if (dead) {
          if (tab.dom) tab.dom.remove();
          tab.dom = undefined;

          if (tab.watcher?.timer !== undefined) clearInterval(tab.watcher!.timer);
        }
      };

      tab.watcher = { timer: window.setInterval(watcher, 750) };
      return tab.watcher.timer;
    };

    let haveTabDom = false;
    for (const tab of this.tabs) {
      if (tab.extra) {
        haveTabDom = true;
      }
    }

    if (haveTabDom && this.ctx && this.ctx.screen && !this._size_cb) {
      this._size_cb = () => {
        if (this.isDead()) {
          this.ctx.screen.removeEventListener("resize", this._size_cb);
          this._size_cb = undefined;
          return;
        }
        if (!this.ctx) return;

        this._layout();
        this._redraw();
      };

      this.ctx.screen.addEventListener("resize", this._size_cb);
    }

    for (const tab of this.tabs) {
      if (tab.extra && !tab.dom) {
        tab.dom = document.createElement("div");
        tab.dom.style["margin"] = tab.dom.style["padding"] = "0px";

        //XXX breaks mobile
        //let z = this.calcZ();
        //tab.dom.style["z-index"] = z - 1 - ti;

        document.body.appendChild(tab.dom);
        tab.dom.style["position"] = UIBase.PositionKey;
        tab.dom.style["display"] = "flex";
        tab.dom.style["flexDirection"] = this.horiz ? "row" : "column";

        tab.dom.style["pointerEvents"] = "none";

        if (!this.horiz) {
          tab.dom.style["width"] = tab.size[0] / dpi + "px";
          tab.dom.style["height"] = tab.size[1] / dpi + "px";
          tab.dom.style["left"] = rx + tab.pos[0] / dpi + "px";
          tab.dom.style["top"] = ry + tab.pos[1] / dpi + "px";
        } else {
          tab.dom.style["width"] = tab.size[0] / dpi + "px";
          tab.dom.style["height"] = tab.size[1] / dpi + "px";
          tab.dom.style["left"] = rx + tab.pos[0] / dpi + "px";
          tab.dom.style["top"] = ry + tab.pos[1] / dpi + "px";
        }

        const font = this._getFont();
        tab.dom.style["font"] = font.genCSS();
        tab.dom.style["color"] = font.color;

        tab.dom.appendChild(tab.extra);

        //tab.dom.style["background-color"] = "red";

        makeTabWatcher(tab);
      }

      tab.textWidth = g.measureText(tab.name).width;
      let w = tab.textWidth;

      if (tab.extra) {
        w += tab.extraSize || tab.extra.getClientRects()[0].width;
      }

      if (tab.icon !== undefined) {
        w += iconsize;
      }

      if (tab.closable) {
        w += iconsize + Math.ceil(tsize * 0.25);
      }

      //tab.size = [0, 0];
      tab.size[axis] = w + pad * 2;
      tab.size[(axis ^ 1) as Number2] = h;
    }

    //don't interfere with tab dragging
    const dragging = (tab: TabItem<CTX>) => this.tool !== undefined && tab === this.tabs.active;

    const wrapExtent = this._wrapExtent(dpi);
    let extent: number;

    if (wrapExtent !== undefined) {
      const sizes = this.tabs.map((tab) => tab.size[axis]);
      const placed = layoutTabRows({ sizes, available: wrapExtent, pad });

      this.rowCount = placed.rowCount;
      extent = placed.extent;

      //nothing is hidden along the axis once it wraps, so any scroll left over from before
      //would be an offset with no way to undo it
      this.scrollPos = 0;
      this.scrollContent = extent;
      this.scrollVisible = extent;

      for (let i = 0; i < this.tabs.length; i++) {
        const tab = this.tabs[i];
        tab.row = placed.rows[i];

        if (!dragging(tab)) {
          tab.pos[axis] = placed.offsets[i];
          tab.pos[(axis ^ 1) as Number2] = y + tab.row * h;
        }
      }
    } else {
      this.rowCount = 1;

      for (const tab of this.tabs) {
        tab.row = 0;

        if (!dragging(tab)) {
          tab.pos[axis] = x;
          tab.pos[(axis ^ 1) as Number2] = y;
        }

        x += tab.size[axis];
      }

      extent = x + pad;

      const visible = this._scrollExtent(dpi);

      this.scrollContent = extent;
      this.scrollVisible = visible === undefined ? extent : Math.min(visible, extent);
      this.scrollPos = clampTabScroll(this.scrollPos, this.scrollContent, this.scrollVisible);

      if (this.scrollPos !== 0) {
        for (const tab of this.tabs) {
          if (!dragging(tab)) {
            tab.pos[axis] -= this.scrollPos;
          }
        }
      }

      //the canvas is the window rather than the contents: what runs past its end is clipped
      //by the canvas itself, which is how the bar scrolls without drawing a scrollbar
      extent = this.scrollVisible;
    }

    for (const tab of this.tabs) {
      if (tab.closable) {
        const cpad = Math.ceil(tsize * 0.25);
        const cx = tab.pos[0] + tab.size[0] - iconsize - cpad;
        const cy = tab.pos[1] + (tab.size[1] - iconsize) * 0.5;
        tab.closeRect = { x: cx, y: cy, w: iconsize, h: iconsize };
      } else {
        tab.closeRect = undefined;
      }
    }

    const along = ~~extent / dpi;
    const across = ~~(h * this.rowCount) / dpi;

    if (this.horiz) {
      this.canvas.style["width"] = along + "px";
      this.canvas.style["height"] = across + "px";
    } else {
      this.canvas.style["height"] = along + "px";
      this.canvas.style["width"] = across + "px";
    }

    for (const tab of this.tabs) {
      tab.setCSS();
    }

    //this.canvas.width = x;
  }

  /** tab is a TabItem instance */
  setActive(tab: TabItem<CTX>, event?: Event) {
    if (tab.noSwitch) {
      return;
    }

    const update = tab !== this.tabs.active;
    this.tabs.active = tab;

    if (update) {
      if (!isMobileUI() && themeFlag(this.getDefault("focus-on-tab-click"), false)) {
        // @ts-ignore for focusVisible
        tab.focus({ preventScroll: true, focusVisible: false });
      }

      if (this.on_change) this.on_change(tab, event);

      this.update(true);
    }
  }

  _redraw() {
    const g = this.g;

    const activecolor = this.getDefault("TabActive") || "rgba(0,0,0,0)";

    if (debug) console.log("tab draw");

    g.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const dpi = this.getDPI();
    const font = this._getFont();

    let tsize = font.size;
    const iconsize = iconmanager.getTileSize(this.iconsheet);

    tsize = tsize * dpi;
    g.font = font.genCSS(tsize);

    g.lineWidth = this.getDefault("TabStrokeWidth", undefined, 2) as number;
    g.strokeStyle = this.getDefault("TabStrokeStyle1") as string;

    const r = this.r * dpi;
    this._layout();
    let tab: TabItem<CTX> | undefined;

    const centred = this._centred;
    g.textBaseline = centred ? "middle" : "alphabetic";

    //the label's baseline: under the text's top, or the middle of a tab raised to its minimum
    const labelY = (t: TabItem<CTX>) => (centred ? t.pos[1] + t.size[1] * 0.5 : t.pos[1] + tsize);
    const iconY = (t: TabItem<CTX>) =>
      centred ? t.pos[1] + (t.size[1] - iconsize) * 0.5 : t.pos[1];

    const draw_text = (name: string, x2: number, y2: number) => {
      const hpad = this.getDefault("TabPadding", undefined, 0.0) as number;
      if (centred) {
        //centring already accounts for the padding
      } else if (this.horiz) {
        y2 += hpad * 0.5;
      } else {
        y2 -= hpad * 0.5;
      }

      g.fillText(tab!.name, x2, y2);
    };

    const draw_close = (t: TabItem<CTX>) => {
      if (!t.closable || !t.closeRect) return;
      iconmanager.canvasDraw(
        this as unknown as UIBase,
        this.canvas,
        g,
        Icons.TINY_X,
        t.closeRect.x,
        t.closeRect.y,
        this.iconsheet
      );
    };

    let ti = -1;
    for (tab of this.tabs) {
      ti++;

      if (tab === this.tabs.active) continue;

      const x = tab.pos[0];
      const y = tab.pos[1];
      const w = tab.size[0];
      const h = tab.size[1];
      const tw = tab.textWidth;

      //on a vertical bar the label is drawn rotated, in a frame whose origin is the row —
      //`x` is then the row offset and reaches the drawing through that frame, not through
      //the along-bar coordinates below.
      const along = this.horiz ? x : 0;

      let x2 = along + (tab.size[(Number(this.horiz) ^ 1) as Number2] - tw) * 0.5;
      const y2 = labelY(tab);

      if (tab === this.tabs.highlight) {
        const p = 2;

        g.beginPath();
        g.rect(x + p, y + p, w - p * 2, h - p * 2);
        g.fillStyle = this.getDefault("TabHighlight") as string;
        g.fill();
      }

      g.fillStyle = this.getDefault<CSSFont>("TabText").color;

      if (!this.horiz) {
        const x3 = 0;
        const y3 = y2;

        g.save();
        g.translate(x, 0); //this tab's row
        g.translate(x3, y3);
        g.rotate(Math.PI / 2);
        g.translate(x3 - tsize, -y3 - tsize * 0.5);
      }

      if (tab.icon !== undefined) {
        const paddingRight = this.getDefault("iconPaddingRight", undefined, 2) as number;

        iconmanager.canvasDraw(
          this as unknown as UIBase,
          this.canvas,
          g,
          tab.icon,
          along + paddingRight,
          iconY(tab),
          this.iconsheet
        );
        x2 += iconsize + 4;
      }

      draw_text(tab.name, x2, y2);

      if (!this.horiz) {
        g.restore();
      }

      draw_close(tab);

      const prev = this.tabs[Math.max(ti - 1 + this.tabs.length, 0)];
      const next = this.tabs[Math.min(ti + 1, this.tabs.length - 1)];

      //no divider after the last tab of a row — there is nothing on the far side of it
      const after = this.tabs[ti + 1];
      const lastInRow = after?.row !== tab.row;

      if (!lastInRow && prev !== this.tabs.active && next !== this.tabs.active) {
        g.save();
        g.translate(this.horiz ? 0 : x, this.horiz ? y : 0); //this tab's row

        g.beginPath();
        if (this.horiz) {
          g.moveTo(x + w, h - 5);
          g.lineTo(x + w, 5);
        } else {
          g.moveTo(w - 5, y + h);
          g.lineTo(5, y + h);
        }
        g.strokeStyle = this.getDefault("TabStrokeStyle1") as string;
        g.stroke();

        g.restore();
      }
    }

    //draw active tab
    tab = this.tabs.active;
    if (tab) {
      const x = tab.pos[0];
      const y = tab.pos[1];
      let w = tab.size[0];
      let h = tab.size[1];
      const tw = tab.textWidth;

      if (this.horiz) {
        h += 2;
      } else {
        w += 2;
      }

      //see the same expression in the inactive loop above
      const along = this.horiz ? x : 0;

      const x2 = along + (tab.size[(Number(this.horiz) ^ 1) as Number2] - tw) * 0.5;
      const y2 = labelY(tab);

      if (tab === this.tabs.active) {
        /*
        let x = !this.horiz ? tab.y : tab.x;
        let y = !this.horiz ? tab.x : tab.y;
        let w = !this.horiz ? tab.size[1] : tab.size[0];
        let h = !this.horiz ? tab.size[0] : tab.size[1];

        if (!this.horiz) {
          //g.save();
          //g.translate(0, y);
          //g.rotate(Math.PI/16);
          //g.translate(0, -y);
        }//*/

        //the outline is drawn across the bar from `ypad` to `h`, which is the tab's own
        //depth rather than an absolute edge — so put the frame on this tab's row first
        g.save();
        g.translate(this.horiz ? 0 : x, this.horiz ? y : 0);

        g.beginPath();
        //g.lineWidth *= 5;
        const ypad = 2;

        g.strokeStyle = this.getDefault("TabStrokeStyle2") as string;
        g.fillStyle = activecolor;
        const r2 = r * 1.5;

        if (this.horiz) {
          g.moveTo(x - r, h);
          g.quadraticCurveTo(x, h, x, h - r);
          g.lineTo(x, r2);
          g.quadraticCurveTo(x, ypad, x + r2, ypad);
          g.lineTo(x + w - r2, ypad);
          g.quadraticCurveTo(x + w, ypad, x + w, r2);
          g.lineTo(x + w, h - r2);
          g.quadraticCurveTo(x + w, h, x + w + r, h);

          g.stroke();
          //
          g.closePath();
        } else {
          g.moveTo(w, y - r);
          g.quadraticCurveTo(w, y, w - r, y);
          ///*
          g.lineTo(r2, y);
          g.quadraticCurveTo(ypad, y, ypad, y + r2);
          g.lineTo(ypad, y + h - r2);
          g.quadraticCurveTo(ypad, y + h, r2, y + h);
          g.lineTo(w - r2, y + h);
          g.quadraticCurveTo(w, y + h, w, y + h + r);
          //*/
          g.stroke();
          //
          g.closePath();
        }

        const worig = g.lineWidth;

        g.lineWidth *= 0.5;

        g.fill();
        //g.stroke();

        g.lineWidth = worig;

        g.restore();

        if (!this.horiz) {
          const x3 = 0;
          const y3 = y2;

          g.save();
          g.translate(x, 0); //this tab's row
          g.translate(x3, y3);
          g.rotate(Math.PI / 2);
          g.translate(-x3 - tsize, -y3 - tsize * 0.5);
        }

        const activeText = this.getDefault("TabActiveText") as string | undefined;
        g.fillStyle = activeText || this.getDefault<CSSFont>("TabText").color;

        draw_text(tab.name, x2, y2);

        if (!this.horiz) {
          g.restore();
        }

        draw_close(tab);
      }
    }
  }

  removeTab(tab: TabItem<CTX>) {
    this.tabs.remove(tab);
    if (tab === this.tabs.active) {
      this.tabs.active = this.tabs[0];
    }

    this._layout();
    this._redraw();
    this.setCSS();
  }

  setCSS() {
    super.setCSS(false);

    /* create a no stacking context */
    this.style.contain = "layout";

    this.r = this.getDefault("TabBarRadius", undefined, 8) as number;

    const r = this.r !== undefined ? this.r : 3;

    this.style.touchAction = "none";

    this.canvas.style.backgroundColor = this.getDefault("TabInactive");
    this.canvas.style.borderRadius = r + "px";

    if (this._contentsWrapper !== undefined) {
      const bar_pos = this.getAttribute("bar_pos");
      this._contentsWrapper.style.width = bar_pos === "right" ? "100%" : "unset";
    }
  }

  updateStyle() {
    let key = "" + this.getDefault("background-color");
    key += this.getDefault("TabActive");
    key += this.getDefault("TabInactive");
    key += this.getDefault("TabBarRadius");
    key += this.getDefault("TabStrokeStyle1");
    key += this.getDefault("TabStrokeStyle2");
    key += this.getDefault("TabHighlight");
    key += this.getDefault("TabPadding");
    key += this.getDefault("iconPaddingRight");
    for (const k of TOUCH_KEYS) {
      key += ":" + this.getDefault(k);
    }
    key += JSON.stringify(this.getDefault("TabText"));
    key += this.tabFontScale;

    if (key !== this._last_style_key) {
      this._last_style_key = key;

      this._layout();
      this.setCSS();
      this._redraw();
    }
  }

  update(force_update: boolean = false) {
    const rect = this.getClientRects()[0];
    if (rect) {
      //the extent belongs in this key too, and for wrapping and scrolling alike: a pane
      //widened from its right edge moves nothing on the left, so position alone would never
      //notice it
      let key = Math.floor(rect.x * 4.0) + ":" + Math.floor(rect.y * 4.0);
      key += ":" + Math.floor((this.maxExtent ?? 0) * 4.0);

      if (key !== this._last_p_key) {
        this._last_p_key = key;

        //console.log("tab bar autobuild");
        this._layout();
      }
    }
    super.update();

    this.updateStyle();
    this.updatePos(force_update);
    this.updateDPI(force_update);
    this.updateCanvas(force_update);
  }
}

UIBase.internalRegister(TabBar as any);

export class TabContainer<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "TabContainer"
> {
  _style?: HTMLStyleElement;
  tbar: TabBar<CTX>;
  tabs: { [k: string]: TabItemContainer<CTX> };
  tabFontScale: number;
  dataPrefix: "";
  inherit_packflag = 0;
  _contentsHidden = false;

  _last_style_key: string;
  _last_horiz?: boolean;
  _last_bar_pos?: string | null;
  _tab?: TabItemContainer<CTX>;

  // @ts-ignore TODO: fix this later
  on_change: ((tab: TabItem<CTX>, event?: PointerEvent | KeyboardEvent) => void) | null;
  // @ts-ignore TODO: fix this later
  onselect: ((e: any) => void) | null;
  horiz: boolean = false;
  constructor() {
    super();

    this._last_style_key = "";

    this.dataPrefix = "";

    this.inherit_packflag = 0;
    this.packflag = 0;

    this.tabFontScale = 1.0;

    this.tbar = UIBase.createElement("tabbar-x") as unknown as TabBar<CTX>;
    this.tbar.parentWidget = this as unknown as UIBase<CTX>;
    this.tbar.setAttribute("class", "_tbar_" + this._id);
    this.tbar.constructor.setDefault(this.tbar);
    this.tbar.tabFontScale = this.tabFontScale;

    this._remakeStyle();

    this.tabs = {};

    this._last_horiz = undefined;
    this._last_bar_pos = undefined;
    this._tab = undefined;

    const div = document.createElement("div");
    this.tbar._wrapperDiv = div;
    div.setAttribute("class", `_tab_${this._id}`);
    div.appendChild(this.tbar);

    this.shadow.appendChild(div);

    this.tbar.parentWidget = this as unknown as UIBase<CTX>;

    this.tbar.onselect = (e) => {
      if (this.onselect) {
        this.onselect(e);
      }
    };

    this.tbar.on_change = (tab, event) => {
      if (this._tab) {
        HTMLElement.prototype.remove.call(this._tab);
      }

      this._tab = this.tabs[tab.id];
      //this._tab = document.createElement("div");
      //this._tab.innerText = "SDfdsfsdyay";

      this._tab.parentWidget = this as unknown as UIBase<CTX>;

      const div = document.createElement("div");

      this.tbar.setCSSOnce(
        () => (div.style["backgroundColor"] = this.getDefault("background-color")),
        div
      );

      this.tbar._contentsWrapper?.remove();
      this.tbar._contentsWrapper = div;
      div.style.display = this._contentsHidden ? "none" : "inherit";

      div.setAttribute("class", `_tab_${this._id}`);
      div.appendChild(this._tab);

      const barpos = this.getAttribute("bar_pos");

      if (barpos === "right" || barpos === "bottom") {
        //contents come before the bar
        this.shadow.insertBefore(div, this.tbar._wrapperDiv!);
        if (barpos === "right") {
          div.style.width = "100%";
        }
      } else {
        this.shadow.appendChild(div);
      }

      if (this.on_change) {
        this.on_change(tab, event as KeyboardEvent | PointerEvent | undefined);
      }

      for (let i = 0; i < 4; i++) {
        this._tab.flushUpdate();
        this.flushUpdate();
      }
    };
    this.tbar.checkInit();
  }

  addEventListener<K extends keyof (TabDragEvents & HTMLElementEventMap)>(
    type: K,
    listener: (this: HTMLElement, ev: (TabDragEvents & HTMLElementEventMap)[K]) => any,
    options?: boolean | AddEventListenerOptions
  ): void;
  addEventListener(
    type: string,
    cb: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean
  ): void {
    super.addEventListener(type, cb, options);
  }

  set contentsHidden(val: boolean) {
    if (val === this._contentsHidden) {
      return;
    }
    this._contentsHidden = val;
    if (this.tbar._contentsWrapper !== undefined) {
      this.tbar._contentsWrapper.style.display = val ? "none" : "inherit";
    }
  }

  get movableTabs(): boolean {
    let attr;

    if (!this.hasAttribute("movable-tabs")) {
      attr = this.getDefault("movable-tabs");

      if (attr === undefined || attr === null) {
        attr = "true";
      }

      if (typeof attr === "boolean" || typeof attr === "number") {
        attr = attr ? "true" : "false";
      }
    } else {
      attr = "" + this.getAttribute("movable-tabs");
    }

    attr = attr.toLowerCase();

    return attr === "true";
  }

  set movableTabs(val: boolean | string) {
    val = !!val;

    this.setAttribute("movable-tabs", val ? "true" : "false");
    this.tbar.movableTabs = this.movableTabs;
  }

  /**
   * Wrap tabs that do not fit onto extra rows instead of running them off the end of the
   * bar. Off by default; needs `maxExtent` as well to do anything.
   */
  get multiRow(): boolean {
    return this.tbar.multiRow;
  }

  set multiRow(val: boolean) {
    this.tbar.multiRow = val;
  }

  /**
   * Let the bar scroll along its axis when it is not wrapping. On by default, but it needs
   * `maxExtent` as well before it does anything. See `TabBar.scrollTabs`.
   */
  get scrollTabs(): boolean {
    return this.tbar.scrollTabs;
  }

  set scrollTabs(val: boolean) {
    this.tbar.scrollTabs = val;
  }

  /**
   * Extent, in CSS pixels, the tabs have to fit into while `multiRow` is on: the bar's
   * width when it is horizontal, its height when it is vertical. See `TabBar.maxExtent`
   * for why it cannot be measured from inside.
   */
  get maxExtent(): number | undefined {
    return this.tbar.maxExtent;
  }

  set maxExtent(val: number | undefined) {
    this.tbar.maxExtent = val;
  }

  get hideScrollBars(): boolean {
    const attr = ("" + this.getAttribute("hide-scrollbars")).toLowerCase();
    return attr === "true" || attr === "yes";
  }

  set hideScrollBars(val: boolean | string) {
    val = !!val;

    this.setAttribute("hide-scrollbars", "" + val);
  }

  static setDefault<T extends UIBase<any>>(e: T): T {
    e.setAttribute("bar_pos", "top");

    return e;
  }

  static define() {
    return {
      tagname: "tabcontainer-x",
      style  : "tabs",
    };
  }

  _startMove(tab: TabItem<CTX> | undefined = this.tbar.tabs.active, event?: PointerEvent) {
    return this.tbar._startMove(tab, event);
  }

  _ensureNoModal() {
    return this.tbar._ensureNoModal();
  }

  saveData(): JSONAny {
    const json = (super.saveData() ?? {}) as JSONAny;
    json.tabs = {};

    for (const k in this.tabs) {
      const tab = this.tabs[k];

      if (k === this.tbar?.tabs?.active?.id) {
        //no need to save active tab here
        continue;
      }

      try {
        json.tabs[tab.id] = JSON.parse(saveUIData(tab, "tab"));
      } catch (error) {
        console.error("Failed to save tab UI layout", tab.id);
      }
    }

    return json;
  }

  loadData(json: JSONAny): this {
    if (!json.tabs) {
      return this;
    }

    for (const k in json.tabs) {
      if (!(k in this.tabs)) {
        continue;
      }

      const uidata = JSON.stringify(json.tabs[k]);
      loadUIData(this.tabs[k], uidata);
    }
    return this;
  }

  enableDrag() {
    this.tbar.draggable = this.draggable = true;
    this.tbar.addEventListener("dragstart", (e) => {
      this.dispatchEvent(new DragEvent("dragstart", e));
    });
    this.tbar.addEventListener("dragover", (e) => {
      this.dispatchEvent(new DragEvent("dragover", e));
    });
    this.tbar.addEventListener("dragexit", (e) => {
      this.dispatchEvent(new DragEvent("dragexit", e));
    });
    /*
    let doms = [this, this.tbar, this.tbar.canvas];
    for (let dom of doms) {
      dom.setAttribute("draggable", "true");
      dom.draggable = true;

      dom.addEventListener("dragstart", (e) => {
        console.log("drag start", e);
      });

      dom.addEventListener("drag", (e) => {
        console.log("drag", e);
      });
    }*/
  }

  clear() {
    this.tbar.clear();
    if (this._tab !== undefined) {
      HTMLElement.prototype.remove.call(this._tab);
      this._tab = undefined;
    }

    this.tabs = {};
  }

  init() {
    super.init();

    this.background = this.getDefault("background-color") as string;
  }

  setCSS() {
    super.setCSS();

    this.background = this.getDefault("background-color") as string;
    this._remakeStyle();
  }

  _remakeStyle() {
    const horiz = this.tbar.horiz;
    const display = "flex";
    const flexDir = !horiz ? "row" : "column";
    const bgcolor = this.__background; //this.getDefault("background-color");

    const style = document.createElement("style");
    style.textContent = `
      ._tab_${this._id} {
        display : ${display};
        flex-direction : ${flexDir};
        margin : 0px;
        padding : 0px;
        align-self : flex-start;
        ${!horiz ? "vertical-align : top;" : ""}
      }
      
      ._tbar_${this._id} {
        list-style-type : none;
        align-self : flex-start;
        background-color : ${bgcolor};
        flex-direction : ${flexDir};
        ${!horiz ? "vertical-align : top;" : ""}
      }
    `;

    if (this._style) this._style.remove();
    this._style = style;

    this.shadow.prepend(style);
  }

  icontab(icon: number, id: string, tooltip: string): TabItemContainer<CTX> {
    const t = this.tab("", id, tooltip);
    t._tab.icon = icon;

    return t;
  }

  removeTab(tab: TabItemContainer<CTX>) {
    const tab2 = tab._tab;
    this.tbar.removeTab(tab2);
    tab.remove();
  }

  tab(
    name: string,
    id?: string | number,
    tooltip?: string,
    movable: boolean = true
  ): TabItemContainer<CTX> {
    if (id === undefined) {
      id = tab_idgen++;
    }

    const col = UIBase.createElement("tab-item-container-x") as TabItemContainer<CTX>;
    col.parentTabs = this;
    this.tabs[id] = col;

    col.dataPrefix = this.dataPrefix;

    col.ctx = this.ctx;
    col._tab = this.tbar.addTab(name, id as string, tooltip, movable);

    col.inherit_packflag |= this.inherit_packflag;
    col.packflag |= this.packflag;

    col.parentWidget = this as unknown as UIBase<CTX>;

    if (col.ctx) {
      col.checkInit();
    }

    col.setCSS();
    col.checkInit();

    if (this._tab === undefined) {
      this.setActive(col);
    }

    return col;
  }

  setActive(tab: TabItemContainer<CTX> | string) {
    if (typeof tab === "string") {
      tab = this.getTab(tab);
    }

    if (!tab) {
      return;
    }

    if (tab._tab !== this.tbar.tabs.active) {
      this.tbar.setActive(tab._tab);
    }
  }

  getTabCount() {
    return this.tbar.tabs.length;
  }

  moveTab(tab: TabItemContainer<CTX>, i: number) {
    const tab_ = tab._tab;

    const tab2 = this.tbar.tabs[i];

    if (tab_ !== tab2) {
      this.tbar.swapTabs(tab_, tab2);
    }

    this.tbar.setCSS();
    this.tbar._layout();
    this.tbar._redraw();
  }

  getTab(name_or_id: string | number): TabItemContainer<CTX> {
    if (name_or_id in this.tabs) {
      return this.tabs[name_or_id];
    }

    for (const k in this.tabs) {
      const t = this.tabs[k];

      if (t.name === name_or_id) {
        return t;
      }
    }

    throw new Error("Unknown tab " + name_or_id);
  }

  updateBarPos() {
    const barpos = this.getAttribute("bar_pos");

    if (barpos !== this._last_bar_pos) {
      this.horiz = barpos === "top" || barpos === "bottom";
      this._last_bar_pos = barpos;

      this.tbar.setAttribute("bar_pos", barpos!);
      this.tbar.update(true);
      this.update();
    }
  }

  updateHoriz() {
    const horiz = this.tbar.horiz;

    if (this._last_horiz !== horiz) {
      this._last_horiz = horiz;
      this._remakeStyle();
    }
  }

  updateStyle() {
    const key = "" + this.getDefault("background-color");

    if (key !== this._last_style_key) {
      this._last_style_key = key;
      this.setCSS();
    }
  }

  getActive(): TabItem<CTX> | undefined {
    return this.tbar.tabs.active;
  }

  update() {
    super.update();

    this.tbar.movableTabs = this.movableTabs;

    if (this._tab !== undefined) {
      this._tab.update();
    }

    this.style["display"] = "flex";
    this.style["flexDirection"] = !this.horiz ? "row" : "column";

    this.tbar.tabFontScale = this.tabFontScale;

    this.updateStyle();
    this.updateHoriz();
    this.updateBarPos();
    this.tbar.update();

    const act = this.tbar.tabs.active;

    if (act && !this.hideScrollBars) {
      const container = this.tabs[act.id];

      //propegate overflow-y to tab container as a whole

      if (
        container.hasAttribute("overflow-y") &&
        this.style["overflowY"] !== container.getAttribute("overflow-y")
      ) {
        this.style["overflowY"] = container.getAttribute("overflowY")!;
        //container.style["overflow-y"] = "unset";
      } else if (!container.hasAttribute("overflow-y")) {
        this.style["overflowY"] = this.getDefault("overflowY") ?? "unset";
      }

      if (
        container.hasAttribute("overflow") &&
        this.style["overflow"] !== container.getAttribute("overflow")
      ) {
        this.style["overflow"] = container.getAttribute("overflow")!;
        //container.style["overflow-y"] = "unset";
      } else if (!container.hasAttribute("overflow")) {
        this.style["overflow"] = this.getDefault("overflow") ?? "unset";
      }
    } else if (this.hideScrollBars) {
      this.style["overflow"] = this.style["overflowY"] = "unset";
    }
  }
}

UIBase.internalRegister(TabContainer as any);
