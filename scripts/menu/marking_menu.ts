import { UIBase } from "../core/ui_base";
import type { UIBaseDefinition } from "../core/ui_base";
import { iconmanager } from "../core/base/ui_icons";
import { ensureMeta, PathToolMeta, StdUXMeta } from "../core/base/ui_meta_tags";
import { t } from "../core/theme_schema";
import { hasOwnCanRun } from "../core/utils/tool_can_run";
import type { IContextBase } from "../core/context_base";
import type { CSSFont } from "../core/cssfont";
import type { ContextLike } from "../path-controller/controller/controller_abstract";
import { activityOn, clearToolRoute, setToolRoute } from "../path-controller/toolsys/activity";
import { reportIfRefused } from "../path-controller/toolsys/refusal";
import { ToolHandler, type GestureStart } from "../path-controller/toolsys/toolhandler";
import {
  ToolOp,
  toolopRefusal,
  ToolRefusedError,
  UndoFlags,
} from "../path-controller/toolsys/toolop";
import * as util from "../path-controller/util/util";
import { ZIndexes } from "../screen/constants";
import { css, el, fontCSS, themeNum } from "../widgets/numslider/panel_parts";

// A fan of commands around a handle: a tap does what the handle does, and a hold or a drag opens
// the fan, where the release runs the command the finger moved toward

/** A command of a marking menu. */
export interface MarkingSlot {
  readonly toolpath: string;
  readonly label: string;
  readonly icon: number;
  /** What the command does, shown at the top of the screen while the finger is on its slot. */
  readonly description?: string;
}

interface BuiltSlot {
  readonly slot: MarkingSlot;
  readonly box: HTMLElement;
  /** Why the command could not run when the menu was last prepared. */
  readonly refusal: string | undefined;
  /** The slot's centre from the handle's, in pixels. */
  readonly x: number;
  readonly y: number;
}

/** What the press's handler needs of its menu. */
interface MarkingHost {
  /** Shows the prepared fan. */
  open(): void;
  close(): void;
  /** Marks the slot toward the page point, and returns its toolpath. */
  moveTo(x: number, y: number): string | undefined;
  run(toolpath: string): void;
}

// the fan's ends in degrees, counted from the right and up: the first slot stands over the handle
const FIRST_ANGLE = 92;
const LAST_ANGLE = 4;
// the widest a slot may be for five of them to stay apart, as a share of the fan's radius
const SLOT_SHARE = 0.32;

const SVG = "http://www.w3.org/2000/svg";

/**
 * A marking menu on a handle near the bottom left of the screen. Give it `slots`, call `attach`
 * once, and call `refresh` from the handle's owner's `update`. What it shows is worked out by
 * `refresh` while it is closed, so opening it only makes it visible, and nothing but the marked
 * slot changes while it is open. A slot keeps its place whether or not its command can run.
 */
export class MarkingMenu<CTX extends IContextBase = IContextBase>
  extends UIBase<CTX, unknown, "MarkingMenu">
  implements MarkingHost
{
  /** The commands, in order from above the handle to its right. Asked at every `refresh`. */
  slots: () => readonly MarkingSlot[] = () => [];
  /** The line that follows a command's description. */
  hint = "Lift to choose it, or slide back to Cancel.";

  private handle: HTMLElement | undefined;
  private onTap: (() => void) | undefined;
  private built: BuiltSlot[] = [];
  private centre = [0, 0];
  private key = "";
  private marked: BuiltSlot | undefined;
  private _open = false;
  private press: MarkingMenuHandler | undefined;
  private card = el("div");
  private cardName = el("div");
  private cardText = el("div");
  private cancel = el("div");
  private fan = el("div");
  private line = document.createElementNS(SVG, "line");

  constructor() {
    super();
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    svg.appendChild(this.line);
    this.cancel.textContent = "Cancel";
    this.card.append(this.cardName, this.cardText);
    this.shadow.append(svg, this.cancel, this.fan, this.card);
  }

  static define(): UIBaseDefinition {
    return {
      tagname: "marking-menu-x",
      style  : "markingmenu",
      theme: {
        HoldTime       : t.number,
        MoveDistance   : t.number,
        Radius         : t.number,
        CancelRadius   : t.number,
        SlotWidth      : t.number,
        SlotHeight     : t.number,
        SlotRadius     : t.number,
        SlotBG         : t.color,
        SlotBorder     : t.color,
        SlotShadow     : t.string,
        SlotText       : t.font,
        SlotOnBG       : t.color,
        SlotOnText     : t.font,
        SlotOnIcon     : t.string,
        DisabledOpacity: t.number,
        IconSize       : t.number,
        CancelBG       : t.color,
        CancelText     : t.font,
        LineColor      : t.color,
        CardTop        : t.number,
        CardMargin     : t.number,
        CardPadding    : t.number,
        CardText       : t.font,
        CardNote       : t.font,
        PressedBG      : t.color,
      },
    };
  }

  /** Whether the fan is showing. */
  get isOpen() {
    return this._open;
  }

  /**
   * Takes over the presses on `handle`, which is a widget or any element of `owner`'s. `onTap`
   * runs for a press that neither held nor moved. Keys and `click()` still reach the handle.
   */
  attach(owner: UIBase<CTX, unknown, string>, handle: HTMLElement, onTap: () => void) {
    this.ctx = owner.ctx;
    this.parentWidget = owner as never;
    this.handle = handle;
    this.onTap = onTap;
    Object.assign(handle.style, {
      touchAction: "none",
      userSelect : "none",
    });
    handle.addEventListener("pointerdown", (e) => this._press(e), { capture: true });
    // the browser's click after a press the menu took; a keyboard's click has no detail
    handle.addEventListener(
      "click",
      (e) => {
        if (e.detail > 0) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      },
      { capture: true }
    );
    // a long press on Android asks for one
    handle.addEventListener("contextmenu", (e) => e.preventDefault());
    css(this, {
      position     : "fixed",
      inset        : "0",
      zIndex       : String(ZIndexes.popup),
      pointerEvents: "none",
      visibility   : "hidden",
    });
    this.setAttribute("aria-hidden", "true");
    document.body.appendChild(this);
    this.checkInit();
    this.refresh();
  }

  /** Takes the menu off the page, with the press it may be in. */
  detach() {
    this.press?.end(true);
    this.remove();
  }

  private _press(e: PointerEvent) {
    const ctx = this.ctx;
    if (e.button || this.press || !ctx?.toolstack) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.refresh();
    const press = (this.press = new MarkingMenuHandler(this, e, {
      hold: themeNum(this, "HoldTime", 250),
      move: themeNum(this, "MoveDistance", 12),
      done: (tapped) => {
        this.press = undefined;
        this._drawPressed(false);
        if (tapped) {
          this.onTap?.();
        }
      },
    }));
    this._drawPressed(true);
    // a quick tap can lift before the gesture starts, and would leave nothing to hear the release
    const lift = (up: PointerEvent) => {
      if (up.pointerId === e.pointerId && !press.running) {
        press.liftedEarly = true;
      }
    };
    window.addEventListener("pointerup", lift, { capture: true, once: true });
    const settle = () => window.removeEventListener("pointerup", lift, true);
    ctx.toolstack
      .execTool(ctx as never, new MarkingMenuOp() as never, e, { handler: press })
      .then(settle, (error: unknown) => {
        settle();
        press.end(true);
        util.print_stack(error as Error);
      });
  }

  private _drawPressed(down: boolean) {
    const bg = String(this.getDefault("PressedBG"));
    this.handle!.style.boxShadow = down ? `inset 0 0 0 100px ${bg}` : "";
  }

  // the reason the command refuses now; one that answers later is asked by the release alone
  private _refusal(toolpath: string): string | undefined {
    const { ctx } = this;
    const cls = ctx.api.parseToolPath(toolpath) as unknown as typeof ToolOp | undefined;
    if (!cls || !hasOwnCanRun(cls)) {
      return undefined;
    }
    const answer = toolopRefusal(ctx, cls as never, ctx.api.createTool(ctx, toolpath) as never);
    return answer instanceof Promise ? undefined : answer?.reason;
  }

  /** Prepares the fan again if anything it shows has changed. Does nothing while it is open. */
  refresh() {
    const { handle } = this;
    if (this._open || !handle || !this.ctx) {
      return;
    }
    const r = handle.getBoundingClientRect();
    const centre = [r.left + r.width / 2, r.top + r.height / 2];
    const slots = this.slots();
    const refusals = slots.map((slot) => this._refusal(slot.toolpath));
    const key = JSON.stringify([centre, window.innerWidth, window.innerHeight, slots, refusals]);
    if (key !== this.key) {
      this.key = key;
      this.centre = centre;
      this._build(slots, refusals);
    }
  }

  setCSS() {
    super.setCSS();
    if (!this._open) {
      this.key = "";
      this.refresh();
    }
  }

  private _build(slots: readonly MarkingSlot[], refusals: readonly (string | undefined)[]) {
    const [cx, cy] = this.centre;
    const fullWidth = themeNum(this, "SlotWidth", 80);
    const height = themeNum(this, "SlotHeight", 64);
    const margin = themeNum(this, "CardMargin", 12);
    const radius = Math.max(
      Math.min(
        themeNum(this, "Radius", 250),
        window.innerWidth - cx - fullWidth / 2 - margin,
        cy - height / 2 - margin
      ),
      0
    );
    // a fan drawn smaller brings its slots together, so they narrow with it
    const width = Math.min(fullWidth, radius * SLOT_SHARE);
    this.fan.replaceChildren();
    this.built = slots.map((slot, i) => {
      const step = slots.length > 1 ? (LAST_ANGLE - FIRST_ANGLE) / (slots.length - 1) : 0;
      const angle = ((FIRST_ANGLE + step * i) * Math.PI) / 180;
      const x = Math.max(Math.cos(angle) * radius, width / 2 + margin - cx);
      const y = -Math.sin(angle) * radius;
      const box = el("div");
      const icon = el("div");
      const size = themeNum(this, "IconSize", 24);
      css(icon, { width: size + "px", height: size + "px" });
      iconmanager.setCSS(slot.icon, icon, 1, size);
      box.append(icon, slot.label);
      box.setAttribute("data-marking-slot", slot.label);
      const paths = { fullPath: slot.toolpath, classPath: slot.toolpath.split("(")[0] };
      ensureMeta(box, StdUXMeta).tools.push(new PathToolMeta(slot.toolpath, undefined, paths));
      css(box, {
        position      : "absolute",
        left          : cx + x - width / 2 + "px",
        top           : cy + y - height / 2 + "px",
        width         : width + "px",
        height        : height + "px",
        boxSizing     : "border-box",
        display       : "flex",
        flexDirection : "column",
        alignItems    : "center",
        justifyContent: "center",
        gap           : "4px",
        border        : `1px solid ${this.getDefault("SlotBorder")}`,
        borderRadius  : themeNum(this, "SlotRadius", 4) + "px",
        boxShadow     : String(this.getDefault("SlotShadow")),
      });
      this.fan.appendChild(box);
      const built = { slot, box, refusal: refusals[i], x, y };
      this._drawSlot(built, false);
      return built;
    });
    this._placeParts();
  }

  private _placeParts() {
    const [cx, cy] = this.centre;
    const r = themeNum(this, "CancelRadius", 36);
    const ink = (key: string) => (this.getDefault(key) as CSSFont).color as string;
    const line = String(this.getDefault("LineColor"));
    css(this.cancel, {
      position      : "absolute",
      left          : cx - r + "px",
      top           : cy - r + "px",
      width         : 2 * r + "px",
      height        : 2 * r + "px",
      boxSizing     : "border-box",
      display       : "flex",
      alignItems    : "center",
      justifyContent: "center",
      border        : `2px dashed ${line}`,
      borderRadius  : "50%",
      background    : String(this.getDefault("CancelBG")),
      font          : fontCSS(this, "CancelText"),
      color         : ink("CancelText"),
    });
    this.line.setAttribute("stroke", line);
    this.line.setAttribute("stroke-width", "2");
    this.line.setAttribute("stroke-dasharray", "4 4");
    const margin = themeNum(this, "CardMargin", 12);
    css(this.card, {
      position    : "absolute",
      top         : themeNum(this, "CardTop", 60) + "px",
      left        : margin + "px",
      right       : margin + "px",
      padding     : themeNum(this, "CardPadding", 12) + "px",
      background  : String(this.getDefault("SlotBG")),
      border      : `1px solid ${this.getDefault("SlotBorder")}`,
      borderRadius: themeNum(this, "SlotRadius", 4) + "px",
      boxShadow   : String(this.getDefault("SlotShadow")),
    });
    css(this.cardName, { font: fontCSS(this, "CardText"), color: ink("CardText") });
    css(this.cardText, {
      font     : fontCSS(this, "CardNote"),
      color    : ink("CardNote"),
      marginTop: "4px",
    });
    this._mark(undefined);
  }

  private _drawSlot({ box, refusal }: BuiltSlot, on: boolean) {
    const font = on ? "SlotOnText" : "SlotText";
    css(box, {
      background: String(this.getDefault(on ? "SlotOnBG" : "SlotBG")),
      font      : fontCSS(this, font),
      color     : (this.getDefault(font) as CSSFont).color as string,
    });
    const icon = box.firstElementChild as HTMLElement;
    icon.style.filter = on ? String(this.getDefault("SlotOnIcon")) : "";
    // the box stays solid over the page, and what is in it dims
    const dim = refusal === undefined ? "1" : String(this.getDefault("DisabledOpacity"));
    icon.style.opacity = dim;
    box.setAttribute("aria-disabled", String(refusal !== undefined));
    box.toggleAttribute("data-marked", on);
    if (refusal !== undefined && !on) {
      box.style.color = `color-mix(in srgb, ${box.style.color} ${Number(dim) * 100}%, transparent)`;
    }
  }

  private _mark(next: BuiltSlot | undefined) {
    const last = this.marked;
    this.marked = next;
    if (last && last !== next && this.built.includes(last)) {
      this._drawSlot(last, false);
    }
    this.card.style.display = next ? "block" : "none";
    this.line.style.display = next ? "" : "none";
    if (!next) {
      return;
    }
    this._drawSlot(next, true);
    const [cx, cy] = this.centre;
    const length = Math.hypot(next.x, next.y) || 1;
    const from = themeNum(this, "CancelRadius", 36) / length;
    for (const [name, value] of Object.entries({
      x1: cx + next.x * from,
      y1: cy + next.y * from,
      x2: cx + next.x,
      y2: cy + next.y,
    })) {
      this.line.setAttribute(name, String(value));
    }
    this.cardName.textContent = next.slot.label;
    const about = next.refusal ?? next.slot.description ?? "";
    this.cardText.textContent = `${about} ${this.hint}`.trim();
  }

  open() {
    if (!this._open) {
      this._open = true;
      this.style.visibility = "visible";
    }
  }

  close() {
    if (this._open) {
      this._open = false;
      this.style.visibility = "hidden";
      this._mark(undefined);
    }
  }

  moveTo(x: number, y: number): string | undefined {
    const dx = x - this.centre[0];
    const dy = y - this.centre[1];
    let best: BuiltSlot | undefined;
    if (Math.hypot(dx, dy) > themeNum(this, "CancelRadius", 36)) {
      // the slot most nearly in the finger's direction, if any is within half a gap of it
      const count = Math.max(this.built.length - 1, 1);
      let nearest = (((FIRST_ANGLE - LAST_ANGLE) / count) * Math.PI) / 180;
      for (const built of this.built) {
        const turn = Math.atan2(dy, dx) - Math.atan2(built.y, built.x);
        const off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
        if (off < nearest) {
          nearest = off;
          best = built;
        }
      }
    }
    if (best !== this.marked) {
      this._mark(best);
    }
    return best?.slot.toolpath;
  }

  /** Runs a command, which is asked again whether it can; a refusal is reported with its reason. */
  run(toolpath: string) {
    const ctx = this.ctx;
    if (activityOn) {
      setToolRoute("menu", toolpath, toolpath);
    }
    try {
      ctx.api.execTool(ctx, toolpath).catch((error: unknown) => {
        if (!reportIfRefused(error, ctx)) {
          util.print_stack(error as Error);
        }
      });
    } finally {
      if (activityOn) {
        clearToolRoute();
      }
    }
  }
}
UIBase.internalRegister(MarkingMenu);

interface PressRules {
  /** How long a press rests before it opens the menu, in milliseconds. */
  readonly hold: number;
  /** How far a press moves to open it sooner, in pixels. */
  readonly move: number;
  /** Told once when the press ends; `tapped` if it neither held nor moved. */
  readonly done: (tapped: boolean) => void;
}

/**
 * A press on a marking menu's handle, in the gesture {@link MarkingMenuHandler}. It changes nothing
 * itself: the release runs the marked command as an operation of its own, once this one has ended.
 */
export class MarkingMenuOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Marking Menu",
      description: "Hold or drag to choose a command, or tap to open what the button opens",
      toolpath   : "ui.marking_menu",
      modal      : MarkingMenuHandler,
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/** Follows a press on a marking menu's handle to its release. */
export class MarkingMenuHandler extends ToolHandler<MarkingMenuOp> {
  private menu: MarkingHost | undefined;
  private rules: PressRules | undefined;
  private pressedAt = [0, 0];
  private at = [0, 0];
  private timer: number | undefined;
  private opened = false;
  private tapped = false;
  /** The press's pointer lifted before the gesture began, which then ends as soon as it starts. */
  liftedEarly = false;

  constructor(menu?: MarkingHost, e?: PointerEvent, rules?: PressRules) {
    super();
    this.menu = menu;
    this.rules = rules;
    if (e) {
      this.pressedAt = this.at = [e.clientX, e.clientY];
    }
  }

  override start(ctx: ContextLike, how?: GestureStart) {
    // the menu can leave the page before the gesture starts
    if (this.ended) {
      return;
    }
    if (this.menu === undefined) {
      throw new ToolRefusedError("A marking menu starts from a press on its handle", this.op);
    }
    super.start(ctx, how);
    if (this.liftedEarly) {
      this._release();
    } else {
      this.timer = window.setTimeout(() => this._openMenu(), this.rules?.hold);
    }
  }

  private _openMenu() {
    if (this.menu && !this.opened) {
      this.opened = true;
      this.menu.open();
      this.menu.moveTo(this.at[0], this.at[1]);
    }
  }

  on_pointermove(e: PointerEvent) {
    this.at = [e.clientX, e.clientY];
    const [x, y] = this.pressedAt;
    if (this.opened) {
      this.menu?.moveTo(e.clientX, e.clientY);
    } else if (Math.hypot(e.clientX - x, e.clientY - y) >= (this.rules?.move ?? 0)) {
      this._openMenu();
    }
  }

  on_pointerup(e: PointerEvent) {
    this.at = [e.clientX, e.clientY];
    this._release();
  }

  override on_keydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      this.end(true);
    }
  }

  private _release() {
    const { menu, opened } = this;
    const toolpath = opened ? menu?.moveTo(this.at[0], this.at[1]) : undefined;
    this.tapped = !opened;
    this.end();
    if (toolpath !== undefined) {
      menu?.run(toolpath);
    }
  }

  /** Closes the menu and ends the press. A cancelled one runs nothing. */
  override end(cancelled = false) {
    const { menu, rules } = this;
    window.clearTimeout(this.timer);
    this.menu = this.rules = undefined;
    menu?.close();
    super.end(cancelled);
    rules?.done(this.tapped);
  }
}
ToolOp.register(MarkingMenuOp as unknown as Parameters<typeof ToolOp.register>[0]);
