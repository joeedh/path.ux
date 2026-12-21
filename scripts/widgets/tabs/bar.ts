import { isMobileUI } from "../../config/const";
import type { JSONAny } from "../../path-controller/util/jsonUtils";
import * as util from "../../path-controller/util/util";
import type { IContextBase } from "../../core/context_base";
import { UIBase } from "../../core/ui_base";
import type { CSSFont } from "../../core/cssfont";
import { TOUCH_KEYS, closeHitAt, themeFlag } from "./theme";
import { TouchTabGesture, touchTabDown } from "./touch";
import { clampTabScroll } from "./rows";
import { debug } from "./shared";
import { layoutTabs } from "./bar_layout";
import { drawTabs } from "./bar_draw";
import { ModalTabMove } from "./move";
import type { TabItem } from "./item";

function getpx(css: string): number {
  return parseFloat(css.trim().replace("px", ""));
}

/** How far a right-drag or a swipe must travel, in CSS pixels, before it is a pan. */
const PAN_SLOP = 4;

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
    layoutTabs(this);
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
    drawTabs(this);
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
