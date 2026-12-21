import { keymap } from "../../path-controller/util/events";
import type { IContextBase } from "../../core/context_base";
import { UIBase } from "../../core/ui_base";
import { Vector2 } from "../../util/vectormath";
import type { TabBar } from "./bar";
import { TabClickEvent, TabDragEvent, type TabDragEvents } from "./events";

interface CloseRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
