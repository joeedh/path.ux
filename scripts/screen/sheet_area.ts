/**
 * Sheet areas: popup areas that rise from the bottom of the screen, as a phone's sheets do.
 *
 * A sheet is a floating, independent {@link ScreenArea} like any popup area, so the editor in it
 * is a real editor and a saved layout leaves it out. It differs from a popup in its frame: no
 * titlebar but a head container the app fills, the screen's full width, and a place above a strip
 * the app keeps free at the bottom (`bottomInset`), taken again whenever the screen resizes.
 * Escape and {@link SheetState.hide} hide it with its editor kept; `close()` removes it. Where the
 * back stack is on, Back hides it as Escape does.
 */
import { UIBase } from "../core/ui_base";
import type { Container } from "../core/ui";
import type { ColumnFrame } from "../core/ui_containers";
import type { Area, ScreenArea } from "./ScreenArea";
import { AreaFlags } from "./area_base";
import type { Screen } from "./FrameManager";
import { ZIndexes } from "./constants";
import { pushBackEntry } from "./back_stack";
import type { IContextBase } from "../core/context_base";
import { keymap } from "../path-controller/util/simple_events";
import type { PopupAreaClass } from "../widgets/ui_dialog";

/** What `PopupAreaArgs.sheet` asks of a sheet. */
export interface SheetArgs {
  /** The sheet's height in pixels, head included. */
  height: number;
  /** Pixels kept free below the sheet, such as an app's bottom bar. */
  bottomInset?: number;
  /** Height in pixels of the head container above the editor. */
  headHeight?: number;
}

/** The options of `makePopupArea` a sheet reads. */
export interface SheetAreaArgs {
  sheet: SheetArgs;
  addEscapeKeyHandler?: boolean;
}

/** A theme value of `sarea`, or `fallback` where the theme has none. */
export function themed<T>(
  sarea: UIBase<IContextBase, unknown, string>,
  key: string,
  fallback: T
): T {
  return sarea.hasDefault(key) ? (sarea.getDefault(key) as T) : fallback;
}

/** The sheet part of a sheet area, kept on `ScreenArea.sheet`. */
export class SheetState<CTX extends IContextBase = IContextBase> {
  /** The container above the editor, which the app fills: a grip, a title, buttons. */
  readonly head: ColumnFrame<CTX>;
  private _height: number;
  private _bottomInset: number;
  // the scroll offsets a hide recorded, which a hidden element's box loses
  private _scrolls: [Element, number, number][] = [];
  private readonly _onResize = () => this.place();
  private _leaveBack = () => {};

  constructor(
    readonly sarea: ScreenArea<CTX>,
    readonly screen: Screen<CTX>,
    args: SheetArgs
  ) {
    this._height = args.height;
    this._bottomInset = args.bottomInset ?? 0;

    const head = UIBase.createElement("colframe-x") as unknown as ColumnFrame<CTX>;
    head.ctx = sarea.ctx;
    head.parentWidget = sarea as unknown as Container<CTX>;
    sarea.shadow.appendChild(head as unknown as HTMLElement);
    head.checkInit();
    head.noMarginsOrPadding();
    Object.assign(head.style, {
      position: UIBase.PositionKey,
      left    : "0px",
      top     : "0px",
      width   : "100%",
      height  : sarea.chromeHeight + "px",
      // the editor below has its own stacking context, as under a popup's titlebar
      zIndex  : `${ZIndexes.popupTitlebar}`,
    });
    this.head = head;

    screen.addEventListener("resize", this._onResize);

    this._joinBackStack();
    const destroy = sarea._ondestroy.bind(sarea);
    sarea._ondestroy = () => {
      this._leaveBack();
      destroy();
    };
  }

  private _joinBackStack() {
    this._leaveBack();
    this._leaveBack = pushBackEntry(() => this.hide());
  }

  /** The sheet's height in pixels, head included. Setting it places the sheet again. */
  get height() {
    return this._height;
  }

  set height(height: number) {
    this._height = height;
    this.place();
  }

  /** Pixels kept free below the sheet. Setting it places the sheet again. */
  get bottomInset() {
    return this._bottomInset;
  }

  set bottomInset(inset: number) {
    this._bottomInset = inset;
    this.place();
  }

  /** Whether the sheet is showing. */
  get shown() {
    return !this.sarea.hidden;
  }

  /** Puts the sheet at the screen's full width, its foot on the bottom inset. */
  place() {
    const { sarea, screen } = this;
    // a sheet closed with close() stops following the screen
    if (!screen.sareas.includes(sarea as never)) {
      screen.removeEventListener("resize", this._onResize);
      return;
    }

    const height = Math.max(Math.min(this._height, screen.size[1] - this._bottomInset), 0);
    sarea.pos[0] = 0;
    sarea.pos[1] = Math.max(screen.size[1] - this._bottomInset - height, 0);
    sarea.size[0] = screen.size[0];
    sarea.size[1] = height;
    sarea.loadFromPosSize();
    sarea.on_resize([sarea.size[0], sarea.size[1]]);
  }

  /**
   * Hides the sheet. Its editor keeps its state, its scroll offsets included, and the next
   * `show` brings it back.
   */
  hide() {
    if (!this.sarea.hidden) {
      this._scrolls = scrolledIn(this.sarea as unknown as Element);
    }
    this.sarea.hidden = true;
    this._leaveBack();
  }

  /** Shows the sheet again, placed and in front of the other areas, scrolled as it was hidden. */
  show() {
    this.sarea.hidden = false;
    this._joinBackStack();
    this.place();
    // after bringToFront, which moves the area in the DOM and so drops its offsets again
    this.sarea.bringToFront();
    for (const [el, top, left] of this._scrolls) {
      el.scrollTop = top;
      el.scrollLeft = left;
    }
    this._scrolls = [];
  }
}

/** Every element under `root`, through shadow roots, that is scrolled, with its offsets. */
function scrolledIn(root: Element): [Element, number, number][] {
  const found: [Element, number, number][] = [];
  const visit = (node: Element | ShadowRoot) => {
    for (const el of Array.from(node.children)) {
      if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
        found.push([el, el.scrollTop, el.scrollLeft]);
      }
      visit(el);
      if (el.shadowRoot) {
        visit(el.shadowRoot);
      }
    }
  };
  visit(root);
  if (root.shadowRoot) {
    visit(root.shadowRoot);
  }
  return found;
}

/** Draws a sheet's frame: rounded top corners and a shadow cast upward. */
function styleSheet<CTX extends IContextBase>(sarea: ScreenArea<CTX>) {
  const radius = themed(sarea, "SheetRadius", 8);
  const bg = sarea.getDefault("background-color") as string;
  Object.assign(sarea.style, {
    backgroundColor: themed(sarea, "SheetBG", bg),
    borderRadius   : `${radius}px ${radius}px 0px 0px`,
    borderStyle    : "none",
    boxShadow      : themed(sarea, "SheetShadow", "0px -4px 14px rgba(0, 0, 0, 0.28)"),
    // the head's corners are square; without this they paint over the rounded ones
    overflow       : "hidden",
  });
}

/** Opens `area_class` in a sheet on `screen`: see `makePopupArea` and its `sheet` option. */
export function makeSheetArea<CTX extends IContextBase = IContextBase>(
  area_class: PopupAreaClass,
  screen: Screen<CTX>,
  args: SheetAreaArgs,
  configure: (area: Area) => void
): ScreenArea<CTX> {
  const sarea = UIBase.createElement("screenarea-x") as unknown as ScreenArea<CTX>;
  sarea.ctx = screen.ctx;
  sarea.size[0] = screen.size[0];
  sarea.size[1] = args.sheet.height;
  sarea.checkInit();

  // before switchEditor, so the editor is laid out under the head on its first pass
  sarea.chromeHeight = args.sheet.headHeight ?? 0;
  sarea.switchEditor(area_class as never, { configure });
  styleSheet(sarea);

  sarea.flag |= AreaFlags.FLOATING | AreaFlags.INDEPENDENT;
  screen.appendChild(sarea as unknown as Node);

  const sheet = new SheetState(sarea, screen, args.sheet);
  sarea.sheet = sheet;
  sheet.place();

  if (args.addEscapeKeyHandler !== false) {
    const editorKeys = sarea.on_keydown.bind(sarea);
    sarea.on_keydown = (e: KeyboardEvent) => {
      if (e.keyCode === keymap.Escape) {
        sheet.hide();
      } else {
        editorKeys(e);
      }
    };
  }

  sarea.bringToFront();
  return sarea;
}
