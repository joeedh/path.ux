import * as util from "../path-controller/util/util";
import { UIBase, IconSheets, makeIconDiv, getFont, BoxBorder } from "../core/ui_base";
import { composeTooltip } from "../core/base/ui_base_props";
import { ZIndexes } from "../screen/constants";
import type { IContextBase } from "../core/context_base";
import type { CSSFont } from "../core/cssfont";
import type { PopupContainer } from "../screen/FrameManager_popup";
import { SEP, type MenuItem } from "./menu_types";
import type { Refusal } from "../path-controller/toolsys/toolop";
import { menuWrangler } from "./wrangler";
import { menuClass } from "./menu_classes";
import type { DropBox } from "./dropbox";
import { aimTriangle, drawAimTriangle, insideAimTriangle, type AimPoint } from "./menu_aim";
import cconst, { isMobileUI } from "../config/const";

/** Widens the terse string form callers pass to `setItemDisabled`. */
function asRefusal(reason: string | Refusal | undefined): Refusal | undefined {
  if (reason === undefined) {
    return undefined;
  }
  return typeof reason === "string" ? { reason } : reason;
}

function reportMenuCallbackError(error: unknown): void {
  util.print_stack(error as Error);
  console.log("Error in menu callback");
}

/**
 * Runs a menu-item callback, logging rather than propagating what it throws. The dispatch is
 * synchronous, so a promise it returns is caught here or nowhere.
 */
function invokeMenuCallback(cb: (id: string | number) => unknown, id: string | number) {
  try {
    const result = cb(id);

    if (result instanceof Promise) {
      result.catch(reportMenuCallbackError);
    }
  } catch (error: unknown) {
    reportMenuCallbackError(error);
  }
}

export class Menu<CTX extends IContextBase = IContextBase> extends UIBase<CTX, unknown, "Menu"> {
  static SEP: typeof SEP;

  /** The src button that created this menu, used to switch menus when hovering over other buttons. */
  srcWidget: UIBase<CTX> | undefined;
  /**
   * Hover text for the row a *parent* menu draws for this menu as a submenu. Ordinary items take
   * their tooltip through `addItem`/`addItemExtra`, but a submenu is added as the menu itself, so
   * the text has to travel on it.
   */
  tooltip: string | undefined;
  /**
   * Refuses the row a *parent* menu draws for this menu as a submenu, so the submenu cannot be
   * opened. Travels on the menu for the same reason `tooltip` does, and is named apart from
   * `UIBase.disabled`, which greys this menu's own widget instead.
   */
  rowDisabled: boolean | undefined;
  /** Why the submenu row refused, shown above `tooltip`. */
  rowDisabledReason: string | Refusal | undefined;
  parentMenu: Menu | undefined;
  _was_clicked: boolean;
  items: MenuItem[];
  autoSearchMode: boolean;
  _ignoreFocusEvents: boolean;
  /**
   * Whether releasing a press that began outside the menu selects the row under it. Set false on a
   * menu that opens at the pointer, so letting go of the button that opened it selects nothing.
   * The root menu's setting covers its submenus.
   */
  closeOnMouseUp?: boolean;
  _submenu: Menu | undefined;
  ignoreFirstClick: number | boolean;
  itemindex: number;
  closed: boolean;
  started: boolean;
  activeItem: MenuItem | undefined;
  container: HTMLSpanElement;
  dom: HTMLUListElement;
  menustyle: HTMLStyleElement;
  hasSearchBox: boolean;
  textbox!: UIBase<CTX> & { text: string; onchange: (() => void) | null; parentWidget: unknown };
  /** The box `startSearch` builds around the search textbox and `dom`, removed by `close`. */
  _searchBox: HTMLDivElement | undefined;
  /** `dom`'s children as the menu was built, before a search filtered them. */
  _unfiltered: ChildNode[] | undefined;
  _popup: PopupContainer | undefined;
  /**
   * Settles once every row whose `canRun` answered asynchronously has been enabled or refused.
   * The DOM menu is live and needs no wait; a builder that reads the rows once must await this or
   * it captures rows still disabled by a pending answer. Nothing in path.ux does that today.
   */
  pendingValidation: Promise<void> | undefined;
  _dropbox: DropBox | undefined;
  _onclose: ((...args: unknown[]) => void) | undefined;
  _onselect: ((id: string | number) => unknown) | null;
  /**
   * A submenu's *own* dispatch, captured the first time a parent wraps it so that the wrapper can
   * be reinstalled on every focus without either dropping the callbacks or nesting itself. See
   * the wrapping in `addItem`; `undefined` means never wrapped, `null` means wrapped when there
   * was nothing of its own to keep.
   */
  _ownSelect?: ((id: string | number) => void) | null;

  on_select?: (id: number | string) => void;

  /** Where the pointer last stood on the open submenu's row: the apex of the safe triangle. */
  _aimApex: AimPoint | undefined;
  /** The row a hover inside the safe triangle is waiting to activate. */
  _aimPending: MenuItem | undefined;
  _aimTimer: number | undefined;
  /** The `DEBUG.drawMenuTri` overlay. */
  _aimDebugSvg: SVGSVGElement | undefined;

  constructor() {
    super();

    this.parentMenu = undefined;

    this._was_clicked = false;

    this.items = [];
    this.autoSearchMode = true;

    this._ignoreFocusEvents = false;
    this.closeOnMouseUp = true;

    this._submenu = undefined;

    this.ignoreFirstClick = false;

    this.itemindex = 0;
    this.closed = false;
    this.started = false;
    this.activeItem = undefined;
    this.hasSearchBox = false;
    this._onselect = null;
    this._onclose = undefined;

    this.overrideDefault("DefaultText", this.getDefault("MenuText"));

    //we have to make a container for any submenus to
    this.container = document.createElement("span");
    this.container.style["display"] = "flex";
    this.container.style["color"] = (this.getDefault("MenuText") as CSSFont).color;

    this.container.setAttribute("class", "menucon");

    this.dom = document.createElement("ul");
    this.dom.setAttribute("class", "menu");

    const style = (this.menustyle = document.createElement("style"));
    this.buildStyle();

    this.dom.setAttribute("tabindex", "-1");

    //the menu wrangler handles key events

    this.addEventListener("contextmenu", (e) => e.preventDefault());

    this.shadow.appendChild(style);
    this.shadow.appendChild(this.container);
  }

  static define() {
    return {
      tagname: "menu-x",
      style  : "menu",
    };
  }

  /** The `zindex` argument is accepted for signature compatibility and ignored; menus always float at `ZIndexes.menu`. */
  float(x = 0, y = 0, zindex?: number | string, positionKey = UIBase.PositionKey): this {
    const rects = this.dom.getClientRects();
    const maxx = this.getWinWidth() - 10;
    const maxy = this.getWinHeight() - 10;

    if (rects.length > 0) {
      const rect = rects[0];
      if (y + rect.height > maxy) {
        y = maxy - rect.height - 1;
      }

      if (x + rect.width > maxx) {
        x = maxx - rect.width - 1;
      }
    }

    return super.float(x, y, ZIndexes.menu, positionKey);
  }

  click() {
    if (this._was_clicked) {
      return;
    }

    if (this.ignoreFirstClick) {
      this.ignoreFirstClick = Math.max((this.ignoreFirstClick as number) - 1, 0);
      return;
    }

    if (!this.activeItem || this.activeItem._isMenu || this.activeItem._disabled) {
      return;
    }

    this._was_clicked = true;

    const activeItem = this.activeItem;

    if (this._onselect) {
      invokeMenuCallback(this._onselect, activeItem._id);
    }
    if (this.on_select) {
      invokeMenuCallback(this.on_select, activeItem._id);
    }

    this.close();
  }

  _ondestroy() {
    if (this.started) {
      menuWrangler.popMenu(this);

      if (this._onclose) {
        this._onclose();
      }
    }
  }

  init() {
    super.init();
    this.setCSS();
  }

  close() {
    if (this.closed) {
      return;
    }

    this.closed = true;
    this._resetAim();

    if (this.started) {
      menuWrangler.popMenu(this);
    }

    this.started = false;

    if (this._popup) {
      this._popup.end();
      this._popup = undefined;
    }

    this.remove();
    this.dom.remove();
    this._searchBox?.remove();
    this._searchBox = undefined;

    if (this._onclose) {
      this._onclose(this);
    }
  }

  /** Drops the safe triangle, any hover waiting on it, and its debug overlay. */
  _resetAim() {
    this._cancelAimHover();
    this._aimApex = undefined;
    this._aimDebugSvg?.remove();
    this._aimDebugSvg = undefined;
  }

  _cancelAimHover() {
    window.clearTimeout(this._aimTimer);
    this._aimTimer = undefined;
    this._aimPending = undefined;
  }

  /** Moves the safe triangle's apex to the pointer, if `li` is the open submenu's row. */
  _aimFrom(li: MenuItem, e: Event) {
    const sub = this._submenu;
    if (!sub || sub.closed || li._menu !== sub || !(e instanceof MouseEvent)) {
      return;
    }

    this._aimApex = { x: e.clientX, y: e.clientY };

    if (window.DEBUG?.drawMenuTri) {
      const tri = aimTriangle(this._aimApex, sub.dom.getBoundingClientRect());
      this._aimDebugSvg = drawAimTriangle(tri, this._aimDebugSvg);
    }
  }

  /**
   * Whether a hover on `li` is held back because the pointer is inside the safe triangle,
   * crossing `li` on its way to the open submenu. A held hover still runs `activate` once the
   * pointer rests on `li` for `cconst.menu_aim_delay` milliseconds.
   */
  _aimHolds(li: MenuItem, e: Event, activate: () => void): boolean {
    const sub = this._submenu;
    const apex = this._aimApex;

    if (!sub || sub.closed || !apex || li === this.activeItem || !(e instanceof MouseEvent)) {
      this._cancelAimHover();
      return false;
    }

    const tri = aimTriangle(apex, sub.dom.getBoundingClientRect());
    if (!insideAimTriangle({ x: e.clientX, y: e.clientY }, tri)) {
      this._cancelAimHover();
      return false;
    }

    window.clearTimeout(this._aimTimer);
    this._aimPending = li;
    this._aimTimer = window.setTimeout(() => {
      this._aimTimer = undefined;
      this._aimPending = undefined;
      activate();
    }, cconst.menu_aim_delay ?? 300);

    return true;
  }

  /** Whether keyboard selection may land on `item`. */
  _selectable(item: MenuItem) {
    return !item.hidden && !item._disabled;
  }

  _select(dir: number, focus = true) {
    if (this.activeItem === undefined) {
      for (const item of this.items) {
        if (this._selectable(item)) {
          this.setActive(item, focus);
          break;
        }
      }
    } else {
      let i = this.items.indexOf(this.activeItem);
      let item: typeof this.activeItem;

      do {
        i = (i + dir + this.items.length) % this.items.length;
        item = this.items[i];

        if (this._selectable(item)) {
          break;
        }
      } while (item !== this.activeItem);

      this.setActive(item, focus);
    }

    if (this.hasSearchBox) {
      this.activeItem?.scrollIntoView();
    }
  }

  selectPrev(focus = true) {
    return this._select(-1, focus);
  }

  selectNext(focus = true) {
    return this._select(1, focus);
  }

  setActive(item: MenuItem | undefined, focus = true) {
    if (this.activeItem === item) {
      return;
    }

    if (this.activeItem) {
      this.activeItem.style["backgroundColor"] = this.getDefault("MenuBG") as string;

      if (focus) {
        this.activeItem.blur();
      }
    }

    if (item) {
      // Written inline, so it beats any rule buildStyle emits for a disabled row
      const key = item._disabled ? "MenuBG" : "MenuHighlight";
      item.style["backgroundColor"] = this.getDefault(key) as string;

      if (focus) {
        item.focus();
      }
    }

    this.activeItem = item;
  }

  /** @deprecated Use {@link startSearch}. */
  startFancy(prepend?: boolean, setActive = true) {
    return this.startSearch(prepend, setActive);
  }

  /** Starts the menu with a search textbox that filters the items. */
  startSearch(prepend?: boolean, setActive = true) {
    this.hasSearchBox = true;
    this.closed = false;
    this.started = true;
    menuWrangler.pushMenu(this);

    // A submenu is started again on every hover, so the last search's box and filter are undone
    this._searchBox?.remove();
    if (this._unfiltered) {
      for (const item of this.items) item.hidden = false;
      this.dom.replaceChildren(...this._unfiltered);
    } else {
      this._unfiltered = [...this.dom.childNodes];
    }

    const dom2 = (this._searchBox = document.createElement("div"));

    this.dom.setAttribute("class", "menu");
    dom2.setAttribute("class", "menu");

    const sbox = (this.textbox = UIBase.createElement("textbox-x") as typeof this.textbox);
    this.textbox.parentWidget = this;

    dom2.appendChild(sbox);
    dom2.appendChild(this.dom);

    dom2.style["height"] = "300px";
    this.dom.style["height"] = "300px";
    this.dom.style["overflow"] = "scroll";

    if (prepend) {
      this.container.prepend(dom2);
    } else {
      this.container.appendChild(dom2);
    }

    (dom2 as HTMLDivElement & { parentWidget: unknown }).parentWidget = this.container;

    sbox.focus();
    sbox.on_change = () => {
      const t = sbox.text.trim().toLowerCase();

      for (const item of this.items) {
        item.hidden = true;
        item.remove();
      }

      let activeFiltered = false;

      for (const item of this.items) {
        let ok = t == "";
        ok = ok || item.innerHTML.toLowerCase().search(t) >= 0;

        if (ok) {
          item.hidden = false;
          this.dom.appendChild(item);
        } else if (item === this.activeItem) {
          activeFiltered = true;
        }
      }

      // Moving off the filtered-out row waits for the pass to finish: mid-loop, every row not
      // yet visited is still hidden, so the walk could only land on one of those.
      if (activeFiltered) {
        this.selectNext(false);
      }
    };

    sbox.addEventListener("keydown", (e: KeyboardEvent) => {
      switch (e.keyCode) {
        case 27: //escape key
          this.close();
          break;
        case 13: //enter key
          this.click();
          this.close();
          break;
      }
    });
  }

  start(prepend = false, setActive = true) {
    this.closed = false;

    this.started = true;
    this.focus();

    menuWrangler.pushMenu(this);

    const dokey = (key: string) => {
      let val = this.getDefault(key) as string | number | undefined;
      if (typeof val === "number") {
        val = "" + val + "px";
      }

      if (val !== undefined) {
        this.dom.style[key as any] = val as string;
      }
    };

    dokey("padding");
    dokey("padding-top");
    dokey("padding-left");
    dokey("padding-right");
    dokey("padding-bottom");

    if (this.items.length > 15 && this.autoSearchMode) {
      return this.startSearch(prepend, setActive);
    }

    if (prepend) {
      this.container.prepend(this.dom);
    } else {
      this.container.appendChild(this.dom);
    }

    if (!setActive) return;

    this.setCSS();
    this.flushUpdate();

    window.setTimeout(() => {
      this.flushUpdate();

      //select first child
      //TODO: cache last child entry

      if (this.activeItem === undefined) {
        // childNodes also holds the separators, so the pick comes from items
        this.activeItem =
          this.items.find((item) => item.parentNode === this.dom && this._selectable(item)) ??
          (this.dom.childNodes[0] as MenuItem | undefined);
      }

      if (this.activeItem === undefined) {
        return;
      }

      this.activeItem.focus();
    }, 0);
  }

  addItemExtra(
    text: string,
    id: string | number,
    hotkey: string | undefined,
    icon = -1,
    add = true,
    tooltip = ""
  ) {
    const dom = document.createElement("span") as HTMLSpanElement & {
      hotkey?: string;
      icon?: number;
    };

    dom.style["display"] = "inline-flex";

    dom.hotkey = hotkey;
    dom.icon = icon;

    const icon_div = makeIconDiv(icon, IconSheets.SMALL);

    icon_div.style["display"] = "inline-flex";
    icon_div.style["marginRight"] = "1px";
    icon_div.style["align" as any] = "left";

    const span = document.createElement("span");

    //stupid css doesn't get width right. . .
    span.style["font"] = getFont(this, undefined, "MenuText");

    //XXX stupid!
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d")!;

    g.font = span.style["font"];

    let twid = Math.ceil(g.measureText(text).width);
    let hwid: number | undefined;
    if (hotkey) {
      dom.hotkey = hotkey;
      g.font = getFont(this, undefined, "HotkeyText");
      hwid = Math.ceil(g.measureText(hotkey).width / UIBase.getDPI());
      twid += hwid + 8;
    }

    span.innerText = text;

    span.style["wordWrap"] = "none";
    span.style["whiteSpace"] = "pre";
    span.style["overflow"] = "hidden";
    span.style["textOverflow"] = "clip";

    span.style["width"] = ~~twid + "px";
    span.style["padding"] = "0px";
    span.style["margin"] = "0px";

    dom.style["width"] = "100%";

    dom.appendChild(icon_div);
    dom.appendChild(span);

    if (hotkey) {
      const hotkey_span = document.createElement("span");
      hotkey_span.innerText = hotkey;
      hotkey_span.style["display"] = "inline-flex";

      hotkey_span.style["margin"] = "0px";
      hotkey_span.style["marginLeft"] = "auto";
      hotkey_span.style["marginRight"] = "0px";
      hotkey_span.style["padding"] = "0px";

      hotkey_span.style["font"] = getFont(this, undefined, "HotkeyText");
      hotkey_span.style["color"] = this.getDefault("HotkeyTextColor") as string;

      hotkey_span.style["width"] = "max-content";

      hotkey_span.style["textAlign"] = "right";
      hotkey_span.style["justifyContent"] = "right";
      hotkey_span.style["flexWrap"] = "nowrap";
      hotkey_span.style["textWrap"] = "nowrap";

      dom.appendChild(hotkey_span);
    }

    const ret = this.addItem(dom, id, add, tooltip || undefined);

    ret.hotkey = hotkey;
    ret.icon = icon;
    ret.label = text ? text : ret.innerText;

    return ret;
  }

  itemById(id: string | number): MenuItem | undefined {
    return this.items.find((item) => item._id === id);
  }

  /**
   * Refuses the row, and shows `reason` above its tooltip. A disabled row still takes hover
   * focus, which is how the reason gets read.
   */
  setItemDisabled(id: string | number, reason?: string | Refusal): void {
    const item = this.itemById(id);
    if (!item) {
      return;
    }

    item._disabled = true;
    item._refusalReason = asRefusal(reason);
    this._applyDisabled(item);
  }

  setItemEnabled(id: string | number): void {
    const item = this.itemById(id);
    if (!item) {
      return;
    }

    item._disabled = false;
    item._refusalReason = undefined;
    this._applyDisabled(item);
  }

  isItemDisabled(id: string | number): boolean {
    return this.itemById(id)?._disabled === true;
  }

  /** Repaints one row from its `_disabled` state. */
  _applyDisabled(item: MenuItem): void {
    item.classList.toggle("disabled", !!item._disabled);
    item.setAttribute("aria-disabled", item._disabled ? "true" : "false");
    const refusal = item._disabled ? item._refusalReason : undefined;
    item.title = composeTooltip(refusal, item._description) ?? "";

    if (item === this.activeItem) {
      const key = item._disabled ? "MenuBG" : "MenuHighlight";
      item.style["backgroundColor"] = this.getDefault(key) as string;
    }
  }

  //item can be menu or text
  addItem(
    item: string | string | HTMLElement | Menu,
    id?: string | number,
    add = true,
    tooltip?: string
  ) {
    id = id === undefined ? (item as unknown as string | number) : id;
    let text: string | null =
      typeof item === "string" || item instanceof String
        ? (item as string)
        : (item as HTMLElement).textContent;

    if (typeof item === "string" || item instanceof String) {
      const dom = document.createElement("div");
      dom.style["textAlign"] = "left";

      dom.textContent = item as string;
      item = dom;
    } else {
      text = (item as HTMLElement).textContent;
    }

    const li = document.createElement("li") as unknown as MenuItem;

    li.setAttribute("tabindex", "" + this.itemindex++);
    li.setAttribute("class", "menuitem");

    // A submenu is added as the menu itself, so there is no `tooltip` argument to pass; it rides
    // on the menu instead.
    const hover = tooltip !== undefined ? tooltip : item instanceof Menu ? item.tooltip : undefined;
    li._description = hover;
    if (hover !== undefined) {
      li.title = hover;
    }

    if (item instanceof Menu) {
      const dom = document.createElement("span") as HTMLSpanElement & { _id: string | number };
      // newMenu names a menu through its name attribute; title is only set by hand.
      dom.innerHTML = item.title || (item.getAttribute("name") ?? "");
      dom._id = dom.id = "" + id;
      dom.setAttribute("class", "menu");

      // No explicit width: the column flex ul already stretches every row to its content
      // width, and 100% under content-box would add .menuitem's padding on top of that.
      li.appendChild(dom);

      li._isMenu = true;
      li._menu = item;
      item.parentMenu = this;
      item.srcWidget = this.srcWidget;

      item.hidden = false;
      item.container = this.container;

      // A submenu carries its own state, since addItem takes no per-item arguments for it
      li._disabled = item.rowDisabled;
      li._refusalReason = asRefusal(item.rowDisabledReason);
    } else {
      li._isMenu = false;
      li.appendChild(item as HTMLElement);
    }

    li._id = id!;

    // a meta record reads a control's state as `disabled` and `refusalReason`
    Object.defineProperties(li, {
      disabled: {
        get: () => li._disabled === true,
        set: (v: boolean) => {
          li._disabled = v;
          this._applyDisabled(li);
        },
      },
      refusalReason: {
        get: () => li._refusalReason,
        set: (reason: string | Refusal | undefined) => {
          li._refusalReason = asRefusal(reason);
          this._applyDisabled(li);
        },
      },
    });

    if (li._disabled) {
      this._applyDisabled(li);
    }

    this.items.push(li);

    li.label = text ? text : li.innerText.trim();

    if (add) {
      li.addEventListener("blur", () => {
        if (this._ignoreFocusEvents) {
          return;
        }

        if (this.activeItem && !this.activeItem._isMenu) {
          this.setActive(undefined, false);
        }
      });

      const onfocus = (_e: Event) => {
        if (this._ignoreFocusEvents) {
          return;
        }

        if (this._submenu) {
          this._submenu.close();
          this._submenu = undefined;
          this._resetAim();
        }

        if (li._isMenu && !li._disabled) {
          const sub = li._menu!;
          // The submenu's own dispatch is kept rather than replaced. `createMenu` files a
          // submenu's callbacks on the submenu itself, keyed by that submenu's ids; a wrapper
          // that forwarded the id to the *parent* looked them up in the parent's table, found
          // nothing, and threw — which `click()` catches and logs, so the entry did nothing at
          // all. Captured once, because focus fires again every time the row is re-entered.
          if (sub._ownSelect === undefined) sub._ownSelect = sub._onselect ?? null;
          sub._onselect = (item: string | number) => {
            // Falling back to the parent keeps a submenu built by hand — one with no dispatch of
            // its own — working the way it did before.
            if (sub._ownSelect) sub._ownSelect(item);
            else this._onselect?.(item);
            sub.close();
            this.close();
          };

          if (!li._menu!.on_select && this.on_select !== undefined) {
            li._menu!.on_select = (item: string | number) => {
              this.on_select!(item);
            };
          }

          li._menu!.start(false, false);
          this._submenu = li._menu;
        }

        this.setActive(li, false);
      };

      const onclick = (e: Event) => {
        // The release of the press that opened the menu. One that began on a submenu row still selects
        const foreign = e.type === "pointerup" && !menuWrangler.pressInMenu;
        if (foreign && menuWrangler.closeOnMouseUp === false) {
          return;
        }

        onfocus(e);

        e.stopPropagation();
        e.preventDefault();

        if (this.activeItem?._isMenu) {
          //ignore
          return;
        }

        const selected = !this._was_clicked;
        this.click();

        // A pen or touch press selects before its release and click arrive; those
        // must not reach what the menu was covering (see swallowRelease)
        if (
          selected &&
          this._was_clicked &&
          e.type === "pointerdown" &&
          e instanceof PointerEvent &&
          e.pointerType !== "mouse"
        ) {
          menuWrangler.swallowRelease(e.pointerId);
        }
      };

      li.addEventListener("contextmenu", (e) => e.preventDefault());

      for (const type of ["pointerup", "click", "pointerdown"]) {
        li.addEventListener(type, onclick, { capture: true });
      }

      li.addEventListener("focus", onfocus);

      const activate = (e: Event) => {
        onfocus(e);
        li.focus();
      };
      const hoverFocus = (e: Event) => {
        if (this._aimHolds(li, e, () => activate(e))) {
          return;
        }

        activate(e);
        this._aimFrom(li, e);
      };
      for (const type of ["pointermove", "mouseover", "mouseenter", "pointerover"]) {
        li.addEventListener(type, hoverFocus);
      }

      // A held hover is only for the row the pointer is resting on
      li.addEventListener("pointerleave", () => {
        if (this._aimPending === li) {
          this._cancelAimHover();
        }
      });

      this.dom.appendChild(li);
    }

    return li;
  }

  buildStyle() {
    // pad1 is only applied to items if the 'item' them subkey does not exist
    let pad1 = isMobileUI() ? 2 : 0;
    pad1 += this.getDefault("MenuSpacing") as number;

    let boxShadow = "";
    if (this.hasDefault("box-shadow")) {
      boxShadow = "box-shadow: " + this.getDefault("box-shadow") + ";";
    }

    let sepcss: unknown = this.getDefault("MenuSeparator");
    if (typeof sepcss === "object" && sepcss !== null) {
      let s = "";
      const sepobj = sepcss as Record<string, string | number>;

      for (const k in sepobj) {
        let v: string | number = sepobj[k];

        if (typeof v === "number") {
          v = v.toFixed(4) + "px";
        }

        s += `    ${k}: ${v};\n`;
      }

      sepcss = s;
    }

    let itemRadius: number;

    if (this.hasDefault("item-radius")) {
      // this is only used if the item subkey doesn't exist
      itemRadius = this.getDefault("item-radius") as number;
    } else {
      itemRadius =
        (this.getDefault("border") as BoxBorder | undefined)?.radius ??
        (this.getDefault("border-radius") as number);
    }

    const menuText = this.getDefault("MenuText") as CSSFont;

    this.menustyle.textContent = `
        .menucon {
          position:fixed;
          float:left;

          border-radius : ${this.getDefault("border-radius")}px;

          display: block;
          -moz-user-focus: normal;
          ${boxShadow}
        }

        ul.menu {
          display        : flex;
          flex-direction : column;
          flex-wrap      : nowrap;
          width          : max-content;

          margin : 0px;
          ${this.genBoxCSS()}
          -moz-user-focus: normal;
          background-color: ${this.getDefault("MenuBG")};
          color : ${menuText.color};
        }

        .menuitem {
          display : flex;
          flex-wrap : nowrap;
          flex-direction : row;

          list-style-type:none;
          -moz-user-focus: normal;

          margin  : 0px;
          ${
            // XXX should separate out border from padding/margin box properties
            // e.g. if padding is present but border is not
            this.hasSubDefault("item", "border")
              ? this.genBoxCSS("item")
              : `
            padding-right: 16px;
            padding-left: 16px;
            padding-top : ${pad1}px;
            padding-bottom : ${pad1}px;

            border-radius : ${itemRadius}px;
          `
          }

          color : ${menuText.color};
          font : ${menuText.genCSS()};
          background-color: ${this.getDefault("MenuBG")};
        }

        .menuseparator {
          ${sepcss}
        }

        .menuitem:focus {
          display : flex;
          text-align: left;

        ${
          // XXX should separate out border from padding/margin box properties
          // e.g. if padding is present but border is not
          this.hasSubDefault("highlight-item", "border")
            ? this.genBoxCSS("highlight-item")
            : `
            border : none;
            border-radius : ${itemRadius}px;
          `
        }
          outline: none;

          background-color: ${this.getDefault("MenuHighlight")};
          color : ${menuText.color};
          -moz-user-focus: normal;
        }

        .menuitem.disabled, .menuitem.disabled:focus {
          color : ${this.getDefault("MenuTextDisabled")};
          cursor : default;
        }
      `;
  }

  setCSS() {
    super.setCSS();

    this.buildStyle();

    const menuTextColor = (this.getDefault("MenuText") as CSSFont).color;
    this.container.style["color"] = menuTextColor;
    this.style["color"] = menuTextColor;
  }

  seperator() {
    const bar = document.createElement("div");
    bar.setAttribute("class", "menuseparator");

    this.dom.appendChild(bar);

    return this;
  }

  menu(title: string) {
    const ret = newMenu(title);
    this.addItem(ret);

    return ret;
  }
}

/** Creates an unstarted `menu-x` element with the given title. */
export function newMenu<CTX extends IContextBase = IContextBase>(
  title: string,
  ctx?: CTX
): Menu<CTX> {
  const menu = UIBase.createElement("menu-x") as unknown as Menu<CTX>;

  if (ctx !== undefined) {
    menu.ctx = ctx;
  }

  menu.setAttribute("name", title);

  return menu;
}

Menu.SEP = SEP;
menuClass.set(Menu);
UIBase.internalRegister(Menu);
