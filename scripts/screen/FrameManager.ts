import "../widgets/dragbox";
import "../widgets/ui_widgets2";
import "../widgets/ui_panel";
import "../widgets/ui_treeview";

import { DataPathError, isMouseDown, nstructjs, ToolStack } from "../path-controller/controller";

import "../util/ScreenOverdraw";
import cconst from "../config/const";
import { haveModal, _setScreenClass } from "../path-controller/util/simple_events";
import * as util from "../path-controller/util/util";
import "../widgets/ui_curvewidget";
import { Vector2, Number2 } from "../path-controller/util/vectormath";
import { ScreenArea, Area, ScreenAreaAny, AreaAny } from "./ScreenArea";
import * as FrameManager_ops from "./FrameManager_ops";
import { ToolTipViewer, type HelpPickerWatcher } from "./tooltip_viewer";
import { KeyboardViewport } from "./keyboard_viewport";
import * as math from "../path-controller/util/math";
import type { Menu } from "../menu/menu";
import { startMenuEventWrangling, setWranglerScreen } from "../menu/wrangler";
import "../path-controller/util/struct";
import { KeyMap } from "../path-controller/util/simple_events";
import { keymap } from "../path-controller/util/simple_events";

import { ScreenBorder, ScreenVert, ScreenHalfEdge, SnapLimit } from "./FrameManager_mesh";

export { ScreenBorder, ScreenVert, ScreenHalfEdge } from "./FrameManager_mesh";
import {
  theme,
  PackFlags,
  UIBase,
  styleScrollBars,
  saveUIData,
  loadUIData,
  IUIBaseConstructor,
  ThemeScrollBars,
} from "../core/ui_base";
import * as FrameManager_mesh from "./FrameManager_mesh";
import { makePopupArea, type PopupAreaArgs, type PopupAreaClass } from "../widgets/ui_dialog";

import "../widgets/ui_widgets";
import "../widgets/ui_tabs";
import "../widgets/ui_colorpicker2";
import "../widgets/ui_noteframe";
import "../widgets/ui_listbox";
import "../widgets/ui_table";
import { AreaFlags } from "./ScreenArea";
import { checkForTextBox } from "../widgets/ui_textbox";
import { keyDispatchProbe, type KeyDispatch } from "./key_probe";
import { startMenu } from "../menu/menu_ops";
import { IsScreenTag, ZIndexes } from "./constants";
import {
  addPopup,
  removePopup,
  clampPopup,
  makePopup,
  type PopupCloseMode,
} from "./FrameManager_popup";
import { IContextBase } from "../core/context_base";
import { StructReader } from "../util/nstructjs";
import { IAreaConstructor } from "./area_base";
import "./AreaDocker";
import { refuseLayoutChange } from "./fixed_layout";
import { reportRefusal } from "../path-controller/toolsys/refusal";
import { ToolRefusedError } from "../path-controller/toolsys/toolop";

const list = Array.from;

startMenuEventWrangling();

let _events_started = false;

export function registerToolStackGetter(func: () => ToolStack) {
  FrameManager_ops.registerToolStackGetter(func);
}

class UpdateStack extends Array<UIBase | HTMLElement | undefined> {
  cur = 0;
  /** Counts the passes begun; a paused pass ends once another has begun and taken the stack. */
  pass = 0;
}
const update_stack = new UpdateStack();
update_stack.cur = 0;

let screen_idgen = 0;

export function purgeUpdateStack() {
  for (let i = 0; i < update_stack.length; i++) {
    update_stack[i] = undefined;
  }
}

/** Verts are snapped to whole pixels, so edges that meet can be this far apart. */
const EDGE_SLOP = 2;

/** The side of a neighbour that meets `side`, both numbered as in `BorderSides`. */
const oppositeSide = (side: number) => side ^ 2;

/** The docked tiles that touch `side` of `sarea` and cover it exactly, or none. */
function tilesCovering(sareas: ScreenAreaAny[], sarea: ScreenAreaAny, side: number) {
  const out: ScreenAreaAny[] = [];
  if (sarea.floating) {
    return out;
  }
  const axis = (side & 1) as Number2;
  const along = (axis ^ 1) as Number2;
  // the left and top sides are at the tile's position, the others at its far edge
  const atPos = side === 0 || side === 3;
  const edge = sarea.pos[axis] + (atPos ? 0 : sarea.size[axis]);
  const start = sarea.pos[along];
  const end = start + sarea.size[along];

  let covered = 0;
  for (const other of sareas) {
    if (other === sarea || other.floating || other.hidden) continue;
    if (Math.abs(other.pos[axis] + (atPos ? other.size[axis] : 0) - edge) > EDGE_SLOP) continue;

    const a = other.pos[along];
    const b = a + other.size[along];
    if (b <= start + EDGE_SLOP || a >= end - EDGE_SLOP) continue;
    if (a < start - EDGE_SLOP || b > end + EDGE_SLOP) return [];

    covered += b - a;
    out.push(other);
  }
  return Math.abs(covered - (end - start)) <= EDGE_SLOP * out.length ? out : [];
}

/** Whether a lock keeps `sarea` from merging over `side` into `others`. */
function sideLocked(sarea: ScreenAreaAny, side: number, others: ScreenAreaAny[]) {
  const holds = (tile: ScreenAreaAny, at: number) =>
    Boolean(tile.borderLock & (1 << at)) || Boolean(tile.flag & AreaFlags.NO_COLLAPSE);
  return holds(sarea, side) || others.some((other) => holds(other, oppositeSide(side)));
}

/** Grows `other` over the space of `sarea`, which it touches on `side` of `sarea`. */
function growOver(other: ScreenAreaAny, sarea: ScreenAreaAny, side: number) {
  const axis = (side & 1) as Number2;
  const start = Math.min(other.pos[axis], sarea.pos[axis]);
  const end = Math.max(other.pos[axis] + other.size[axis], sarea.pos[axis] + sarea.size[axis]);
  other.pos[axis] = start;
  other.size[axis] = end - start;
}

/** Merges the rules of `from` into those of `into`, by selector. */
function mergeStyleRules(into: CSSStyleSheet, from: CSSStyleSheet) {
  const map: Record<string, CSSStyleRule> = {};
  for (const rule of into.cssRules) {
    if (rule instanceof CSSStyleRule) {
      map[rule.selectorText] = rule;
    }
  }

  for (const rule of from.cssRules) {
    if (!(rule instanceof CSSStyleRule)) continue;

    const existing = map[rule.selectorText];
    if (existing) {
      // joined as text, since typed values lose the commas of a list such as background-image
      existing.style.cssText = `${existing.style.cssText} ${rule.style.cssText}`;
    } else {
      into.insertRule(rule.cssText);
    }
  }
}

/** Whether a hotkey's action runs the tool at `toolpath`, with or without arguments. */
function runsTool(action: string, toolpath: string) {
  const path = toolpath.trim();
  const written = action.trim();
  return written.startsWith(path) && !/^[\w.$]/.test(written.slice(path.length));
}

/** A key's identity across its press and release; `key` can change between them, `code` cannot. */
function keyId(e: KeyboardEvent) {
  return e.code || e.key;
}

/**
 * Base class for app workspaces
 *
 attributes:

 inherit-scale : don't resize to fit whole screen, use cssbox scaling

 */
export class Screen<
  CTX extends IContextBase = IContextBase,
  SELF extends string = "Screen",
> extends UIBase<CTX, unknown, SELF> {
  /* stamped on by inlineRegister() below; `declare` so nothing is emitted
     that would overwrite it */
  declare static structName: string;

  static STRUCT = nstructjs.inlineRegister(
    this,
    `pathux.Screen {
       size  : vec2;
       pos   : vec2;
       sareas : array(pathux.ScreenArea) | this.savedAreas;
       idgen : int;
       uidata : string | obj.saveUIData();
    }`
  );

  [IsScreenTag] = true;
  snapLimit: number;
  fullScreen: boolean;

  /**
   * Global CSS script, is pasted into every UIBase-derived shadow root
   * see UIBase._screenStyleTag
   */
  globalCSS: HTMLStyleElement;
  _do_updateSize: boolean;
  _resize_callbacks: ((size: Vector2) => void)[];
  allBordersMovable: boolean;
  /**
   * Locks the layout: no border moves, no header menu or area tab bar is built, and every tool
   * that splits, joins, drags, floats or detaches an area is refused. `splitArea` called by code
   * still works, so an app builds its layout under the lock. See documentation/FrameManager.md.
   */
  fixedLayout = false;
  needsBorderRegen: boolean;
  _popup_safe: number;
  testAllKeyMaps: boolean;
  needsTabRecalc: boolean;

  /** The tab order is recalculated at this time. Every change puts it off, since recalculating
   * measures every widget on the screen. */
  tabRecalcTime = 0;

  /** No change puts the tab order off past this time, so a steady stream of them can't starve it.
   * It's 0 if nothing was put off since the last recalculation. */
  tabRecalcLimit = 0;
  _screen_id: number;
  // _popups is not worth typing with <CTX>
  _popups: UIBase[];
  keymap: KeyMap;
  /** The area each key-down still held went to, so its key-up goes there and nowhere else. */
  keysDown = new Map<string, ScreenAreaAny>();
  size: Vector2;
  pos: Vector2;
  oldpos: Vector2;
  idgen: number;
  sareas: ScreenAreaAny[] & { active?: ScreenAreaAny };
  mpos: [number, number];
  screenborders: ScreenBorder[];
  screenverts: ScreenVert[];
  _vertmap: Record<string, ScreenVert>;
  _edgemap: Record<string, ScreenBorder>;
  _idmap: Record<string, ScreenVert | ScreenBorder>;
  _aabb: [Vector2, Vector2];
  listen_timer?: any;
  _last_ckey1?: string;
  /** Set while the window resizes the screen: `on_resize` then settles the mesh with a second pass. */
  private _settleResize = false;
  // holds the screen's height while an on-screen keyboard is up (D4)
  private _keyboard = new KeyboardViewport();
  _update_gen?: Generator<void>;
  _last_scrollstyle_key?: string;
  _debug_overlay?: HTMLElement;
  uidata?: string;

  constructor() {
    super();

    this.snapLimit = 1;
    this.fullScreen = true;

    //all widget shadow DOMs reference this style tag,
    //or rather they copy it
    this.globalCSS = document.createElement("style");
    this.shadow.prepend(this.globalCSS);

    this._do_updateSize = true;
    this._resize_callbacks = [];

    this.allBordersMovable = cconst.DEBUG.allBordersMovable ?? false;
    this.needsBorderRegen = true;

    this._popup_safe = 0;

    //if true, will test all areas for keymaps on keypress,
    //not just the active one
    this.testAllKeyMaps = false;

    this.needsTabRecalc = true;
    this._screen_id = screen_idgen++;

    this._popups = [];

    this._ctx = undefined as unknown as typeof this._ctx;

    this.keymap = new KeyMap();

    this.size = new Vector2([window.innerWidth, window.innerHeight]);
    this.pos = new Vector2();
    this.oldpos = new Vector2();

    this.idgen = 0;
    this.sareas = [];
    this.sareas.active = undefined;
    this.mpos = [0, 0];

    this.screenborders = [];
    this.screenverts = [];
    this._vertmap = {};
    this._edgemap = {};
    this._idmap = {};

    //effective bounds of screen
    this._aabb = [new Vector2(), new Vector2()];

    const on_mousemove = (e: MouseEvent, x: number, y: number) => {
      let dragging = e.type === "mousemove" || e.type === "touchmove" || e.type === "pointermove";
      dragging = dragging && isMouseDown(e);

      // make sure active area is up to date
      if (!dragging && !haveModal()) {
        const elem = e.composedPath().find((n): n is ScreenArea => n instanceof ScreenArea);

        if (elem !== undefined) {
          if (elem.area) {
            //make sure context area stacks are up to date
            elem.area.push_ctx_active();
            elem.area.pop_ctx_active();
          }

          this.setActiveArea(elem);
        }
      }

      this.mpos[0] = x;
      this.mpos[1] = y;
    };
    this.shadow.addEventListener(
      "mousemove",
      (e) => {
        const e2 = e as unknown as MouseEvent;
        return on_mousemove(e2, e2.x, e2.y);
      },
      { passive: true }
    );

    /*UIBase forwards touch events already
    this.shadow.addEventListener("touchmove", (e) => {
      if (e.touches.length === 0) {
        return;
      }

      return on_mousemove(e, e.touches[0].pageX, e.touches[0].pagesY);
    }, {passive : true});
    */
  }

  get borders() {
    const this2 = this;

    return (function* () {
      for (const k in this2._edgemap) {
        yield this2._edgemap[k];
      }
    })();
  }

  get listening() {
    return this.listen_timer !== undefined;
  }

  get ctx() {
    return this._ctx;
  }

  set ctx(val) {
    const oldCtx = this._ctx;
    this._ctx = val;

    //fully recurse tree
    const rec = (n: Node & { shadow?: ShadowRoot; ctx?: unknown }) => {
      if (n instanceof UIBase && (n.ctx === oldCtx || n.ctx === undefined)) {
        n.ctx = val;
      }

      for (const n2 of n.childNodes) {
        rec(n2);
      }

      if (n.shadow) {
        for (const n2 of n.shadow.childNodes) {
          rec(n2);
        }
      }
    };

    for (const n of this.childNodes) {
      rec(n);
    }

    for (const n of this.shadow.childNodes) {
      rec(n);
    }
  }

  static fromJSON(obj: Record<string, unknown>, schedule_resize = false) {
    const ret = UIBase.createElement(this.define().tagname) as Screen;
    return ret.loadJSON(obj, schedule_resize);
  }

  static define() {
    return {
      tagname: "pathux-screen-x",
    };
  }

  static newSTRUCT() {
    return UIBase.createElement(this.define().tagname);
  }

  setPosSize(x: number, y: number, w: number, h: number) {
    this.pos[0] = x;
    this.pos[1] = y;
    this.size[0] = w;
    this.size[1] = h;

    this.setCSS();
    this._internalRegenAll();
  }

  setSize(w: number, h: number) {
    this.size[0] = w;
    this.size[1] = h;

    this.setCSS();
    this._internalRegenAll();
  }

  setPos(x: number, y: number) {
    this.pos[0] = x;
    this.pos[1] = y;

    this.setCSS();
    this._internalRegenAll();
  }

  init() {
    super.init();

    if (this.hasAttribute("listen")) {
      this.listen();
    }
  }

  /**
   *
   * @param {*} style May be a string, a CSSStyleSheet instance, or a style tag
   * @returns Promise fulfilled when style has been merged
   */
  mergeGlobalCSS(style: string | CSSStyleSheet | HTMLStyleElement) {
    return new Promise<void>((accept, reject) => {
      let sheet: CSSStyleSheet | undefined;

      const finish = () => {
        const into = this.globalCSS.sheet;
        if (!into) {
          this.doOnce(finish);
          return;
        }

        try {
          mergeStyleRules(into, sheet!);
          accept();
        } catch (error) {
          reject(error);
        }
      };

      if (typeof style === "string") {
        try {
          //stupid firefox
          sheet = new CSSStyleSheet();
        } catch (error) {
          sheet = undefined;
        }

        if (sheet?.replaceSync) {
          sheet.replaceSync(style);
          finish();
        } else {
          const tag = document.createElement("style");
          tag.textContent = style;
          document.body.appendChild(tag);

          const cb = () => {
            if (!tag.sheet) {
              this.doOnce(cb);
              return;
            }

            sheet = tag.sheet;
            finish();
            tag.remove();
          };

          this.doOnce(cb);
        }
      } else if (!(style instanceof CSSStyleSheet)) {
        sheet = style.sheet ?? undefined;
        finish();
      } else {
        sheet = style;
        finish();
      }
    });
  }

  newScreenArea() {
    const ret = UIBase.createElement("screenarea-x") as ScreenArea;
    ret.ctx = this.ctx;

    if (ret.ctx) {
      ret.init();
    }

    return ret;
  }

  copy() {
    const ret = UIBase.createElement(
      (this.constructor as unknown as typeof Screen).define().tagname
    ) as this;
    ret.ctx = this.ctx;
    ret.checkInit();

    for (const sarea of this.sareas) {
      const sarea2 = sarea.copy(ret);

      sarea2._ctx = this.ctx;
      sarea2.screen = ret;
      sarea2.parentWidget = ret;

      ret.appendChild(sarea2);
    }

    for (const sarea of ret.sareas) {
      sarea.ctx = this.ctx;
      if (sarea.area!.ctx === undefined) {
        sarea.area!.ctx = this.ctx;
      }

      sarea.area!.push_ctx_active();
      sarea.checkInit();
      sarea.area!.checkInit();
      sarea.area!.pop_ctx_active();

      for (const area of sarea.editors) {
        if (area.ctx === undefined) {
          area.ctx = this.ctx;
        }

        area.push_ctx_active();
        area.checkInit();
        area.pop_ctx_active();
      }
    }

    ret.update();
    ret.regenBorders();
    ret.setCSS();

    return ret;
  }

  findScreenArea(x: number, y: number) {
    for (let i = this.sareas.length - 1; i >= 0; i--) {
      const sarea = this.sareas[i];
      // a hidden sheet is out of the way; every other area is found as it always was
      if (sarea.sheet && sarea.hidden) {
        continue;
      }

      let ok = x >= sarea.pos[0] && x <= sarea.pos[0] + sarea.size[0];
      ok = ok && y >= sarea.pos[1] && y <= sarea.pos[1] + sarea.size[1];

      if (ok) {
        return sarea;
      }
    }
  }

  pickElement<T extends UIBase = UIBase>(
    x: number,
    y: number,
    args: Parameters<UIBase["pickElement"]>[2] = {},
    marginy = 0,
    nodeclass?: IUIBaseConstructor<UIBase>,
    excluded_classes?: IUIBaseConstructor[]
  ): T | undefined {
    if (typeof args !== "object") {
      args = {
        nodeclass,
        excluded_classes,
      };
    }

    if (!this.ctx) {
      console.warn("no ctx in screen");
      return;
    }

    let ret: UIBase | undefined;
    for (let i = this._popups.length - 1; i >= 0; i--) {
      const popup = this._popups[i];
      ret = ret ?? popup.pickElement(x, y, args);
    }
    ret = ret ?? super.pickElement(x, y, args);
    return ret as unknown as T;
  }

  _enterPopupSafe() {
    if (this._popup_safe === undefined) {
      this._popup_safe = 0;
    }

    this._popup_safe++;
  }

  *_allAreas() {
    for (const sarea of this.sareas) {
      for (const area of sarea.editors) {
        yield [area, area._area_id, sarea];
      }
    }
  }

  _exitPopupSafe() {
    this._popup_safe = Math.max(this._popup_safe - 1, 0);
  }

  popupMenu(menu: Menu, x: number, y: number) {
    startMenu(menu, x, y);

    for (let i = 0; i < 3; i++) {
      menu.flushSetCSS();
      menu.flushUpdate();
    }

    return menu;
  }

  /**
   *
   * @param closeOnMouseOut : which outside gestures close the popup, see {@link PopupCloseMode}.
   * @param popupDelay : if non-zero, wait for popup to layout for popupDelay miliseconds,
   *                     then move the popup so it's fully inside the window (if it's outsize).
   * @param closeEventSource : where the closing gestures are listened for. Pass `window` to see
   *                     them before anything in the page does.
   * @param mouseOutCloseTimeout : how long the pointer must sit outside before a move closes it.
   *
   * */
  popup(
    owning_node: UIBase,
    elem_or_x: UIBase | number,
    y?: number,
    closeOnMouseOut: PopupCloseMode = true,
    popupDelay = 5,
    closeEventSource?: EventTarget & GlobalEventHandlers,
    mouseOutCloseTimeout?: number
  ) {
    const ret = this._popup(
      owning_node,
      elem_or_x,
      y,
      closeOnMouseOut,
      closeEventSource,
      mouseOutCloseTimeout
    );

    for (let i = 0; i < 2; i++) {
      ret.flushUpdate();
      ret.flushSetCSS();
    }

    if (popupDelay === 0) {
      return ret;
    }

    clampPopup(this as unknown as Screen, ret, popupDelay);

    return ret;
  }

  draggablePopup(x: number, y: number) {
    const ret = UIBase.createElement("drag-box-x") as UIBase;
    ret.ctx = this.ctx;
    ret.parentWidget = this;
    ret.checkInit();

    addPopup(this as unknown as Screen, ret);
    (ret as any)._onend = () => {
      removePopup(this as unknown as Screen, ret);
    };

    ret.style["zIndex"] = `${ZIndexes.floatingPanel}`;
    ret.style["position"] = UIBase.PositionKey;
    ret.style["left"] = x + "px";
    ret.style["top"] = y + "px";

    document.body.appendChild(ret);

    return ret;
  }

  /** Makes a popup at x,y and returns a new container-x for it: see {@link makePopup}. */
  _popup(
    owning_node: UIBase,
    elem_or_x: UIBase | number,
    y?: number,
    closeOnMouseOut: PopupCloseMode = true,
    closeEventSource?: EventTarget & GlobalEventHandlers,
    mouseOutCloseTimeout?: number
  ) {
    return makePopup(
      this as unknown as Screen,
      owning_node,
      elem_or_x,
      y,
      closeOnMouseOut,
      closeEventSource,
      mouseOutCloseTimeout
    );
  }

  _recalcAABB(save = true) {
    const mm = new math.MinMax(2);

    for (const v of this.screenverts) {
      mm.minmax(v);
    }

    if (save) {
      this._aabb[0].load(mm.min as unknown as number[]);
      this._aabb[1].load(mm.max as unknown as number[]);
    }

    return [new Vector2(mm.min as unknown as number[]), new Vector2(mm.max as unknown as number[])];
  }

  //XXX look at if this is referenced anywhere
  load() {}

  //XXX look at if this is referenced anywhere
  save() {}

  /**
   * Open an editor in a floating window: see {@link makePopupArea}.
   *
   * Typed loose in the context rather than as `ScreenArea<CTX>` on purpose. `Screen` is compared
   * structurally in several places that would otherwise have to agree on `CTX` all the way down
   * through the returned area's borders, and they do not.
   */
  popupArea(area_class: PopupAreaClass, args?: PopupAreaArgs): ScreenAreaAny {
    return makePopupArea(area_class, this as unknown as Screen, args);
  }

  remove(trigger_destroy = true) {
    this.unlisten();

    if (trigger_destroy) {
      return super.remove();
    } else {
      HTMLElement.prototype.remove.call(this);
    }
  }

  unlisten() {
    this._keyboard.unlisten();
    if (this.listen_timer !== undefined) {
      window.clearInterval(this.listen_timer);
      this.listen_timer = undefined;
    }
  }

  checkCSSSize() {
    const sw = this.style.width.toLowerCase().trim();
    const sh = this.style.height.toLowerCase().trim();
    let w: number;
    let h: number;

    if (sw.endsWith("px") && sh.endsWith("px")) {
      w = parseFloat(sw.slice(0, sw.length - 2).trim());
      h = parseFloat(sh.slice(0, sh.length - 2).trim());

      if (w !== this.size[0] || h !== this.size[1]) {
        this.on_resize([this.size[0], this.size[1]], [w, h]);
        this.size[0] = w;
        this.size[1] = h;
      }
    }
  }

  getBoolAttribute(attr: string, defaultval = false) {
    if (!this.hasAttribute(attr)) {
      return defaultval;
    }

    const ret = this.getAttribute(attr);

    if (typeof ret === "number") {
      return !!ret;
    } else if (typeof ret === "string") {
      return ret === "true" || ret === "1" || ret === "yes";
    }

    return !!ret;
  }

  updateSize() {
    if (this.getBoolAttribute("inherit-scale") || !this.fullScreen || !cconst.autoSizeUpdate) {
      this.checkCSSSize();
      return;
    }

    let width: number;
    let height: number;

    const scale = 1.0; //visualViewport.scale;

    width = window.innerWidth;
    height = window.innerHeight;

    if (cconst.DEBUG.customWindowSize) {
      const s = cconst.DEBUG.customWindowSize as unknown as any;
      width = s.width as number;
      height = s.height as number;
    } else {
      [width, height] = this._keyboard.sizeFor(width, height);
    }

    const key = this._calcSizeKey(width, height, 0 /*ox*/, 0 /*oy*/, devicePixelRatio, scale);

    document.body.style.margin = document.body.style.padding = "0px";

    if (key !== this._last_ckey1) {
      //console.log("resizing", key, this._last_ckey1);
      this._last_ckey1 = key;

      this._settleResize = true;
      try {
        this.on_resize(this.size, [width, height], false);
      } finally {
        this._settleResize = false;
      }

      this.regenBorders();

      this.setCSS();
      this.completeUpdate();
    }
  }

  listen(args = { updateSize: true }) {
    setWranglerScreen(this);

    const ctx = this.ctx;
    startEvents(() => ctx.screen);

    if (this.listen_timer !== undefined) {
      return; //already listening
    }

    this._do_updateSize = args.updateSize !== undefined ? args.updateSize : true;
    this._keyboard.listen(() => {
      if (this._do_updateSize) {
        this.updateSize();
      }
    });

    this.listen_timer = window.setInterval(() => {
      if (this.isDead()) {
        console.log("dead screen");
        this.unlisten();
        return;
      }

      this.update();
    }, 150);
  }

  _calcSizeKey(...args: number[]) {
    if (args.length !== 6) {
      throw new Error("eek");
    }

    let s = "";
    for (let i = 0; i < args.length; i++) {
      s += args[i].toFixed(0) + ":";
    }

    return s;
  }

  _ondestroy() {
    this.unlisten();

    //unlike other ondestroy functions, this one physically dismantles the DOM tree
    const recurse = (n: any, second_pass: number, parent?: any) => {
      if (n.__pass === second_pass) {
        console.warn("CYCLE IN DOM TREE!", n, parent);
        return;
      }

      n.__pass = second_pass;

      n._forEachChildWidget((n2: any) => {
        if (n === n2) return;
        recurse(n2, second_pass, n);

        try {
          if (!second_pass && !n2.__destroyed) {
            n2.__destroyed = true;
            n2._ondestroy();
          }
        } catch (error) {
          print_stack(error);
          console.log("failed to exectue an ondestroy callback");
        }

        n2.__destroyed = true;

        try {
          if (second_pass) {
            n2.remove();
          }
        } catch (error) {
          print_stack(error);
          console.log("failed to remove element after ondestroy callback");
        }
      });
    };

    const id = ~~(Math.random() * 1024 * 1024);

    recurse(this, id, undefined);
    recurse(this, id + 1, undefined);
  }

  destroy() {
    this._ondestroy();
  }

  clear() {
    this._ondestroy();

    this.sareas = [];
    this.sareas.active = undefined;

    for (const child of list(this.childNodes)) {
      child.remove();
    }
    for (const child of list(this.shadow.childNodes)) {
      // the merged rules live in the tag's sheet, which taking the tag out would drop
      if (child !== this.globalCSS) {
        child.remove();
      }
    }
  }

  _test_save() {
    const obj = JSON.parse(JSON.stringify(this));
    console.log(JSON.stringify(this));

    this.loadJSON(obj);
  }

  loadJSON(obj: Record<string, any>, schedule_resize = false) {
    this.clear();
    super.loadJSON(obj);

    for (const sarea of obj.sareas) {
      const sarea2 = UIBase.createElement("screenarea-x") as ScreenArea;

      sarea2.ctx = this.ctx;
      sarea2.screen = this as any;

      this.appendChild(sarea2);

      sarea2.loadJSON(sarea);
    }

    this.regenBorders();
    this.setCSS();

    if (schedule_resize) {
      window.setTimeout(() => {
        this.on_resize(this.size, [window.innerWidth, window.innerHeight]);
      }, 50);
    }

    return this;
  }

  /**
   * The areas a saved layout is made of: the mesh, without whatever floats over it.
   *
   * A popup is chrome around a moment — a task list raised while a run happens — and its
   * titlebar is built by whoever opened it rather than by `STRUCT`, so one written to a file
   * would come back as an untitled box on top of the mesh with no way to move or close it. Not
   * writing it down is the whole fix: the mesh reloads as the author left it and the popup is
   * gone, which is what closing the window already meant.
   */
  get savedAreas(): ScreenAreaAny[] {
    return this.sareas.filter((sarea) => !(sarea.flag & AreaFlags.INDEPENDENT));
  }

  toJSON() {
    return {
      ...super.toJSON(),
      sareas: this.savedAreas,
      size  : this.size,
      idgen : this.idgen,
    };
  }

  getHotKey(toolpath: string) {
    const test = (keymap: KeyMap) => {
      for (const hk of keymap) {
        if (typeof hk.action != "string") continue;

        if (runsTool(hk.action, toolpath)) {
          return hk;
        }
      }
    };

    let ret = test(this.keymap);
    if (ret) return ret;

    for (const keymap of this.sareas.active?.area?.getKeyMaps() ?? []) {
      ret = test(keymap);

      if (ret) return ret;
    }

    if (ret === undefined) {
      //just to be safe, check all areas in case the
      //context is confused as to which area is currently "active"

      for (const sarea of this.sareas) {
        const area = sarea.area;
        if (!area) continue;

        for (const keymap of area.getKeyMaps()) {
          ret = test(keymap);

          if (ret) {
            return ret;
          }
        }
      }
    }

    return undefined;
  }

  addEventListener(type: string, cb: any, options?: boolean | AddEventListenerOptions) {
    if (type === "resize") {
      this._resize_callbacks.push(cb);
    } else {
      return super.addEventListener(type, cb, options);
    }
  }

  removeEventListener(type: string, cb: any, options?: boolean | EventListenerOptions) {
    if (type === "resize") {
      if (this._resize_callbacks.includes(cb)) this._resize_callbacks.remove(cb);
    } else {
      return super.removeEventListener(type, cb, options);
    }
  }

  execKeyMap(e: KeyboardEvent) {
    let handled = false;
    let taken: KeyDispatch | undefined;

    if (window.DEBUG?.keymap) {
      console.warn("execKeyMap called", e.keyCode, document.activeElement?.tagName);
    }

    const tryArea = (area: AreaAny) => {
      area.push_ctx_active();
      try {
        for (const keymap of area.getKeyMaps()) {
          if (keymap?.handle(area.ctx, e)) {
            handled = true;
            taken = { kind: "keymap", keymap, area };
            break;
          }
        }
      } finally {
        area.pop_ctx_active();
      }
    };

    if (this.sareas.active?.area) {
      tryArea(this.sareas.active.area);
    }

    if (!handled && this.keymap.handle(this.ctx, e)) {
      handled = true;
      taken = { kind: "keymap", keymap: this.keymap };
    }

    if (!handled && this.testAllKeyMaps) {
      for (const sarea of this.sareas) {
        if (handled) {
          break;
        }

        if (sarea.area) {
          tryArea(sarea.area);
        }
      }
    }

    if (taken !== undefined) {
      keyDispatchProbe()?.(taken);
    }
    return handled;
  }

  calcTabOrder() {
    this.needsTabRecalc = false;
    this.tabRecalcTime = this.tabRecalcLimit = 0;

    const nodes: any[] = [];
    const visit: Record<string, number> = {};

    const rec = (n: any) => {
      let bad = n.tabIndex < 0 || n.tabIndex === undefined || n.tabIndex === null;
      bad = bad || !(n instanceof UIBase);

      if (n._id in visit || n.hidden) {
        return;
      }

      visit[n._id] = 1;

      if (!bad) {
        n.__pos = n.getClientRects()[0];
        if (n.__pos) {
          nodes.push(n);
        }
      }

      n._forEachChildWidget((n2: any) => {
        rec(n2);
      });
    };

    for (const sarea of this.sareas) {
      rec(sarea);
    }

    for (const popup of this._popups) {
      rec(popup);
    }

    //console.log("nodes2", nodes2);
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i as unknown as keyof typeof nodes] as unknown as any;
      n.tabIndex = i + 1;
      //console.log(n.tabIndex);
    }
  }

  drawUpdate() {
    if (window.redraw_all !== undefined) {
      window.redraw_all();
    }
  }

  update() {
    const move = [];
    for (const child of this.childNodes) {
      if (child instanceof ScreenArea) {
        move.push(child);
      }
    }

    for (const child of move) {
      console.warn("moved screen area to shadow");

      HTMLElement.prototype.remove.call(child);
      this.shadow.appendChild(child);
    }

    if (this._do_updateSize) {
      this.updateSize();
    }

    if (this.needsTabRecalc && performance.now() >= this.tabRecalcTime) {
      this.calcTabOrder();
    }

    outer: for (const sarea of this.sareas) {
      for (const b of sarea._borders) {
        const movable = this.isBorderMovable(b);

        if (movable !== b.movable) {
          console.log("detected change in movable borders");
          this.regenBorders();
          break outer;
        }
      }
    }

    if (this._update_gen) {
      let ret;

      /*
      if (cconst.DEBUG.debugUIUpdatePerf) {
          for (ret = this._update_gen.next(); !ret.done; ret = this._update_gen.next()) {}

        this._update_gen = this.update_intern();
        return;
      }
      //*/

      try {
        ret = this._update_gen.next();
      } catch (error) {
        this._reportUpdateError(error);
        return;
      }

      if (ret?.done) {
        this._update_gen = undefined;
      }
    } else {
      this._update_gen = this.update_intern();
    }
  }

  purgeUpdateStack() {
    this._update_gen = undefined;
    purgeUpdateStack();
  }

  completeSetCSS() {
    const rec = (n: any) => {
      n.setCSS();

      if (n.packflag & PackFlags.NO_UPDATE) {
        return;
      }

      n._forEachChildWidget((c: any) => {
        rec(c);
      });
    };

    rec(this);
  }

  /** Updates every widget now. If any of them threw, throws the first error once all have run. */
  completeUpdate() {
    const errors: unknown[] = [];
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    for (const _step of this.update_intern((error) => errors.push(error))) {
      //
    }
    if (errors.length > 0) {
      throw errors[0];
    }
  }

  updateScrollStyling() {
    const s = theme.scrollbars;
    if (!(s instanceof ThemeScrollBars)) {
      return;
    }

    // s's members are allowed to be undefined, styleScrollBars has defaults
    const key = "" + s.color + ":" + s.color2 + ":" + s.border + ":" + s.contrast + ":" + s.width;

    if (key !== this._last_scrollstyle_key) {
      this._last_scrollstyle_key = key;

      //console.log("updating scrollbar styling");

      this.mergeGlobalCSS(
        styleScrollBars(s.color, s.color2, s.contrast, s.width, s.border, "*")
      ).catch((error) => util.print_stack(error));
    }
  }

  /** Logs what a widget's update threw in the timed pass, except a data path error. */
  private _reportUpdateError(error: unknown) {
    if (!(error instanceof DataPathError)) {
      util.print_stack(error);
      console.log("error in update_intern tasklet");
    }
  }

  /**
   * Begins an update pass over every widget and returns its steps. A widget that throws does not
   * end the pass: `onError` hears of it, once for each message, and the pass goes on.
   */
  //XXX race condition warning
  update_intern(onError: (error: unknown) => void = (error) => this._reportUpdateError(error)) {
    this.updateScrollStyling();

    const popups = this._popups;

    let cssText = "";
    const sheet = this.globalCSS.sheet;
    if (sheet) {
      for (const rule of sheet.rules) {
        cssText += rule.cssText + "\n";
      }

      window.cssText = cssText;
    }
    const cssTextHash = util.strhash(cssText);

    if (this.needsBorderRegen) {
      this.needsBorderRegen = false;
      this.regenBorders();
    }

    super.update();
    const this2 = this;

    //ensure each area has proper ctx set
    for (const sarea of this.sareas) {
      if (sarea.ctx === undefined) {
        sarea.ctx = this.ctx;
      }
    }

    return (function* () {
      const stack = update_stack;
      const pass = ++stack.pass;
      stack.cur = 0;

      function push(n: any) {
        stack[stack.cur++] = n as any;
      }

      function pop(_n?: any): any {
        if (stack.cur < 0) {
          throw new Error("Screen.update(): stack overflow!");
        }

        return stack[--stack.cur];
      }

      const ctx = this2.ctx;

      const SCOPE_POP = Symbol("pop");
      const AREA_CTX_POP = Symbol("pop2");

      const scopestack = [];
      const areastack: Area[] = [];
      // a tile updates its children and the pass visits them again, so one fault throws twice
      const reported = new Set<string>();

      let t = util.time_ms();
      push(this2);

      for (const p of popups) {
        push(p);
      }

      try {
        while (stack.cur > 0) {
          const n = pop()!;

          if (n === undefined) {
            //console.log("eek!", stack.length);
            continue;
          } else if (n === SCOPE_POP) {
            scopestack.pop();
            continue;
          } else if (n === AREA_CTX_POP) {
            //console.log("POP", areastack[areastack.length-1].constructor.name);
            areastack.pop()!.pop_ctx_active(true);
            continue;
          }

          if (n instanceof Area) {
            //console.log("PUSH", n.constructor.name);
            areastack.push(n);
            n.push_ctx_active(true);
            push(AREA_CTX_POP);
          }

          if (!n.hidden && n !== this2 && n instanceof UIBase) {
            if (!n._ctx) {
              n._ctx = ctx;
            }

            if (n._screenStyleUpdateHash !== cssTextHash) {
              n._screenStyleTag.textContent = cssText;
              n._screenStyleUpdateHash = cssTextHash;
            }

            if (scopestack.length > 0 && scopestack[scopestack.length - 1]) {
              n.parentWidget = scopestack[scopestack.length - 1];

              //if (n.parentWidget && n._useDataPathUndo === undefined && n.parentWidget._useDataPathUndo !== undefined) {
              //  n._useDataPathUndo = n.parentWidget._useDataPathUndo;
              //}
            }

            try {
              n.update();
            } catch (error) {
              const message = String(error);
              if (!reported.has(message)) {
                reported.add(message);
                onError(error);
              }
            }
            if (stack.pass !== pass) {
              // the update started a complete pass, which has reached every widget
              return;
            }
          }

          if (util.time_ms() - t > 20) {
            // what runs during the pause must not find this pass's areas active
            const paused = areastack.splice(0);
            for (let i = paused.length - 1; i >= 0; i--) {
              paused[i].pop_ctx_active(true);
            }
            yield;
            if (stack.pass !== pass) {
              return;
            }
            for (const area of paused) {
              areastack.push(area);
              area.push_ctx_active(true);
            }
            t = util.time_ms();
          }

          for (const n2 of n.childNodes) {
            if (!(n2 instanceof UIBase) || !(n2.packflag & PackFlags.NO_UPDATE)) {
              push(n2);
            }
          }

          if (n.shadow === undefined) {
            continue;
          }

          for (const n2 of n.shadow.childNodes) {
            if (!(n2 instanceof UIBase) || !(n2.packflag & PackFlags.NO_UPDATE)) {
              push(n2);
            }
          }

          if (n instanceof UIBase) {
            if (!(n.packflag & PackFlags.NO_UPDATE)) {
              scopestack.push(n);
              push(SCOPE_POP);
            }
          }
        }
      } finally {
        while (areastack.length > 0) {
          areastack.pop()!.pop_ctx_active(true);
        }
      }
    })();
  }

  //load pos/size from screenverts
  loadFromVerts() {
    const old = [0, 0];
    for (const sarea of this.sareas) {
      old[0] = sarea.size[0];
      old[1] = sarea.size[1];

      sarea.loadFromVerts();
      sarea.on_resize(old);
      sarea.setCSS();
    }

    this.setCSS();
  }

  /**
   * Removes `sarea` and gives its space to the tiles along one of its sides: the side of `border`
   * if the tile has that border, then the first side one tile covers, then one several cover. A
   * side is out while a lock holds it. Refuses, and returns undefined, if that leaves no side,
   * unless the tile floats or spans the screen and so leaves no hole.
   */
  collapseArea(sarea: ScreenAreaAny, border?: ScreenBorder) {
    if (refuseLayoutChange(this) || !this.sareas.includes(sarea)) {
      return;
    }

    const sides = [0, 1, 2, 3].map((side) => {
      const tiles = tilesCovering(this.sareas, sarea, side);
      return { side, tiles, locked: sideLocked(sarea, side, tiles) };
    });
    const given = border ? sides[sarea._borders.indexOf(border)] : undefined;
    const open = sides.filter(({ tiles, locked }) => tiles.length > 0 && !locked);
    const into =
      open.find((side) => side === given) ??
      open.find(({ tiles }) => tiles.length === 1) ??
      open[0];

    const spans = [0, 1].some(
      (axis) => sarea.size[axis as Number2] >= this.size[axis as Number2] - EDGE_SLOP
    );
    const held =
      Boolean(sarea.flag & AreaFlags.NO_COLLAPSE) ||
      sides.some(({ tiles, locked }) => tiles.length > 0 && locked);
    const lockedGiven = given?.locked && given.tiles.length > 0;
    if (lockedGiven || (!into && !sarea.floating && (held || !spans))) {
      const reason = "This area is locked in place, or has no neighbor to give its space to.";
      reportRefusal(new ToolRefusedError(reason), this.ctx);
      return;
    }

    for (const tile of into?.tiles ?? []) {
      growOver(tile, sarea, into!.side);
    }

    this.sareas.remove(sarea);
    sarea.remove();

    if (this.sareas.active === sarea) {
      this.setActiveArea(into?.tiles[0]);
    }

    this.regenScreenMesh();
    this._internalRegenAll();

    return this;
  }

  /**
   * Splits `sarea` at `t` and returns the new area. A split the user makes passes `activate`, so
   * the new area takes the keys at once; a split from code leaves the active area alone.
   */
  splitArea(sarea: ScreenAreaAny, t = 0.5, horiz = true, activate = false) {
    const w = sarea.size[0];
    const h = sarea.size[1];
    let s1;
    let s2;

    if (!horiz) {
      s1 = sarea;
      if (s1.ctx === undefined) {
        s1.ctx = this.ctx;
      }
      s2 = s1.copy(this);

      s1.size[0] *= t;
      s2.size[0] *= 1.0 - t;

      s2.pos[0] += w * t;
    } else {
      s1 = sarea;
      if (s1.ctx === undefined) {
        s1.ctx = this.ctx;
      }
      s2 = s1.copy(this);

      s1.size[1] *= t;
      s2.size[1] *= 1.0 - t;

      s2.pos[1] += h * t;
    }

    if (s2.ctx === undefined) {
      s2.ctx = this.ctx;
    }
    this.appendChild(s2);

    s1.on_resize(s1.size);
    s2.on_resize(s2.size);

    this.regenBorders();
    this.solveAreaConstraints();

    s1.setCSS();
    s2.setCSS();

    this.setCSS();

    //XXX not sure if this is right place to do this or really necassary
    if (s2.area !== undefined) s2.area.onadd();

    if (activate) {
      this.setActiveArea(s2);
    }

    return s2;
  }

  /**
   * Makes `sarea` the tile that takes the keys, or none. The editor that loses the focus hears
   * `on_area_blur`, unless its tile was destroyed, and the one that gains it `on_area_focus`.
   */
  setActiveArea(sarea: ScreenAreaAny | undefined) {
    const old = this.sareas.active;
    if (old === sarea) {
      return;
    }
    if (!old?.dead) {
      old?.area?.on_area_blur();
    }
    sarea?.area?.on_area_focus();
    this.sareas.active = sarea;
  }

  setCSS() {
    if (!this.getBoolAttribute("inherit-scale")) {
      this.style["width"] = this.size[0] + "px";
      this.style["height"] = this.size[1] + "px";
    }

    this.style["overflow"] = "hidden";

    //call setCSS on borders
    for (const key in this._edgemap) {
      const b = this._edgemap[key];

      b.setCSS();
    }
  }

  regenScreenMesh(snapLimit = SnapLimit) {
    this.snapLimit = snapLimit;

    this.regenBorders();
  }

  regenBorders_stage2() {
    for (const b of this.screenborders) {
      b.halfedges = [];
    }

    function has_he(border: ScreenBorder, border2: ScreenBorder, sarea: ScreenArea) {
      for (const he of border.halfedges) {
        if (border2 === he.border && sarea === he.sarea) {
          return true;
        }
      }

      return false;
    }

    for (const b1 of this.screenborders) {
      for (const sarea of b1.sareas) {
        const he = new ScreenHalfEdge(b1, sarea);
        b1.halfedges.push(he);
      }

      const axis = b1.horiz ? 1 : 0;

      const min = Math.min(b1.v1[axis], b1.v2[axis]);
      const max = Math.max(b1.v1[axis], b1.v2[axis]);

      for (const b2 of this.walkBorderLine(b1)) {
        if (b1 === b2) {
          continue;
        }

        let ok = b2.v1[axis] >= min && b2.v1[axis] <= max;
        ok = ok || (b2.v2[axis] >= min && b2.v2[axis] <= max);

        for (const sarea of b2.sareas) {
          const ok2 = ok && !has_he(b2, b1, sarea);
          if (ok2) {
            const he2 = new ScreenHalfEdge(b2, sarea);
            b1.halfedges.push(he2);
          }
        }
      }
    }

    for (const b of this.screenborders) {
      let movable = true;

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      for (const sarea of b.sareas) {
        movable = movable && this.isBorderMovable(b);
      }

      b.movable = movable;
    }
  }

  hasBorder(b: ScreenBorder) {
    return b._id! in this._idmap;
  }

  killScreenVertex(v: ScreenVert) {
    this.screenverts.remove(v);

    // the vert may have moved since it was made, and another may hold the key by now
    if (v._key !== undefined && this._vertmap[v._key] === v) {
      delete this._vertmap[v._key];
    }
    delete this._idmap[v._id];

    return this;
  }

  /** Takes `sarea` off a border and its verts, and removes the border if no tile is left on it. */
  freeBorder(b: FrameManager_mesh.ScreenBorderAny, sarea: ScreenAreaAny) {
    if (b.sareas.includes(sarea)) {
      b.sareas.remove(sarea);
    }

    for (const border of new Set([b, ...b.halfedges.map((he) => he.border)])) {
      border.halfedges = border.halfedges.filter((he) => he.sarea !== sarea);
    }

    for (const v of [b.v1, b.v2]) {
      if (v.sareas.includes(sarea) && !v.borders.some((b2) => b2.sareas.includes(sarea))) {
        v.sareas.remove(sarea);
      }
    }

    if (b.sareas.length === 0) {
      this.killBorder(b);
    }
  }

  killBorder(b: ScreenBorder) {
    if (!this.screenborders.includes(b)) {
      b.remove();
      return;
    }

    this.screenborders.remove(b);

    const del = [] as [ScreenBorder, ScreenHalfEdge][];

    for (const he of b.halfedges) {
      if (he.border === b) continue;

      for (const he2 of he.border.halfedges) {
        if (he2.border === b) {
          del.push([he.border, he2]);
        }
      }
    }

    for (const d of del) {
      d[0].halfedges.remove(d[1]);
    }

    delete this._edgemap[ScreenBorder.hash(b.v1, b.v2)];
    delete this._idmap[b._id];

    b.v1.borders.remove(b);
    b.v2.borders.remove(b);

    if (b.v1.borders.length === 0) {
      this.killScreenVertex(b.v1);
    }
    if (b.v2.borders.length === 0) {
      this.killScreenVertex(b.v2);
    }

    b.remove();

    return this;
  }

  //XXX rename to regenScreenMesh
  regenBorders() {
    for (const b of this.screenborders) {
      b.remove();
    }

    this._idmap = {};
    this.screenborders = [];
    this._edgemap = {};
    this._vertmap = {};
    this.screenverts = [];

    for (const sarea of this.sareas) {
      if (sarea.hidden) continue;

      sarea.makeBorders(this);
    }

    for (const key in this._edgemap) {
      const b = this._edgemap[key];

      b.setCSS();
    }

    this.regenBorders_stage2();
    this._recalcAABB();

    for (const b of this.screenborders) {
      b.outer = this.isBorderOuter(b);
      b.movable = this.isBorderMovable(b);
      b.setCSS();
    }

    this.updateDebugBoxes();
  }

  _get_debug_overlay() {
    if (!this._debug_overlay) {
      this._debug_overlay = UIBase.createElement("overdraw-x");
      const s = this._debug_overlay as any;

      s.startNode(this, this);
    }

    return this._debug_overlay;
  }

  updateDebugBoxes() {
    if (cconst.DEBUG.screenborders) {
      const overlay = this._get_debug_overlay() as any;
      overlay.clear();

      for (const b of this.screenborders) {
        overlay.line(b.v1, b.v2, "red");
      }
      const del = [];
      for (const child of document.body.childNodes) {
        if (child instanceof HTMLElement && child.getAttribute("class") === "__debug") {
          del.push(child);
        }
      }
      for (const n of del) {
        n.remove();
      }

      const box = (x: number, y: number, s: number, text: string, color = "red") => {
        x -= s * 0.5;
        y -= s * 0.5;

        x = Math.min(Math.max(x, 0.0), this.size[0] - s);
        y = Math.min(Math.max(y, 0.0), this.size[1] - s);

        let ret = UIBase.createElement("div");
        ret.setAttribute("class", "__debug");

        ret.style["position"] = UIBase.PositionKey;
        ret.style["left"] = x + "px";
        ret.style["top"] = y + "px";
        ret.style["height"] = s + "px";
        ret.style["width"] = s + "px"; //"200px";
        ret.style["zIndex"] = "1000";
        ret.style["pointerEvents"] = "none";
        ret.style["padding"] = ret.style["margin"] = "0px";
        ret.style["display"] = "float";
        ret.style["backgroundColor"] = color;
        document.body.appendChild(ret);

        const colors = ["orange", "black", "white"];

        for (let i = 2; i >= 0; i--) {
          ret = UIBase.createElement("div");

          ret.setAttribute("class", "__debug");

          ret.style["position"] = UIBase.PositionKey;
          ret.style["left"] = x + "px";
          ret.style["top"] = y + "px";
          ret.style["height"] = s + "px";
          ret.style["width"] = "250px"; //"200px";
          ret.style["zIndex"] = "" + (1005 - i - 1);
          ret.style["pointerEvents"] = "none";
          ret.style["color"] = colors[i];

          const style = ret.style as any;
          const w = i * 2;
          style["-webkit-text-stroke-width"] = w + "px";
          style["-webkit-text-stroke-color"] = colors[i];
          style["text-stroke-width"] = w + "px";
          style["text-stroke-color"] = colors[i];

          ret.style["padding"] = ret.style["margin"] = "0px";
          ret.style["display"] = "float";
          ret.style["backgroundColor"] = "rgba(0,0,0,0)";
          ret.innerText = "" + text;
          document.body.appendChild(ret);
        }
      };

      for (const v of this.screenverts) {
        box(v[0], v[1], 10 * v.borders.length, "" + v.borders.length, "rgba(255,0,0,0.5)");
      }

      for (const b of this.screenborders) {
        for (const he of b.halfedges) {
          const txt = `${he.side}, ${b.sareas.length}, ${b.halfedges.length}`;
          const p = new Vector2(b.v1).add(b.v2).mulScalar(0.5);
          const size = 10 * b.halfedges.length;

          const wadd = 25 + size * 0.5;
          const axis = ((b.horiz ? 1 : 0) & 1) as unknown as Number2;

          if (p[axis] > he.sarea.pos[axis]) {
            p[axis] -= wadd;
          } else {
            p[axis] += wadd;
          }
          box(p[0], p[1], size, txt, "rgba(155,255,75,0.5)");
        }
      }
    }
  }

  /**
   * Moves the borders of `sarea` until it is within its minimum and maximum size, and returns a
   * mask of what was wrong, or false. `_checkOnly` has no effect: the borders move all the same.
   */
  checkAreaConstraint(sarea: ScreenAreaAny, _checkOnly = false) {
    const min = sarea.minSize;
    const max = sarea.maxSize;
    let chg = 0.0;
    let mask = 0;

    const moveBorder = (sidea: number, sideb: number, dh: number) => {
      const b1 = sarea._borders[sidea];
      const b2 = sarea._borders[sideb];
      let bad = 0;

      for (let i = 0; i < 2; i++) {
        const b = i ? b2 : b1;
        let bad2 = Boolean(sarea.borderLock & (1 << (i ? sideb : sidea)));

        bad2 = bad2 || !b.movable;
        bad2 = bad2 || this.isBorderOuter(b);

        if (bad2) bad |= 1 << i;
      }

      if (bad === 0) {
        this.moveBorder(b1, dh * 0.5);
        this.moveBorder(b2, -dh * 0.5);
      } else if (bad === 1) {
        this.moveBorder(b2, -dh);
      } else if (bad === 2) {
        this.moveBorder(b1, dh);
      } else if (bad === 3) {
        //both borders are bad, yet we need to move anyway. . .
        //console.warn("got case of two borders being bad");

        if (!this.isBorderOuter(b1)) {
          this.moveBorder(b1, dh);
        } else if (!this.isBorderOuter(b2)) {
          this.moveBorder(b2, -dh);
        } else {
          this.moveBorder(b1, dh * 0.5);
          this.moveBorder(b2, -dh * 0.5);
        }
      }
    };

    if (max[0] !== undefined && sarea.size[0] > max[0]) {
      const dh = sarea.size[0] - max[0];
      chg += Math.abs(dh);
      mask |= 1;

      moveBorder(0, 2, dh);
    }

    if (min[0] !== undefined && sarea.size[0] < min[0]) {
      const dh = min[0] - sarea.size[0];
      chg += Math.abs(dh);
      mask |= 2;

      moveBorder(2, 0, dh);
    }

    if (max[1] !== undefined && sarea.size[1] > max[1]) {
      const dh = sarea.size[1] - max[1];
      chg += Math.abs(dh);
      mask |= 4;

      moveBorder(3, 1, dh);
    }

    if (min[1] !== undefined && sarea.size[1] < min[1]) {
      const dh = min[1] - sarea.size[1];
      chg += Math.abs(dh);
      mask |= 8;

      moveBorder(1, 3, dh);
    }

    if (sarea.pos[0] + sarea.size[0] > this.size[0]) {
      mask |= 16;
      const dh = this.size[0] - sarea.size[0] - sarea.pos[0];

      chg += Math.abs(dh);

      if (sarea.floating) {
        sarea.pos[0] = this.size[0] - sarea.size[0];
        sarea.loadFromPosSize();
      } else {
        this.moveBorder(sarea._borders[0], dh);
        this.moveBorder(sarea._borders[2], dh);
      }
    }

    if (chg === 0.0) {
      return false;
    }

    return mask;
  }

  walkBorderLine(b: ScreenBorder) {
    const visit = new util.set();
    let ret = [b];
    visit.add(b);

    const rec = (b: ScreenBorder, v: ScreenVert | undefined) => {
      if (!v) return;
      for (const b2 of v.borders) {
        if (b2 === b) {
          continue;
        }

        if (b2.horiz === b.horiz && !visit.has(b2)) {
          visit.add(b2);
          ret.push(b2);
          rec(b2, b2.otherVertex(v));
        }
      }
    };

    rec(b, b.v1);
    const ret2 = ret;
    ret = [];

    rec(b, b.v2);
    ret2.reverse();

    return ret2.concat(ret);
  }

  moveBorderWithoutVerts(halfedge: ScreenHalfEdge, df: number) {
    const side = halfedge.side;
    const sarea = halfedge.sarea;

    switch (side) {
      case 0:
        sarea.pos[0] += df;
        sarea.size[0] -= df;
        break;
      case 1:
        sarea.size[1] += df;
        break;
      case 2:
        sarea.size[0] += df;
        break;
      case 3:
        sarea.pos[1] += df;
        sarea.size[1] -= df;
        break;
    }
  }

  moveBorder(b: ScreenBorder, df: number, strict = true) {
    return this.moveBorderSimple(b, df, strict);
  }

  moveBorderSimple(b: ScreenBorder, df: number, strict = true) {
    const axis = (b.horiz as unknown as number) & 1;
    const axis2 = axis ^ 1;

    const min = Math.min(b.v1![axis2 as Number2] as number, b.v2![axis2 as Number2] as number);
    const max = Math.max(b.v1![axis2 as Number2] as number, b.v2![axis2 as Number2] as number);

    const test = (v: ScreenVert) => {
      return v[axis2 as Number2] >= min && v[axis2 as Number2] <= max;
    };

    const vs = new Set<ScreenVert>();

    for (const b2 of this.walkBorderLine(b)) {
      if (strict && !test(b2.v1) && !test(b2.v2)) {
        return false;
      }

      vs.add(b2.v1);
      vs.add(b2.v2);
    }

    for (const v of vs) {
      v[axis as Number2] += df;
    }

    for (const v of vs) {
      for (const b of v.borders) {
        for (const sarea of b.sareas) {
          sarea.loadFromVerts();
        }
      }
    }
    return true;
  }

  moveBorderUnused(b: ScreenBorder, df: number, strict = true) {
    if (!b) {
      console.warn("missing border");
      return false;
    }

    const axis = (b.horiz ? 1 : 0) as Number2;
    const vs = new Set<ScreenVert>();
    const axis2 = (axis ^ 1) as Number2;

    const min = Math.min(b.v1![axis2] as number, b.v2![axis2] as number);
    const max = Math.max(b.v1![axis2] as number, b.v2![axis2] as number);

    const test = (v: ScreenVert) => {
      return (v[axis2] as number) >= min && (v[axis2] as number) <= max;
    };

    let first = true;
    let found = false;
    const halfedges = new Set<ScreenHalfEdge>();
    const borders = new Set<ScreenBorder>();

    for (const b2 of this.walkBorderLine(b)) {
      /*
      if (first) {
        first = false;
        df = Math.max(Math.abs(df), FrameManager_mesh.SnapLimit) * Math.sign(df);
      }
      found = true;
      for (let sarea of b2.sareas) {
        halfedges.add(new ScreenHalfEdge(b2, sarea))
      }
      vs.add(b2.v1);
      vs.add(b2.v2);
      continue;
      //*/

      if (!strict) {
        vs.add(b2.v1);
        vs.add(b2.v2);
        continue;
      }

      const t1 = test(b2.v1);
      const t2 = test(b2.v2);

      if (!t1 || !t2) {
        found = true;

        if (first) {
          first = false;
          df = Math.max(Math.abs(df), FrameManager_mesh.SnapLimit) * Math.sign(df);
        }
      }
      if (!t1 && !t2) {
        continue;
      }

      borders.add(b2);

      //make dummy half edges to keep track of border/sarea pairs
      //and especailly what the border side is
      for (const sarea of b2.sareas) {
        halfedges.add(new ScreenHalfEdge(b2, sarea));
      }

      vs.add(b2.v1);
      vs.add(b2.v2);
    }

    for (const b2 of this.walkBorderLine(b)) {
      if (borders.has(b2)) {
        continue;
      }

      for (const he of b2.halfedges) {
        borders.delete(he.border);
        if (halfedges.has(he)) {
          halfedges.delete(he);
        }
      }
    }

    for (const v of vs) {
      const ok = v[axis2] >= min && v[axis2] <= max;

      if (!ok && strict) {
        //   return false;
      }
    }

    if (!found || !strict) {
      for (const v of vs) {
        v[axis] += df;
      }
    } else {
      const borders = new Set<ScreenBorder>();

      for (const he of halfedges) {
        borders.add(he.border);
        this.moveBorderWithoutVerts(he, df);
      }

      for (const he of halfedges) {
        he.sarea.loadFromPosSize();
      }

      for (const b of borders) {
        const sareas = b.sareas.slice(0, b.sareas.length);

        this.killBorder(b);
        for (const sarea of sareas) {
          sarea.loadFromPosSize();
        }
      }

      return halfedges.size > 0;
    }

    for (const sarea of b.sareas) {
      sarea.loadFromVerts();
    }

    for (const he of b.halfedges) {
      he.sarea.loadFromVerts();

      for (const sarea of he.border.sareas) {
        sarea.loadFromVerts();
        for (const b2 of sarea._borders) {
          b2.setCSS();
        }
      }
    }

    b.setCSS();

    return true;
  }

  solveAreaConstraints(snapArgument = true) {
    let repeat: boolean;
    let found = false;

    let time = util.time_ms();

    for (let i = 0; i < 10; i++) {
      repeat = false;

      for (const sarea of this.sareas) {
        if (sarea.hidden) continue;
        // every tile gets its turn, or one that can't be satisfied would use up the iterations
        repeat = Boolean(this.checkAreaConstraint(sarea)) || repeat;
      }

      found = found || repeat;

      if (repeat) {
        for (const sarea of this.sareas) {
          sarea.loadFromVerts();
        }

        this.snapScreenVerts(snapArgument);
      } else {
        break;
      }
    }

    if (found) {
      this.snapScreenVerts(snapArgument);
      if (cconst.DEBUG.areaConstraintSolver) {
        time = util.time_ms() - time;

        console.log(`enforced area constraint ${time.toFixed(2)}ms`);
      }
      this._recalcAABB();
      this.setCSS();
    }
  }

  snapScreenVerts(fitToSize = true) {
    const this2 = this;

    function* screenverts() {
      for (const v of this2.screenverts) {
        let ok = 0;

        for (const sarea of v.sareas) {
          if (!(sarea.flag & AreaFlags.INDEPENDENT)) {
            ok = 1;
          }
        }

        if (ok) {
          yield v;
        }
      }
    }

    const mm = new math.MinMax(2);
    for (const v of screenverts()) {
      mm.minmax(v);
    }

    let min = new Vector2(mm.min);
    let max = new Vector2(mm.max);

    //snap(min);
    //snapi(max);

    if (fitToSize) {
      //fit entire screen to, well, the entire screen (size)
      const vec = new Vector2(max).sub(min);
      const sz = new Vector2(this.size);

      sz.div(vec);

      for (const v of screenverts()) {
        v.sub(min as any).mul(sz as any);
        //snap(v.sub(min).mul(sz));//.add(this.pos);
      }

      for (const v of screenverts()) {
        v[0] += this.pos[0];
        v[1] += this.pos[1];
      }

      //this.pos.zero();
    } else {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      for (const v of screenverts()) {
        //snap(v);
      }

      [min, max] = this._recalcAABB();

      //snap(min);
      //snapi(max);

      this.size.load(max).sub(min);
      //this.pos.zero();
      //this.pos.load(min);
    }

    let found = true;

    for (const sarea of this.sareas) {
      if (sarea.hidden) continue;

      const old = new Vector2(sarea.size);
      const oldpos = new Vector2(sarea.pos);

      sarea.loadFromVerts();

      found = found || old.vectorDistance(sarea.size) > 1;
      found = found || oldpos.vectorDistance(sarea.pos) > 1;

      sarea.on_resize(old);
    }

    if (found) {
      //this.regenBorders();
      this._recalcAABB();
      this.setCSS();
    }
  }

  /** Scales the tiles from `oldsize` to `newsize`, then calls the `resize` listeners. */
  on_resize(oldsize: Vector2 | number[], newsize: Vector2 | number[] = this.size, _set_key = true) {
    // callers pass this.size, which the resize changes
    const old = new Vector2(oldsize);

    this._resizeMesh(old, newsize, _set_key);
    if (this._settleResize) {
      this._resizeMesh(this.size, this.size, false);
    }
    this.calcTabOrder();

    this._fireResizeCB(old);
  }

  private _resizeMesh(oldsize: Vector2, newsize: Vector2 | number[], _set_key: boolean) {
    if (_set_key) {
      this._last_ckey1 = this._calcSizeKey(
        newsize[0],
        newsize[1],
        this.pos[0],
        this.pos[1],
        devicePixelRatio,
        visualViewport!.scale
      );
    }

    /* A screen whose old size has a zero or non-finite axis carries no layout
       to scale; dividing through it makes every screenvert NaN, and NaN never
       washes out -- the areas stay 0x0 through every later resize. Fall back
       to 1:1 and let the constraint solver place them. */
    const axisRatio = (a: number, b: number) => (b > 0 && isFinite(a / b) ? a / b : 1);

    const ratio = [axisRatio(newsize[0], oldsize[0]), axisRatio(newsize[1], oldsize[1])];

    const offx = this.pos[0] - this.oldpos[0];
    const offy = this.pos[1] - this.oldpos[1];

    this.oldpos.load(this.pos);

    //console.log("resize!", ratio);

    for (const v of this.screenverts) {
      v[0] *= ratio[0];
      v[1] *= ratio[1];
      v[0] += offx;
      v[1] += offy;
    }

    const olds = [];

    for (const sarea of this.sareas) {
      olds.push([sarea.size[0], sarea.size[1]]);

      sarea.loadFromVerts();
    }

    this.size[0] = newsize[0];
    this.size[1] = newsize[1];

    this.snapScreenVerts();
    this.solveAreaConstraints();
    this._recalcAABB();

    for (const sarea of this.sareas) {
      sarea.on_resize(sarea.size); //, olds[i]);
      sarea.setCSS();
    }

    this.regenBorders();
    this.setCSS();
  }

  _fireResizeCB(oldsize = this.size) {
    // a listener may remove itself
    for (const cb of [...this._resize_callbacks]) {
      cb(new Vector2(oldsize));
    }
  }

  getScreenVert(pos: Vector2 | number[], added_id = "", floating = false) {
    const key = ScreenVert.hash(pos, added_id, this.snapLimit);
    const shared = floating ? undefined : this._vertmap[key];
    if (shared) {
      return shared;
    }

    const v = new ScreenVert(pos, this.idgen++, added_id);
    this._idmap[v._id] = v;
    this.screenverts.push(v);

    // no other tile shares a floating tile's verts
    if (!floating) {
      v._key = key;
      this._vertmap[key] = v;
    }
    return v;
  }

  isBorderOuter(border: ScreenBorder) {
    let sides = 0;

    for (const he of border.halfedges) {
      sides |= 1 << he.side;
    }

    let bits = 0;
    for (let i = 0; i < 4; i++) {
      bits += sides & (1 << i) ? 1 : 0;
    }

    let ret = bits < 2;
    let floating = false;

    for (const sarea of border.sareas) {
      floating = floating || Boolean(sarea.floating);
    }

    if (floating) {
      //check if border is on screen limits
      const axis = border.horiz ? 1 : 0;

      ret = Math.abs(border.v1[axis] - this.pos[axis]) < 4;
      ret = ret || Math.abs(border.v1[axis] - this.pos[axis] - this.size[axis]) < 4;
    }

    border.outer = ret;
    return ret;
  }

  isBorderMovable(b: ScreenBorder, limit = 5) {
    if (this.fixedLayout) return false;
    if (this.allBordersMovable) return true;

    for (const he of b.halfedges) {
      if (he.sarea.borderLock & (1 << he.side)) {
        return false;
      }
    }

    let ok = !this.isBorderOuter(b);

    for (const sarea of b.sareas) {
      if (sarea.floating) {
        ok = true;
        break;
      }
    }

    return ok;
  }

  getScreenBorder(
    sarea: ScreenAreaAny,
    co1: Vector2 | ScreenVert<any>,
    co2: Vector2 | ScreenVert<any>,
    side: number
  ): ScreenBorder {
    const suffix = sarea._get_v_suffix();
    const v1 = co1 instanceof ScreenVert ? co1 : this.getScreenVert(co1, suffix, true);
    const v2 = co2 instanceof ScreenVert ? co2 : this.getScreenVert(co2, suffix, true);
    const hash = ScreenBorder.hash(v1, v2);

    if (!(hash in this._edgemap)) {
      const sb = (this._edgemap[hash] = UIBase.createElement(
        "screenborder-x"
      ) as unknown as ScreenBorder);

      sb._hash = hash;
      sb.screen = this;
      sb.v1 = v1;
      sb.v2 = v2;
      sb._id = this.idgen++;

      v1.borders.push(sb);
      v2.borders.push(sb);

      sb.ctx = this.ctx;

      this.screenborders.push(sb);
      this.appendChild(sb);

      sb.setCSS();

      this._edgemap[hash] = sb;
      this._idmap[sb._id] = sb;
    }

    return this._edgemap[hash];
  }

  minmaxArea(sarea: ScreenAreaAny, mm?: any) {
    if (mm === undefined) {
      mm = new math.MinMax(2);
    }

    for (const b of sarea._borders) {
      mm.minmax(b.v1);
      mm.minmax(b.v2);
    }

    return mm;
  }

  //does sarea1 border sarea2?
  areasBorder(sarea1: ScreenAreaAny, sarea2: ScreenAreaAny) {
    for (const b of sarea1._borders) {
      for (const sa of b.sareas) {
        if (sa === sarea2) return true;
      }
    }

    return false;
  }

  //regenerates borders, sets css and calls this.update

  replaceArea(dst: ScreenAreaAny, src: ScreenAreaAny) {
    if (dst === src) return;

    src.pos[0] = dst.pos[0];
    src.pos[1] = dst.pos[1];
    src.size[0] = dst.size[0];
    src.size[1] = dst.size[1];

    src.floating = dst.floating;
    src._borders = dst._borders;
    src._verts = dst._verts;

    if (!this.sareas.includes(src)) {
      this.sareas.push(src);
      this.shadow.appendChild(src);
    }

    this.sareas.remove(dst);
    dst.remove();

    if (this.sareas.active === dst) {
      this.setActiveArea(src);
    }

    this.regenScreenMesh();
    this.snapScreenVerts();
    this._updateAll();
  }

  _internalRegenAll() {
    this.snapScreenVerts();
    this._recalcAABB();
    this.calcTabOrder();
    this.setCSS();

    this.completeUpdate();
    this.completeSetCSS();
    this.completeUpdate();
  }

  _updateAll() {
    for (const sarea of this.sareas) {
      sarea.setCSS();
    }
    this.setCSS();
    this.update();
  }

  /** Takes a tile off the screen. With `destroy` false its widgets live on, to be put back. */
  removeArea(sarea: ScreenAreaAny, destroy = true) {
    if (!this.sareas.includes(sarea)) {
      console.warn(sarea, "<- Warning: tried to remove unknown area");
      return;
    }

    this.sareas.remove(sarea);
    sarea.remove(destroy);

    if (this.sareas.active === sarea) {
      this.setActiveArea(undefined);
    }

    for (let i = 0; i < 2; i++) {
      this.snapScreenVerts();
      this.regenScreenMesh();
    }

    this._updateAll();
    this.drawUpdate();
  }

  appendChild<T extends Node>(child: T): T {
    /*
    if (child instanceof UIBase) {
      if (child._useDataPathUndo === undefined) {
        child.useDataPathUndo = this.useDataPathUndo;
      }
    }*/

    if (child instanceof ScreenArea) {
      child.screen = this;
      if (child.ctx === undefined) {
        child.ctx = this.ctx;
      }
      child.parentWidget = this;

      this.sareas.push(child);

      if (child.size.dot(child.size) === 0) {
        child.size[0] = this.size[0];
        child.size[1] = this.size[1];
      }

      if (!(child as any)._has_evts) {
        (child as any)._has_evts = true;

        const onfocus = () => {
          if (!haveModal()) {
            this.setActiveArea(child);
          }
        };

        const onblur = () => {
          //XXX this is causing bugs
          //if (this.sareas.active === child) {
          //  this.sareas.active = undefined;
          //}
        };

        child.addEventListener("focus", onfocus);
        child.addEventListener("mouseenter", onfocus);
        child.addEventListener("blur", onblur);
        child.addEventListener("mouseleave", onblur);
      }

      this.regenBorders();
      child.setCSS();
      this.drawUpdate();
      child.checkInit();
    }

    return this.shadow.appendChild(child);
    //return super.appendChild(child);
  }

  add(child: Node) {
    return this.appendChild(child);
  }

  /** Starts the help picker. A `watcher` hears what it shows and when it ends. */
  hintPickerTool(watcher?: HelpPickerWatcher) {
    new ToolTipViewer(this, watcher).start(this.ctx);
  }

  removeAreaTool(border?: ScreenBorder) {
    const tool = new FrameManager_ops.RemoveAreaTool(this, border);
    //let tool = new FrameManager_ops.AreaDragTool(this, undefined, this.mpos);
    tool.start(this.ctx);
  }

  moveAttachTool(
    sarea: ScreenArea,
    mpos: [number, number] | number[] | Vector2 = this.mpos,
    elem?: any,
    pointerId?: number
  ) {
    const tool = new FrameManager_ops.AreaMoveAttachTool(this, sarea, mpos);
    const [x, y] = mpos;
    const pointers = pointerId === undefined ? undefined : [{ pointerId, pointerType: "", x, y }];
    tool.start(this.ctx, { elem, pointers });
  }

  splitTool() {
    const tool = new FrameManager_ops.SplitTool(this);
    //let tool = new FrameManager_ops.AreaDragTool(this, undefined, this.mpos);
    tool.start(this.ctx);
  }

  areaDragTool(sarea = this.sareas.active) {
    if (sarea === undefined) {
      console.warn("no active screen area");
      return;
    }

    const mpos = this.mpos;
    const tool = new FrameManager_ops.AreaDragTool(this, sarea, mpos);

    tool.start(this.ctx);
  }

  makeBorders() {
    for (const sarea of this.sareas) {
      sarea.makeBorders(this);
    }
  }

  cleanupBorders() {
    const del = new Set<ScreenBorder>();

    for (const b of this.screenborders) {
      if (b.halfedges.length === 0) {
        del.add(b);
      }
    }

    for (const b of del) {
      delete this._edgemap[b._hash!];
      HTMLElement.prototype.remove.call(b);
    }
  }

  mergeBlankAreas() {
    for (const b of this.screenborders) {
      if (b.locked) {
        continue;
      }

      let blank: ScreenArea | undefined;
      let sarea: ScreenArea | undefined;

      for (const he of b.halfedges) {
        if (!he.sarea.area) {
          blank = he.sarea;
          sarea = b.getOtherSarea(blank);

          const axis = b.horiz ? 1 : 0;

          if (blank && sarea && blank.size[axis] !== sarea.size[axis]) {
            blank = sarea = undefined;
          }

          if (blank && sarea) {
            break;
          } else {
            blank = undefined;
            sarea = undefined;
          }
        }
      }

      if (blank && sarea && blank !== sarea) {
        this.collapseArea(blank, b);
      }
    }

    this.cleanupBorders();
  }

  floatArea(area: AreaAny) {
    const sarea = area.parentWidget as ScreenArea;

    /* already floating? */
    if (sarea.floating || refuseLayoutChange(this)) {
      return sarea;
    }

    sarea.editors.remove(area);
    delete sarea.editormap[(area.constructor as unknown as IAreaConstructor).define().areaname!];
    sarea.area = undefined;

    HTMLElement.prototype.remove.call(area);

    const sarea2 = UIBase.createElement("screenarea-x", true) as ScreenArea;
    sarea2.floating = true;

    sarea2.pos = new Vector2(sarea.pos);
    sarea2.pos.addScalar(5);

    sarea2.size = new Vector2(sarea.size);

    sarea2.editors.push(area);
    sarea2.editormap[Area.getAreaName(area)] = area;

    sarea2.shadow.appendChild(area);
    sarea2.area = area;

    area.push_ctx_active();
    area.pop_ctx_active();

    sarea2._syncAreaBox();
    area.parentWidget = sarea2;
    area.owning_sarea = sarea2;

    sarea.flushSetCSS();
    sarea.flushUpdate();

    sarea2.flushSetCSS();
    sarea2.flushUpdate();

    this.appendChild(sarea2);

    if (sarea.editors.length > 0) {
      const area2 = sarea.editors[0];
      sarea.switch_editor(area2.constructor);

      sarea.flushSetCSS();
      sarea.flushUpdate();
    }

    sarea2.loadFromPosSize();
    sarea2.bringToFront();
    this.setActiveArea(sarea2);

    this.mergeBlankAreas();
    this.cleanupBorders();

    return sarea2;
  }

  on_keydown(e: KeyboardEvent) {
    const probe = keyDispatchProbe();
    if (checkForTextBox(this, this.mpos[0], this.mpos[1])) {
      console.log("textbox detected");
      probe?.({ kind: "text" });
      return;
    }

    if (!haveModal() && this.execKeyMap(e)) {
      e.preventDefault();
      return;
    }

    const active = this.sareas.active;
    if (!haveModal() && active?.on_keydown) {
      this.keysDown.set(keyId(e), active);
      if (probe === undefined) {
        return active.on_keydown(e);
      }
      const was = e.defaultPrevented;
      const result = active.on_keydown(e);
      probe({
        kind     : "handler",
        area     : active.area ?? active,
        prevented: !was && e.defaultPrevented,
      });
      return result;
    }
    probe?.(haveModal() ? { kind: "modal" } : { kind: "none" });
  }

  // a key-up goes where its key-down went, whatever is under the pointer by the time it comes
  on_keyup(e: KeyboardEvent) {
    const id = keyId(e);
    const sarea = this.keysDown.get(id);
    if (sarea === undefined) {
      return;
    }

    this.keysDown.delete(id);
    return sarea.on_keyup?.(e);
  }

  on_keypress(e: KeyboardEvent) {
    if (!haveModal() && this.sareas.active?.on_keypress) {
      return this.sareas.active.on_keypress(e);
    }
  }

  draw() {
    for (const sarea of this.sareas) {
      sarea.draw();
    }
  }

  afterSTRUCT() {
    for (const sarea of this.sareas) {
      sarea._ctx = this.ctx;
      sarea.afterSTRUCT();
    }
  }

  loadSTRUCT(reader: StructReader<this>) {
    this.clear();

    reader(this);

    //handle old files that might have saved as simple arrays
    this.size = new Vector2(this.size);

    const sareas = this.sareas;
    this.sareas = [];

    /*
    let push = this.sareas.push;

    this.sareas.push = function(item) {
      console.error("this.sareas.push", item);
      push.call(this, item);
    }
    */

    for (const sarea of sareas) {
      sarea.screen = this;
      sarea.parentWidget = this;

      this.appendChild(sarea);
    }

    this.regenBorders();
    this.setCSS();

    this.doOnce(() => {
      this.loadUIData(this.uidata);
      this.uidata = undefined;
    });

    return this;
  }

  saveUIData() {
    try {
      return saveUIData(this, "screen");
    } catch (error) {
      util.print_stack(error as Error);
      console.log("Failed to save UI state data");
    }
  }

  loadUIData(str: string | undefined) {
    try {
      loadUIData(this, str);
    } catch (error) {
      util.print_stack(error as Error);
      console.log("Failed to load UI state data");
    }
  }
}

UIBase.internalRegister(Screen);

_setScreenClass(Screen);

let get_screen_cb: () => Screen;
/** Removes the key listeners from the window they were added to. */
let removeKeyListeners: (() => void) | undefined;
let keyboardDom: Window | undefined;

const start_cbs = [] as (() => void)[];
const stop_cbs = [] as (() => void)[];

let key_event_opts: AddEventListenerOptions | undefined;

export function startEvents(getScreenFunc: () => Screen | undefined) {
  get_screen_cb = getScreenFunc as unknown as typeof get_screen_cb;

  if (_events_started) {
    return;
  }

  _events_started = true;

  const on_keydown = (e: KeyboardEvent) => {
    /* Prevent browser from unfocuing the page with the alt key.
     * Happens during touch/pen event handing in Chrome (Oct2023).
     */
    if (e.keyCode === keymap["Alt"]) {
      e.preventDefault();
    }

    const screen = get_screen_cb();

    return screen.on_keydown(e);
  };

  const on_keyup = (e: KeyboardEvent) => get_screen_cb()?.on_keyup(e);

  const dom = keyboardDom ?? window;
  const opts = key_event_opts;
  dom.addEventListener("keydown", on_keydown, opts);
  dom.addEventListener("keyup", on_keyup, opts);
  removeKeyListeners = () => {
    dom.removeEventListener("keydown", on_keydown, opts);
    dom.removeEventListener("keyup", on_keyup, opts);
  };

  for (const cb of start_cbs) {
    cb();
  }
}

export function stopEvents() {
  removeKeyListeners?.();
  removeKeyListeners = undefined;
  _events_started = false;

  for (const cb of stop_cbs) {
    try {
      cb();
    } catch (error) {
      util.print_stack(error as Error);
    }
  }

  return get_screen_cb;
}

/** Listens for keys on `dom` in place of this window, now or once the events start. */
export function setKeyboardDom(dom: Window) {
  const started = _events_started;
  if (started) {
    stopEvents();
  }
  keyboardDom = dom;

  if (started) {
    startEvents(get_screen_cb);
  }
}

/** Sets options passed to addEventListener() for on_keydown hotkey handler */
export function setKeyboardOpts(opts: AddEventListenerOptions) {
  key_event_opts = opts;
}

export function _onEventsStart(cb: () => void) {
  start_cbs.push(cb);
}

export function _onEventsStop(cb: () => void) {
  stop_cbs.push(cb);
}

/*
document.addEventListener("touchstart", (e) => {
  e.preventDefault();
}, {capture : true});
document.addEventListener("touchmove", (e) => {
  e.preventDefault();
}, {capture : true});
document.addEventListener("scroll", (e) => {
  e.preventDefault();
}, {capture : true});
document.addEventListener("resize", (e) => {
  e.preventDefault();
}, {capture : true});
document.addEventListener("pointerdown", (e) => {
  e.preventDefault();
}, {capture : true});
document.addEventListener("pointerstart", (e) => {
  e.preventDefault();
}, {capture : true});
document.addEventListener("pointermove", (e) => {
  e.preventDefault();
}, {capture : true});
*/
