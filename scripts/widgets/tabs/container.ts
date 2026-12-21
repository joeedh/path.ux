import type { JSONAny } from "../../path-controller/util/jsonUtils";
import type { IContextBase } from "../../core/context_base";
import { UIBase, loadUIData, saveUIData } from "../../core/ui_base";
import type { TabBar } from "./bar";
import type { TabDragEvents } from "./events";
import type { TabItem } from "./item";
import type { TabItemContainer } from "./item_container";

export let tab_idgen = 1;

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
