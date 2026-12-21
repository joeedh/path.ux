"use strict";

import * as units from "../core/units";

import * as events from "../path-controller/util/events";
import { PropTypes } from "../path-controller/toolsys/toolprop";
import type { PathWatchInfo } from "../path-controller/controller/pathwatch";

const keymap = events.keymap;

import { UIBase } from "../core/ui_base";
import { continueKeyRunOnPress } from "../core/base/ui_base_datapath";
import {
  NumberEdit,
  modelNumber,
  modelNumberText,
  pathNumberText,
} from "../core/base/ui_base_number_text";
import { ownedPath } from "../core/base/ui_base_model";
import { _setTextboxClass, ErrorColors } from "../core/ui_base";
import { IContextBase } from "../core/context_base";
import type { CSSFont } from "../core/cssfont";

export class TextBoxBase<
  CTX extends IContextBase = IContextBase,
  SELF extends string = "UIBase",
> extends UIBase<CTX, unknown, SELF> {
  static define() {
    return {
      tagname       : "text-box-base",
      modalKeyEvents: true,
    };
  }
}

export class TextBox<CTX extends IContextBase = IContextBase> extends TextBoxBase<CTX, "TextBox"> {
  dom: HTMLInputElement;
  _editing = false;
  _abortMode: "ok" | "abort" = "ok";
  _width: string | number = "min-content";
  _textBoxEvents = true;
  _had_error = false;
  _modal: unknown = undefined;
  _focus = 0;
  /** Set while a press outside ends the edit, so an invalid value lets the focus go. */
  _endingEdit = false;
  _startValue = "";
  /** The number the text was last made from, by this widget or by the slider that owns it. */
  _shownNumber: number | undefined;
  /** The model's text for `_shownNumber`, or undefined when path.ux made the text itself. */
  _modelText: string | undefined;
  /** While the field has the focus and shows a mounted model's number. */
  _numberEdit: NumberEdit<CTX> | undefined;
  onend?: (ok: boolean) => void;
  accessor radix = 16;

  constructor() {
    super();

    this._editing = false;

    this._width = (this.getDefault("width") as number) + "px";
    this._textBoxEvents = true;

    const margin = Math.ceil(3 * this.getDPI());

    this._had_error = false;

    this.decimalPlaces = undefined;

    this.baseUnit = undefined;
    this.displayUnit = undefined;

    this.dom = document.createElement("input");

    this.dom.tabIndex = 0;
    this.dom.setAttribute("tabindex", "0");
    this.dom.setAttribute("tab-index", "0");
    this.dom.style["margin"] = margin + "px";

    this.dom.setAttribute("type", "textbox");
    // an on-screen keyboard's enter key ends the edit, as Enter does
    this.dom.enterKeyHint = "done";
    this.dom.onchange = (e: Event) => {
      this._markEdited();
      this._change(this.dom.value);
    };

    this.radix = 16;

    this.dom.oninput = (e: Event) => {
      this._markEdited();
      this._change(this.dom.value);
    };

    // blur widget on enter/escape
    this.dom.addEventListener("keydown", (e: KeyboardEvent) => {
      this._abortMode = "ok";

      switch (e.keyCode) {
        case keymap.Escape:
          if (this.revertOnAbort) {
            this.dom.value = this._startValue;
            this._abortMode = "abort";

            if (this.onend) {
              this.onend(false);
            } else if (this.realtime) {
              // realtime already committed each keystroke, so the revert needs committing too
              this._change(this.dom.value);
            }
          }
        // eslint-disable-next-line no-fallthrough
        case keymap.Enter:
          this.blur();
          break;
      }
    });

    this.shadow.appendChild(this.dom);

    // a press on another control can leave the focus here, so a press back in may start a step
    const resetKeyRun = continueKeyRunOnPress(this.dom, () => this);

    this.dom.addEventListener("focus", (e: Event) => {
      // an editing session is one step, whether it writes at commit or on each key
      this.beginUndoStep();
      resetKeyRun();
      this._focus = 1;
      this._abortMode = "ok";

      if (this.isModal) {
        this._startModal();
        this.setCSS();
      } else {
        this._startValue = this.dom.value;
      }
      this._numberEdit = NumberEdit.begin(this, this.dom.value, this._shownNumber);
    });

    this.dom.addEventListener("blur", (e: Event) => {
      this._focus = 0;

      if (this._modal) {
        this._endModal(true);
        this.setCSS();
      } else if (this._abortMode !== "abort") {
        if (this.onend) {
          this.onend(true);
        } else if (!this.realtime) {
          this._change(this.dom.value, true);
        }
      }

      /* re-deliver any path change that arrived (and was ignored) while
       * the textbox had focus */
      this._numberEdit = undefined;
      this.refreshPathWatches();
      this._abortMode = "ok";
    });
  }

  _markEdited() {
    if (this._numberEdit) {
      this._numberEdit.edited = true;
    }
  }

  /**
   * Whether the field holds a mounted model's number that the user hasn't edited since the focus.
   * Its text is rounded, so it isn't applied.
   */
  get showsUneditedNumber(): boolean {
    return this._numberEdit?.edited === false;
  }

  /**
   * Writes the number again when the model's text for it changed, as it does with the scene's
   * units. No watcher reports that, since the number is the same.
   */
  _refreshModelText() {
    if (this._modelText === undefined || this._focus || this.text !== this._modelText) {
      return;
    }
    const text = modelNumberText(this, this._shownNumber!);
    if (text !== undefined && text !== this._modelText) {
      this.text = this._modelText = text;
    }
  }

  /** The number a mounted model reads in `text`, or undefined when path.ux parses it. */
  modelNumber(text: string): number | undefined {
    return this._numberEdit
      ? this._numberEdit.read(text, this._shownNumber)
      : modelNumber(this, text);
  }

  /** Whether to revert to the original value on abort (escape key). */
  get revertOnAbort() {
    const value = this.getAttribute("revert-on-abort");
    return value === "true" || value === "yes" || value === "on";
  }

  set revertOnAbort(value: boolean) {
    this.setAttribute("revert-on-abort", value ? "true" : "false");
  }

  get startSelected() {
    const b = (this.getAttribute("start-selected") ?? "").toLowerCase();

    return b === "yes" || b === "true" || b === "on" || b === "1";
  }

  set startSelected(v: boolean) {
    this.setAttribute("start-selected", v ? "true" : "false");
  }

  get isModal() {
    let ret = this.getAttribute("modal");

    if (!ret) {
      return false;
    }

    ret = ret.toLowerCase().trim();

    return ret === "yes" || ret === "true" || ret === "on";
  }

  set isModal(val: boolean) {
    this.setAttribute("modal", val ? "true" : "false");
  }

  _startModal() {
    this._startValue = this.dom.value;
    if (this.startSelected) {
      this.select();
    }

    if (this._modal) {
      this._endModal(true);
    }

    this._editing = true;

    const finish = (ok: boolean) => {
      this._endModal(ok);
    };

    const keydown = (e: KeyboardEvent) => {
      e.stopPropagation();

      switch (e.keyCode) {
        case keymap.Enter:
          finish(true);
          break;
        case keymap.Escape:
          finish(!this.revertOnAbort);
          break;
      }
    };

    this._modal = true;
    this.pushModal(
      {
        on_mousemove: (e: PointerEvent) => {
          e.stopPropagation();
        },

        on_keydown : keydown,
        on_keypress: keydown,
        on_keyup   : keydown,

        on_mousedown: (e: PointerEvent) => {
          e.stopPropagation();
        },

        // a finished click began the edit, so a later cancelled pointer leaves it open
        on_cancel: () => {},
      },
      false
    );
  }

  _flash_focus() {
    //don't focus on flash
  }

  get editing() {
    return this._editing;
  }

  _endModal(ok: boolean) {
    this._editing = false;

    this._modal = false;
    this.popModal();

    if (!ok && this.revertOnAbort) {
      this.dom.value = this._startValue;
    }

    if (this.onend) {
      this.onend(ok);
    } else if (!this.realtime && ok) {
      this._updatePathVal(this.dom.value);
    }

    if (this.on_change) {
      this.on_change(this.dom.value);
    }

    this.blur();
  }

  get tabIndex() {
    return this.dom.tabIndex;
  }

  set tabIndex(val: number) {
    this.dom.tabIndex = val;
  }

  init() {
    super.init();

    //set isModal default
    if (!this.hasAttribute("modal")) {
      this.isModal = false;
    }

    this.style["display"] = "flex";
    this.style["width"] = typeof this._width === "number" ? this._width + "px" : this._width;

    this.setCSS();
  }

  set width(val: string | number) {
    let widthStr: string;
    if (typeof val === "number") {
      widthStr = val + "px";
    } else {
      widthStr = val;
    }

    this._width = widthStr;
    this.style["width"] = widthStr;
  }

  setCSS() {
    super.setCSS();

    this.overrideDefault("background-color", this.getDefault("background-color"));

    this.background = this.getDefault("background-color") as string | undefined;
    this.dom.style.margin = this.dom.style.padding = "0px";

    const bgColor = this.getDefault("background-color") as string | undefined;
    if (bgColor) {
      this.dom.style.backgroundColor = bgColor;
    }

    const borderRadius = this.getDefault("border-radius") as number;
    this.style.borderRadius = borderRadius + "px";
    this.dom.style.borderRadius = borderRadius + "px";

    const bwid = this.getDefault("border-width") as number;
    const bcolor = this.getDefault("border-color") as string;
    const bstyle = this.getDefault("border-style") as string;
    const border = `${bwid}px ${bstyle} ${bcolor}`;

    this.style.border = border;
    this.style.borderColor = bcolor;

    if (this._focus) {
      this.dom.style.border = `2px dashed ${this.getDefault("focus-border-color") as string}`;
    } else {
      // the box draws a border too, so a theme that wants one alone gives the input 0
      const inputWidth = this.getDefault("InputBorderWidth", undefined, bwid) as number;
      this.dom.style.border = `${inputWidth}px ${bstyle} ${bcolor}`;
      this.dom.style.borderColor = bcolor;
    }

    const fontStyle = this.style["font"];
    if (fontStyle) {
      this.dom.style["font"] = fontStyle;
    } else {
      const defaultFont = this.getDefault("DefaultText") as CSSFont;
      this.dom.style["font"] = defaultFont.genCSS();
      this.dom.style["color"] = defaultFont.color;
    }

    this.dom.style.width = "100%";
    this.dom.style.height = "100%";
  }

  updateFromPath(val: unknown, info: PathWatchInfo) {
    if (!this.ctx) {
      return;
    }
    if (this._focus || this._flashtimer !== undefined || (this._had_error && this._focus)) {
      /* ignore while the user is editing; the blur handler calls
       * refreshPathWatches() to catch up */
      return;
    }

    const datapath = info.path;
    if (!info.resolved || val === null) {
      this.internalDisabled = true;
      return;
    } else {
      this.internalDisabled = false;
    }

    const prop = info.prop ?? this.getPathMeta(this.ctx, datapath);

    let text = this.text;

    if (!prop) {
      console.error("datapath error " + datapath, val);
      return;
    }

    let is_num: number = prop.type & (PropTypes.FLOAT | PropTypes.INT);
    if (
      typeof val === "number" &&
      prop.type & (PropTypes.VEC2 | PropTypes.VEC3 | PropTypes.VEC4 | PropTypes.QUAT)
    ) {
      is_num = 1;
    }

    this._modelText = undefined;
    // a number field asks an on-screen keyboard for digits, unless it is written in hex or binary
    const decimal = is_num && prop.radix !== 2 && prop.radix !== 16;
    this.dom.inputMode = decimal ? "decimal" : "text";
    if (is_num) {
      const is_int = prop.type === PropTypes.INT;

      this.radix = prop.radix;

      let decimalPlaces =
        this.decimalPlaces !== undefined ? this.decimalPlaces : prop.decimalPlaces;
      if (this.hasAttribute("decimalPlaces")) {
        decimalPlaces = parseInt(this.getAttribute("decimalPlaces")!);
      }

      let baseUnit: string | undefined = this.baseUnit ?? prop.baseUnit;
      if (this.hasAttribute("baseUnit")) {
        baseUnit = this.getAttribute("baseUnit") ?? undefined;
      }

      let displayUnit: string | undefined = this.displayUnit ?? prop.displayUnit;
      if (this.hasAttribute("displayUnit")) {
        displayUnit = this.getAttribute("displayUnit") ?? undefined;
      }

      if (is_int && this.radix === 2) {
        text = (val as number).toString(this.radix);
        text = "0b" + text;
      } else if (is_int && this.radix === 16) {
        text += "h";
      } else {
        text = pathNumberText(this, val as number, { baseUnit, decimalPlaces, displayUnit });
        this._modelText = modelNumberText(this, val as number);
      }
      this._shownNumber = val as number;
    } else if (prop?.type === PropTypes.STRING) {
      text = val as string;
    }

    if (this.text !== text) {
      this.text = text;
    }
  }

  update() {
    super.update();
    this._refreshModelText();

    const styleWidth = this.style["width"];
    const styleHeight = this.style["height"];
    if (styleWidth && this.dom.style["width"] !== styleWidth) {
      this.dom.style["width"] = styleWidth;
    }
    if (styleHeight && this.dom.style["height"] !== styleHeight) {
      this.dom.style["height"] = styleHeight;
    }

    this.setCSS();
  }

  select() {
    this.dom.select();
    //return this.dom.select.apply(this, arguments);
  }

  focus() {
    return this.dom.focus();
  }

  blur() {
    return this.dom.blur();
  }

  static define() {
    return {
      tagname       : "textbox-x",
      style         : "textbox",
      modalKeyEvents: true,
    };
  }

  get text() {
    return this.dom.value;
  }

  set text(value: string) {
    this.dom.value = value;
  }

  _prop_update(prop: any, text: string) {
    let is_num: number = prop.type & (PropTypes.FLOAT | PropTypes.INT);
    const val = this.getPathValue(this.ctx, this.getAttribute("datapath")!);

    if (
      typeof val === "number" &&
      prop.type & (PropTypes.VEC2 | PropTypes.VEC3 | PropTypes.VEC4 | PropTypes.QUAT)
    ) {
      is_num = 1;
    }

    if (is_num) {
      if (this.showsUneditedNumber) {
        return;
      }

      this.radix = prop.radix;

      let baseUnit: string | undefined = this.baseUnit ?? prop.baseUnit;
      if (this.hasAttribute("baseUnit")) {
        baseUnit = this.getAttribute("baseUnit") ?? undefined;
      }

      let displayUnit: string | undefined = this.displayUnit ?? prop.displayUnit;
      if (this.hasAttribute("displayUnit")) {
        displayUnit = this.getAttribute("displayUnit") ?? undefined;
      }

      // text in another radix is path.ux's own
      const ownRadix = prop.type === PropTypes.INT && (prop.radix === 2 || prop.radix === 16);
      const typed = ownRadix ? undefined : this.modelNumber(text);
      if (typed === undefined ? !units.isNumber(text.trim()) : isNaN(typed)) {
        this.flash(ErrorColors.ERROR, this.dom, undefined, false);
        if (this._endingEdit) {
          // the box shows the model's value again when the flash ends
          this._had_error = false;
        } else {
          this.focus();
          this.dom.focus();
          this._had_error = true;
        }
      } else {
        const val = typed ?? units.parseValue(text, baseUnit, displayUnit);

        if (this._had_error) {
          this.flash(ErrorColors.OK, this.dom, undefined, false);
        }

        this._had_error = false;
        this.setPathValue(this.ctx, this.getAttribute("datapath")!, val);
      }
    } else if (prop.type === PropTypes.STRING) {
      try {
        this.setPathValue(this.ctx, this.getAttribute("datapath")!, this.text);

        if (this._had_error) {
          this.flash(ErrorColors.OK, this.dom, undefined, false);
          if (!this._endingEdit) {
            this.dom.focus();
          }
        }

        this._had_error = false;
      } catch (error) {
        console.log((error as Error).stack);
        console.log((error as Error).message);
        console.warn("textbox error!");
        //this._had_error = true;

        this.flash(ErrorColors.ERROR, this.dom, undefined, false);
        if (!this._endingEdit) {
          this.dom.focus();
        }
      }
    }
  }

  _updatePathVal(text: string) {
    if (this.hasAttribute("datapath") && this.ctx !== undefined) {
      const prop = this.getPathMeta(this.ctx, this.getAttribute("datapath")!);

      if (prop) {
        this._prop_update(prop, text);
      }
    }
  }

  _change(text: string, force = false) {
    if (this.realtime || force) {
      this._updatePathVal(text);
    }

    if (this.on_change) {
      this.on_change(text);
    }
  }
}

UIBase.internalRegister(TextBox as unknown as typeof UIBase);

/**
 * Returns the text box whose input holds the focus, if it edits a path: its own, or that of the
 * widget that writes for it, such as a slider's swapped-in box or a vector panel's component.
 */
function focusedTextBox(): TextBox | undefined {
  let el: Element | null = document.activeElement;
  while (el) {
    if (el instanceof TextBox && el.shadow.activeElement === el.dom) {
      return ownedPath(el) !== undefined ? el : undefined;
    }
    el = el.shadowRoot?.activeElement ?? null;
  }
  return undefined;
}

/**
 * Returns the widget a press may land on without ending `box`'s edit. This is the outermost
 * widget holding the box that is bound to the path the box edits, such as a `SliderWithTextbox`
 * or a vector panel.
 */
function editOwner(box: TextBox): UIBase {
  const owned = ownedPath(box)!;
  let owner: UIBase = owned.widget;
  for (let w = owner.parentWidget; w; w = w.parentWidget) {
    if (w.getAttribute("datapath") === owned.path) {
      owner = w;
    }
  }
  return owner;
}

/**
 * Ends the edit of the focused text box at a primary press outside the widget that owns it
 * (J65). The box blurs, and its blur handler commits a valid value as Enter would. An invalid
 * value flashes red, the focus still leaves, and the box shows the model's value after the flash.
 * This runs at window capture, ahead of the press's own handlers. The commit is a run of
 * microtasks, which the browser drains before the next listener, so the press finds the toolstack
 * free.
 */
function endEditOnPressOutside(e: PointerEvent): void {
  if (e.button !== 0 || !e.isPrimary) {
    return;
  }
  const box = focusedTextBox();
  if (box !== undefined && !e.composedPath().includes(editOwner(box))) {
    box._endingEdit = true;
    try {
      box.blur();
    } finally {
      box._endingEdit = false;
    }
  }
}

if (typeof window !== "undefined") {
  // raw-listener: a press on an element that keeps the focus would otherwise leave the edit open
  window.addEventListener("pointerdown", endEditOnPressOutside, { capture: true });
}

/**

 Returns false if it's safe to call preventDefault.

 Returns true if the element at position x,y is
 either a textbox or is draggable.
 */
export function checkForTextBox<CTX extends IContextBase = IContextBase>(
  screen: UIBase<CTX>,
  x: number,
  y: number
) {
  let p: any = screen.pickElement(x, y);

  // the DOM spec apparently says document.activeElement should cross shadow boundaries, but no
  // it doesn't.
  const getActive = (elem: Element | null) => {
    if (elem instanceof UIBase && elem.shadow.activeElement) {
      return getActive(elem.shadow.activeElement);
    }
    return elem;
  };

  const active = getActive(document.activeElement);
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    (active instanceof HTMLElement && active.isContentEditable)
  ) {
    return true;
  }

  while (p) {
    //don't prevent draggable elements from dragging
    if ((p as any).draggable) {
      return true;
    }

    if (p instanceof UIBase) {
      //check immediate children of p
      for (let i = 0; i < 2; i++) {
        const nodes = i ? p.childNodes : p.shadow.childNodes;

        for (const child of nodes) {
          if ((child as any).draggable) {
            return true;
          }
        }
      }
    }

    let ok = p instanceof TextBoxBase;
    ok = ok || p.constructor.define?.().modalKeyEvents;

    // A text widget under the pointer blocks the keymaps only while it holds the focus, since it
    // hears no keys otherwise
    if (ok && p.matches?.(":focus-within")) {
      return true;
    }

    p = p.parentWidget ? p.parentWidget : p.parentNode;
  }

  return false;
}

_setTextboxClass(TextBox as unknown as new (...args: unknown[]) => HTMLElement);
