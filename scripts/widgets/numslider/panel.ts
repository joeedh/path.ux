import { UIBase } from "../../core/ui_base";
import type { UIBaseDefinition } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import { t } from "../../core/theme_schema";
import { getMeta, StdUXMeta, type MetaOwner } from "../../core/base/ui_meta_tags";
import type { PopupContainer } from "../../screen/FrameManager_popup";
import { SliderRuler, SliderTrack } from "./bodies";
import { SliderRulerHandler, SliderRulerOp, SliderTrackHandler, SliderTrackOp } from "./ops";
import { placePanel, visibleRect, type PlaceRect } from "./panel_place";
import {
  SliderTarget,
  splitUnit,
  trackFractionOf,
  watchSlider,
  type SliderDragHost,
} from "./touch_mode";
import { css, el, fontCSS, pressable, stepLabel, rangeCaption, themeNum } from "./panel_parts";

/** What opened a panel: the trigger it is anchored to. */
export interface PanelAnchor {
  getBoundingClientRect(): DOMRect;
  setOpen(open: boolean): void;
  focusTrigger(): void;
  readonly ctx: IContextBase | undefined;
}

// the one floating panel open at a time
let openPanel: SliderPanel | undefined;

/** The panel open now, if any. */
export function currentPanel(): SliderPanel | undefined {
  return openPanel;
}

/**
 * The floating panel a touch slider opens, or, in `body` mode, the same controls drawn in place
 * for a slider that already sits in a popup. A floating panel is one session: one undo step
 * however many drags, steps and typed values it holds, and one interactive bracket.
 */
export class SliderPanel<CTX extends IContextBase = IContextBase> extends UIBase<
  CTX,
  unknown,
  "SliderPanel"
> {
  /** Makes the popup a floating panel lives in; tests swap it for a stub. */
  static makePopup = (anchor: PanelAnchor): PopupContainer => {
    const screen = anchor.ctx!.screen as unknown as {
      popup(owner: unknown, x: number, y: number, close: boolean, delay: number): PopupContainer;
    };
    return screen.popup(anchor, 0, 0, false, 0);
  };

  targets: SliderTarget[] = [];
  index = 0;
  /** "floating": a session in a popup. "body": drawn in place, each action its own step. */
  mode: "floating" | "body" = "floating";
  fine = false;
  editing = false;
  popup: PopupContainer | undefined;
  anchor: PanelAnchor | undefined;

  private root = el("div");
  private head = el("div");
  private titleText = el("span");
  private revertButton = el("div");
  private doneButton = el("div");
  private switcher = el("div");
  private valueRow = el("div");
  private field = el("input");
  private unit = el("span");
  private signButton = el("div");
  private keyboardButton = el("div");
  private bodyRow = el("div");
  private minus = el("div");
  private plus = el("div");
  private ruler: SliderRuler | undefined;
  private track: SliderTrack | undefined;
  private foot = el("div");
  private fineChip = el("div");
  private caption = el("span");

  private opening: number[] = [];
  private drag: SliderRulerHandler | SliderTrackHandler | undefined;
  private aborted = false;
  private typedSinceFocus = false;
  private closed = false;
  private stops: (() => void)[] = [];
  private offset = 0;

  constructor() {
    super();
    this.root.setAttribute("role", "dialog");
    this.root.tabIndex = -1;
    this.head.append(this.titleText, el("span", { flex: "1" }), this.revertButton, this.doneButton);
    this.valueRow.append(this.field, this.unit, el("span", { flex: "1" }), this.signButton);
    this.valueRow.append(this.keyboardButton);
    this.bodyRow.append(this.minus, this.plus);
    this.foot.append(this.fineChip, el("span", { flex: "1" }), this.caption);
    this.root.append(this.head, this.switcher, this.valueRow, this.bodyRow, this.foot);
    this.shadow.appendChild(this.root);

    this.doneButton.textContent = "Done";
    this.fineChip.textContent = "Fine";
    this.keyboardButton.setAttribute("aria-label", "Type a value");
    this.keyboardButton.appendChild(keyboardGlyph());
    this.signButton.textContent = "±";
    this.signButton.setAttribute("aria-label", "Change the sign");
    this.field.type = "text";
    this.field.autocomplete = "off";
    this.field.spellcheck = false;

    pressable(this.doneButton, () => this.close());
    pressable(this.revertButton, () => this.revert());
    pressable(this.fineChip, () => {
      this.fine = !this.fine;
      this.sync();
    });
    pressable(this.minus, () => this.stepBy(-1));
    pressable(this.plus, () => this.stepBy(1));
    pressable(this.keyboardButton, () => this.startTyping());
    // the sign button keeps the field's focus, so the keyboard stays up
    this.signButton.addEventListener("pointerdown", (e) => e.preventDefault());
    pressable(this.signButton, () => this.flipSign());
    this._bindField();
    this.root.addEventListener("keydown", (e) => this._onKey(e));
  }

  static define(): UIBaseDefinition {
    return {
      tagname    : "slider-panel-x",
      style      : "numslider_touch",
      parentStyle: "button",
      theme: {
        PanelBG         : t.color,
        PanelBorder     : t.boxborder,
        PanelShadow     : t.string,
        PanelPadding    : t.number,
        PanelRowGap     : t.number,
        PanelMaxWidth   : t.number,
        PanelAnchorGap  : t.number,
        PanelEdge       : t.number,
        TitleText       : t.font,
        BigValueText    : t.font,
        UnitText        : t.font,
        CaptionText     : t.font,
        InsetBG         : t.color,
        FocusBorderColor: t.color,
        ToggleBG        : t.color,
        ToggleOnBG      : t.color,
        ToggleOnText    : t.color,
        ToggleHeight    : t.number,
        ToggleHitHeight : t.number,
        StepSize        : t.number,
        StepText        : t.font,
        PressedBG       : t.color,
        DisabledText    : t.color,
      },
    };
  }

  /** The name of the widget a panel of several values edits, such as a vector's. */
  groupName(): string | undefined {
    if (this.targets.length < 2) {
      return undefined;
    }
    const name = (this.target.owner as unknown as { name?: unknown }).name;
    return typeof name === "string" && name ? name : undefined;
  }

  /** The value the panel edits now. */
  get target(): SliderTarget {
    return this.targets[this.index];
  }

  /**
   * Opens a floating panel for `targets` on `index`, anchored to `anchor`. Any other open panel
   * closes first. The session starts here: a new undo step, and the interactive bracket.
   */
  static open(targets: SliderTarget[], index: number, anchor: PanelAnchor): SliderPanel {
    openPanel?.close();
    const panel = UIBase.createElement("slider-panel-x") as unknown as SliderPanel;
    panel.targets = targets;
    panel.index = index;
    panel.anchor = anchor;
    panel.opening = targets.map((target) => target.value);

    const owner = targets[index].owner;
    owner.beginUndoStep();
    owner.beginPathInteractive();

    const popup = SliderPanel.makePopup(anchor);
    panel.popup = popup;
    popup.frameless = true;
    popup.setCSS();
    popup.swallowOutsidePress((path) =>
      path.some(
        (node) =>
          node instanceof HTMLElement &&
          node.tagName === "NUMSLIDER-TRIGGER-X" &&
          (node as unknown as PanelAnchor) !== anchor
      )
    );
    popup.ignoreOutsidePress = () => panel.drag !== undefined;
    popup.escapeCloses = () => panel.drag === undefined && !panel.editing;
    const onRemove = popup.onRemove;
    popup.onRemove = () => {
      onRemove?.();
      // a popup taken down from outside (Escape, a press outside) ends the session too
      panel.close();
    };
    popup.add(panel as unknown as UIBase);
    panel.ctx = anchor.ctx as never;
    panel.checkInit();
    openPanel = panel;
    panel._watch();
    anchor.setOpen(true);
    panel.sync();
    panel.place();
    panel.root.focus();
    return panel;
  }

  /**
   * The panel's controls drawn in place, for a slider that already sits in a popup. Each drag,
   * step and typed value there is its own undo step, as on the desktop.
   */
  static inline(target: SliderTarget): SliderPanel {
    const panel = UIBase.createElement("slider-panel-x") as unknown as SliderPanel;
    panel.mode = "body";
    panel.targets = [target];
    panel.index = 0;
    panel.opening = [target.value];
    panel.ctx = target.slider.ctx as never;
    panel.checkInit();
    panel._watch();
    panel.sync();
    return panel;
  }

  /** Stops an inline panel hearing its slider, once the slider stops drawing it. */
  dispose() {
    this._finishDrag();
    for (const stop of this.stops.splice(0)) {
      stop();
    }
    this.closed = true;
  }

  init() {
    super.init();
    this.setCSS();
  }

  private _watch() {
    for (const target of this.targets) {
      this.stops.push(
        watchSlider(target.slider, (event) => {
          if (event === "changed") {
            this.sync();
          } else if (this.mode === "floating") {
            // the slider left the document or its path stopped resolving
            this.close();
          }
        })
      );
    }
    const stack = (this.ctx as { toolstack?: { addHistoryListener?(f: () => void): () => void } })
      ?.toolstack;
    if (this.mode === "floating" && stack?.addHistoryListener) {
      this.stops.push(stack.addHistoryListener(() => this.close()));
    }
    const view = window.visualViewport;
    if (this.mode === "floating" && view?.addEventListener) {
      const place = () => this.place();
      view.addEventListener("resize", place);
      view.addEventListener("scroll", place);
      this.stops.push(() => {
        view.removeEventListener("resize", place);
        view.removeEventListener("scroll", place);
      });
    }
  }

  /** Puts the panel by its trigger, or on the keyboard while typing. */
  place() {
    if (this.mode !== "floating" || !this.popup || !this.anchor) {
      return;
    }
    const view = visibleRect();
    const a = this.anchor.getBoundingClientRect();
    const anchor: PlaceRect = { left: a.left, top: a.top, width: a.width, height: a.height };
    const height = this.root.getBoundingClientRect().height;
    const p = placePanel(anchor, height, view, {
      maxWidth: themeNum(this, "PanelMaxWidth", 360),
      gap     : themeNum(this, "PanelAnchorGap", 4),
      edge    : themeNum(this, "PanelEdge", 8),
      pinned  : this.editing,
    });
    this.style.width = p.width + "px";
    // the popup pads its contents; the place is the panel's, not the popup's
    const inner = this.getBoundingClientRect();
    const outer = this.popup.getBoundingClientRect();
    this.popup.style.left = p.left - (inner.left - outer.left) + "px";
    this.popup.style.top = p.top - (inner.top - outer.top) + "px";
  }

  setCSS() {
    super.setCSS();
    const pad = themeNum(this, "PanelPadding", 12);
    const gap = themeNum(this, "PanelRowGap", 8);
    const stepSize = themeNum(this, "StepSize", 44);
    const border = this.getDefault("PanelBorder") as
      { color?: string; width?: number; radius?: number } | undefined;
    const floating = this.mode === "floating";
    const inset = String(this.getDefault("InsetBG"));
    const edge = border?.color ?? "grey";
    const radius = border?.radius ?? 3;

    this.style.display = "block";
    css(this.root, {
      display      : "flex",
      flexDirection: "column",
      gap          : gap + "px",
      boxSizing    : "border-box",
      padding      : floating ? pad + "px" : "0",
      background   : floating ? String(this.getDefault("PanelBG")) : "transparent",
      border       : floating ? `${border?.width ?? 1}px solid ${edge}` : "none",
      borderRadius : radius + "px",
      boxShadow    : floating ? String(this.getDefault("PanelShadow")) : "none",
      outline      : "none",
      font         : fontCSS(this, "CaptionText"),
      userSelect   : "none",
    });
    const row = { display: "flex", alignItems: "center", gap: gap + "px" };
    css(this.head, { ...row, minHeight: "44px", display: floating ? "flex" : "none" });
    css(this.titleText, {
      font      : fontCSS(this, "TitleText"),
      whiteSpace: "nowrap",
      overflow  : "hidden",
    });
    const button = {
      height        : "44px",
      minWidth      : "44px",
      boxSizing     : "border-box",
      display       : "inline-flex",
      alignItems    : "center",
      justifyContent: "center",
      padding       : "0 16px",
      border        : `1px solid ${edge}`,
      borderRadius  : radius + "px",
      background    : String(this.getDefault("ToggleBG")),
      font          : fontCSS(this, "TitleText").replace(/\b(bold|600)\b/, "normal"),
      cursor        : "pointer",
      touchAction   : "manipulation",
    };
    css(this.doneButton, button);
    css(this.revertButton, {
      ...button,
      background         : "transparent",
      borderColor        : "transparent",
      padding            : "0 8px",
      textDecoration     : "underline",
      textUnderlineOffset: "3px",
      font               : fontCSS(this, "CaptionText"),
    });
    css(this.switcher, {
      display        : "none",
      gridAutoFlow   : "column",
      gridAutoColumns: "1fr",
      height         : "44px",
      border         : `1px solid ${edge}`,
      borderRadius   : radius + "px",
      overflow       : "hidden",
    });
    css(this.valueRow, { ...row, minHeight: "52px" });
    css(this.field, {
      font              : fontCSS(this, "BigValueText"),
      width             : "138px",
      minWidth          : "0",
      flex              : "0 1 auto",
      padding           : "6px 10px",
      boxSizing         : "border-box",
      borderRadius      : radius + "px",
      border            : `1px solid ${edge}`,
      background        : inset,
      color             : "inherit",
      outline           : "none",
      fontVariantNumeric: "tabular-nums",
    });
    css(this.unit, { font: fontCSS(this, "UnitText"), marginLeft: "-4px" });
    css(this.keyboardButton, { ...button, padding: "0 12px" });
    css(this.signButton, { ...button, padding: "0", width: "44px" });
    css(this.bodyRow, {
      display            : "grid",
      gridTemplateColumns: `${stepSize}px 1fr ${stepSize}px`,
      gap                : "6px",
      alignItems         : "center",
    });
    const step = {
      ...button,
      height : themeNum(this, "RulerHeight", 56) + "px",
      padding: "0",
      font   : fontCSS(this, "StepText"),
    };
    css(this.minus, step);
    css(this.plus, step);
    css(this.foot, { ...row, minHeight: themeNum(this, "ToggleHitHeight", 44) + "px" });
    const toggleH = themeNum(this, "ToggleHeight", 36);
    css(this.fineChip, {
      ...button,
      height      : toggleH + "px",
      borderRadius: toggleH / 2 + "px",
      padding     : "0 14px",
      font        : fontCSS(this, "CaptionText").replace(/\d+px/, "14px"),
    });
    css(this.caption, { font: fontCSS(this, "CaptionText"), textAlign: "right" });
    this.sync();
  }

  /** Shows the target's value and state, unless a drag or a typed edit holds them. */
  sync() {
    const target = this.target;
    if (!target || this.closed) {
      return;
    }
    const value = target.value;
    const disabled = target.disabled;
    this.titleText.textContent = this.groupName() ?? target.name;
    this.root.setAttribute("aria-label", target.name);
    this.root.title = target.slider.title ?? "";

    if (!this.editing) {
      const { number, unit } = splitUnit(target.text(value));
      this.field.value = number;
      this.unit.textContent = unit;
    }
    const typable = target.hasTextBox || this.editing;
    this.field.readOnly = !typable || disabled;
    this.field.tabIndex = typable ? 0 : -1;
    this.field.style.pointerEvents = typable ? "auto" : "none";
    const edge = (this.getDefault("PanelBorder") as { color?: string } | undefined)?.color;
    const focus = String(this.getDefault("FocusBorderColor"));
    this.field.style.border = !typable
      ? "1px solid transparent"
      : this.editing
        ? `2px solid ${focus}`
        : `1px solid ${edge ?? "grey"}`;
    this.field.style.background = typable ? String(this.getDefault("InsetBG")) : "transparent";
    this.field.inputMode = inputModeFor(target);
    this.keyboardButton.style.display =
      target.hasTextBox || this.mode === "body" || this.editing ? "none" : "";
    const [lo] = target.range;
    this.signButton.style.display = this.editing && lo < 0 ? "" : "none";

    const changed = this.targets.some((t2, i) => t2.value !== this.opening[i]);
    this.revertButton.style.display = changed && this.mode === "floating" ? "" : "none";
    // with several values the opening is no one number
    this.revertButton.textContent =
      this.targets.length > 1
        ? "Revert"
        : `Revert to ${splitUnit(target.text(this.opening[this.index] ?? value)).number}`;

    this._syncSwitcher();
    this._syncBody(value);

    const [rlo, rhi] = target.range;
    const s = target.shownStep;
    this.minus.textContent = stepLabel(-s, target);
    this.plus.textContent = stepLabel(s, target);
    // a long step ("+0.05") drops to the caption's size, so it fits the 44 px button
    for (const button of [this.minus, this.plus]) {
      button.style.fontSize = (button.textContent ?? "").length > 3 ? "15px" : "";
    }
    this.minus.setAttribute("aria-label", `Decrease by ${stepLabel(s, target, true)}`);
    this.plus.setAttribute("aria-label", `Increase by ${stepLabel(s, target, true)}`);
    setDisabled(this.minus, disabled || value <= rlo);
    setDisabled(this.plus, disabled || value >= rhi);
    setDisabled(this.fineChip, disabled);
    setDisabled(this.keyboardButton, disabled);
    this.fineChip.setAttribute("aria-pressed", String(this.fine));
    this.fineChip.style.background = String(this.getDefault(this.fine ? "ToggleOnBG" : "ToggleBG"));
    this.fineChip.style.color = this.fine ? String(this.getDefault("ToggleOnText")) : "";

    let caption = rangeCaption(target, value);
    if (disabled) {
      const tag = getMeta(target.slider as unknown as MetaOwner, StdUXMeta);
      caption = tag?.refusal?.reason ?? "Unavailable";
    } else if (this.editing) {
      caption = `${rangeCaption(target, Number.NaN)}. Enter or Done applies it.`;
    }
    this.caption.textContent = caption;
    this.bodyRow.style.display = this.editing ? "none" : "grid";
    this.fineChip.style.visibility = this.editing ? "hidden" : "";
    this.foot.style.display = this.mode === "body" ? "none" : "flex";
  }

  private _syncSwitcher() {
    const show = this.targets.length > 1;
    this.switcher.style.display = show ? "grid" : "none";
    if (!show) {
      return;
    }
    if (this.switcher.childElementCount !== this.targets.length) {
      this.switcher.replaceChildren(
        ...this.targets.map((_target, i) => {
          const seg = el("div");
          seg.setAttribute("role", "tab");
          pressable(seg, () => this.switchTo(i));
          return seg;
        })
      );
    }
    const edge =
      (this.getDefault("PanelBorder") as { color?: string } | undefined)?.color ?? "grey";
    this.targets.forEach((target, i) => {
      const seg = this.switcher.children[i] as HTMLElement;
      const on = i === this.index;
      const label = el("span");
      const shown = el("span");
      label.textContent = target.label;
      shown.textContent = splitUnit(target.text()).number;
      seg.replaceChildren(label, shown);
      seg.setAttribute("aria-selected", String(on));
      css(seg, {
        display           : "flex",
        flexDirection     : "column",
        alignItems        : "center",
        justifyContent    : "center",
        lineHeight        : "1.15",
        background        : String(this.getDefault(on ? "ToggleOnBG" : "ToggleBG")),
        color             : on ? String(this.getDefault("ToggleOnText")) : "",
        borderLeft        : i ? `1px solid ${edge}` : "none",
        font              : fontCSS(this, "CaptionText").replace(/\d+px/, "14px"),
        fontVariantNumeric: "tabular-nums",
        whiteSpace        : "nowrap",
        overflow          : "hidden",
      });
    });
  }

  private _syncBody(value: number) {
    const target = this.target;
    const kind = target.body;
    if (kind === "ruler" && !this.ruler) {
      this.track?.remove();
      this.track = undefined;
      this.ruler = UIBase.createElement("slider-ruler-x") as unknown as SliderRuler;
      this.ruler.addEventListener("pointerdown", (e) => this._startDrag(e, "ruler"));
      this.bodyRow.insertBefore(this.ruler, this.plus);
      this.ruler.ctx = this.ctx as never;
      this.ruler.checkInit();
    } else if (kind === "track" && !this.track) {
      this.ruler?.remove();
      this.ruler = undefined;
      this.track = UIBase.createElement("slider-track-x") as unknown as SliderTrack;
      this.track.addEventListener("pointerdown", (e) => this._startDrag(e, "track"));
      this.bodyRow.insertBefore(this.track, this.plus);
      this.track.ctx = this.ctx as never;
      this.track.checkInit();
    }
    const [lo, hi] = target.range;
    if (this.ruler) {
      this.ruler.limit = value <= lo ? "min" : value >= hi ? "max" : undefined;
      if (this.drag === undefined) {
        this.ruler.offset = this.offset;
      }
    }
    if (this.track) {
      const { fraction, past } = trackFractionOf(target, value);
      this.track.fraction = fraction;
      this.track.past = past;
      const exp = target.slider.numeric.sliderDisplayExp;
      this.track.divisions =
        exp && exp !== 1 ? Array.from({ length: 8 }, (_v, i) => Math.pow(i / 7, exp)) : [];
    }
  }

  /** Switches the panel to another component; the session and Fine carry over. */
  switchTo(index: number) {
    if (index === this.index || this.drag !== undefined) {
      return;
    }
    this._commitField();
    this.index = index;
    this.sync();
  }

  /** Steps the value once, by the shown step. */
  stepBy(sign: number) {
    const target = this.target;
    if (target.disabled) {
      return;
    }
    if (this.mode === "body") {
      target.owner.beginUndoStep();
    }
    target.write(target.clamp(target.value + sign * target.shownStep));
    if (this.mode === "body") {
      target.owner.undoBreakPoint();
    }
    this.sync();
  }

  private _startDrag(e: PointerEvent, kind: "ruler" | "track") {
    const target = this.target;
    if (e.button || target.disabled || this.drag !== undefined || this.editing) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const ctx = (this.ctx ?? target.slider.ctx) as IContextBase | undefined;
    if (!ctx?.toolstack) {
      return;
    }
    if (this.mode === "body") {
      target.owner.beginUndoStep();
      target.owner.beginPathInteractive();
    }
    const host = this as unknown as SliderDragHost;
    const ruler = kind === "ruler";
    const op = ruler ? new SliderRulerOp() : new SliderTrackOp();
    const drag = ruler ? new SliderRulerHandler(host, e) : new SliderTrackHandler(host, e);
    this.drag = drag;
    // a quick tap can lift before the drag starts, and would leave nothing to hear the release
    const lift = (up: PointerEvent) => {
      if (up.pointerId === e.pointerId && !drag.running) {
        drag.liftedEarly = true;
      }
    };
    window.addEventListener("pointerup", lift, { capture: true, once: true });
    void ctx.toolstack.execTool(ctx as never, op as never, e, { handler: drag }).then(
      () => window.removeEventListener("pointerup", lift, true),
      () => {
        window.removeEventListener("pointerup", lift, true);
        this.dragEnded(false);
      }
    );
  }

  /** Shows a value while a drag runs. */
  dragShow(value: number, offset?: number) {
    if (offset !== undefined) {
      this.offset = offset;
      if (this.ruler) {
        this.ruler.offset = offset;
      }
    }
    const { number, unit } = splitUnit(this.target.text(value));
    this.field.value = number;
    this.unit.textContent = unit;
    this._syncBody(value);
  }

  trackFraction(clientX: number): number {
    return this.track?.fractionAt(clientX) ?? 0;
  }

  trackLength(): number {
    return this.track?.barLength() ?? 1;
  }

  dragEnded(cancelled: boolean) {
    if (this.drag === undefined) {
      return;
    }
    this.drag = undefined;
    if (this.mode === "body") {
      this.target.owner.endPathInteractive(cancelled);
      this.target.owner.undoBreakPoint();
    }
    this.sync();
  }

  private _bindField() {
    const field = this.field;
    field.addEventListener("focus", () => {
      if (field.readOnly) {
        return;
      }
      this.editing = true;
      this.aborted = false;
      this.typedSinceFocus = false;
      this.field.value = this.target.editText();
      this.unit.textContent = "";
      field.select();
      this._typed("slidertypedbegin");
      this.sync();
      this.place();
    });
    field.addEventListener("input", () => {
      if (!this.typedSinceFocus) {
        this.typedSinceFocus = true;
        this._typed("slidertypedbegin");
      }
    });
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (this._commitField()) {
          field.blur();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.aborted = true;
        field.blur();
      }
    });
    field.addEventListener("blur", () => {
      if (!this.editing) {
        return;
      }
      if (!this.aborted) {
        this._commitField();
      }
      this._endTyping();
    });
  }

  private _endTyping() {
    this.editing = false;
    this.aborted = false;
    this.sync();
    this.place();
  }

  /** Focuses the field for typing, which raises the on-screen keyboard. */
  startTyping() {
    if (this.target.disabled) {
      return;
    }
    this.field.readOnly = false;
    this.field.tabIndex = 0;
    this.field.style.pointerEvents = "auto";
    this.field.focus();
  }

  private flipSign() {
    const text = this.field.value.trim();
    this.field.value = text.startsWith("-") || text.startsWith("−") ? text.slice(1) : "-" + text;
  }

  /**
   * Writes the typed value, once. A value that does not parse flashes the field and returns false.
   * A commit after Escape (or with nothing being typed) does nothing.
   */
  private _commitField(): boolean {
    if (!this.editing || this.aborted) {
      return true;
    }
    const target = this.target;
    const value = target.parse(this.field.value.replace("−", "-"));
    if (!Number.isFinite(value)) {
      this._flash();
      return false;
    }
    const clamped = target.clamp(value);
    const event = new CustomEvent("slidertypedcommit", {
      detail    : { value: clamped },
      cancelable: true,
    });
    const accepted = target.outer.dispatchEvent(event);
    if (accepted && clamped !== target.value) {
      if (this.mode === "body") {
        target.owner.beginUndoStep();
      }
      target.write(clamped);
      if (this.mode === "body") {
        target.owner.undoBreakPoint();
      }
    }
    this.field.value = target.editText(target.value);
    // further keys start another typed value
    this.aborted = false;
    return true;
  }

  private _flash() {
    const field = this.field;
    field.style.borderColor = "rgb(200, 40, 40)";
    setTimeout(() => this.sync(), 400);
  }

  private _typed(type: "slidertypedbegin") {
    this.target.outer.dispatchEvent(new CustomEvent(type));
  }

  private _onKey(e: KeyboardEvent) {
    if (e.key === "Tab") {
      // Tab cycles inside the panel
      const stops: HTMLElement[] = [
        this.revertButton,
        this.doneButton,
        this.field,
        this.keyboardButton,
        this.minus,
        this.plus,
        this.fineChip,
      ].filter((n) => n.style.display !== "none" && n.tabIndex >= 0);
      const at = stops.indexOf(this.shadow.activeElement as HTMLElement);
      const next = (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      stops[next]?.focus();
      e.preventDefault();
    }
  }

  /** Writes the values from the opening, ends the bracket as cancelled, and closes. */
  revert() {
    this._finishDrag();
    this.editing = false;
    this.targets.forEach((target, i) => {
      if (target.value !== this.opening[i]) {
        target.write(this.opening[i], false);
      }
    });
    this._end(true);
  }

  /** Closes the panel, keeping its values: a running drag and a typed edit commit first. */
  close() {
    if (this.closed) {
      return;
    }
    this._finishDrag();
    if (this.editing) {
      this._commitField();
      this.editing = false;
    }
    this._end(false);
  }

  private _finishDrag() {
    this.drag?.end();
    this.drag = undefined;
  }

  private _end(cancelled: boolean) {
    if (this.closed) {
      return;
    }
    this.closed = true;
    if (openPanel === (this as unknown as SliderPanel)) {
      openPanel = undefined;
    }
    for (const stop of this.stops.splice(0)) {
      stop();
    }
    if (this.mode === "floating") {
      const owner = this.target.owner;
      owner.endPathInteractive(cancelled);
      owner.undoBreakPoint();
    }
    const popup = this.popup;
    this.popup = undefined;
    if (popup && !popup.done) {
      popup.onRemove = undefined;
      popup.end();
      // a popup the screen holds safe stays up; the panel leaves it anyway
      if (!popup.done) {
        popup.remove();
      }
    }
    this.anchor?.setOpen(false);
    this.anchor?.focusTrigger();
  }

  get isClosed() {
    return this.closed;
  }
}
UIBase.internalRegister(SliderPanel);

function setDisabled(node: HTMLElement, disabled: boolean) {
  node.setAttribute("aria-disabled", String(disabled));
  node.style.opacity = disabled ? "0.45" : "";
  node.style.pointerEvents = disabled ? "none" : "";
}

/** The on-screen keyboard a slider's field asks for, by its radix. */
function inputModeFor(target: SliderTarget): string {
  const { radix } = target;
  if (radix === 16) {
    return "text";
  }
  return radix === 2 || target.slider.integer ? "numeric" : "decimal";
}

function keyboardGlyph(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M3 6h18v12H3zM6 9h1M9 9h1M12 9h1M15 9h1M18 9h1M7 15h10");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.6");
  path.setAttribute("stroke-linecap", "round");
  svg.appendChild(path);
  return svg;
}
