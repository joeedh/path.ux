import * as ui_base from "../core/ui_base";
import { UndoFlags } from "../path-controller/toolsys/toolop";
import { keymap } from "../util/simple_events";
import { ToolTip } from "../widgets/ui_widgets2";
import type { IContextBase } from "../core/context_base";
import type { Screen } from "./FrameManager";
import { ToolBase } from "./FrameManager_ops";

/**
 * Returns the innermost element under the pointer that carries a `title`, descending through
 * shadow roots.
 *
 * `screen.pickElement` is not used here because it returns the innermost `UIBase`. An app whose
 * panes draw raw DOM inside a shadow root puts most of its tooltips on plain elements, which that
 * result never reaches. Keeping the last titled node found on the way down also means a widget
 * with untitled innards falls back to the widget's own title.
 */
function pickDescribed(x: number, y: number): Element | undefined {
  let node: Element | null = document.elementFromPoint(x, y);
  let found: Element | undefined;
  const seen = new Set<Element>();

  while (node && !seen.has(node)) {
    seen.add(node);

    if (typeof (node as HTMLElement).title === "string" && (node as HTMLElement).title) {
      found = node;
    }

    const root = (node as unknown as { shadow?: ShadowRoot }).shadow ?? node.shadowRoot;
    node = root ? root.elementFromPoint(x, y) : null;
  }

  return found;
}

/** How long a tooltip stays up once nothing is holding it, in milliseconds. */
const LINGER_MS = 30000;

/**
 * Closes the tooltip that `lingerTooltip` is currently keeping up, clearing its listener and
 * timer as well. Undefined when no tooltip is lingering. Only one lingers at a time, so
 * `lingerTooltip` calls this before it starts another.
 */
let lingering: { close: () => void } | undefined;

/** Take down a lingering tooltip, if there is one. Safe to call when there is not. */
function endLingeringTooltip(): void {
  lingering?.close();
}

/**
 * Keeps `tip` on screen after the pointers that raised it have lifted. It closes on the following
 * pointerdown, or after `LINGER_MS` (whichever comes first).
 *
 * Note: does not inhibit the event from reaching other consumers.
 */
function lingerTooltip(tip: { end(): void }): void {
  endLingeringTooltip();

  const close = () => {
    window.removeEventListener("pointerdown", onDown, true);
    clearTimeout(timer);
    if (lingering === entry) {
      lingering = undefined;
    }
    tip.end();
  };

  const onDown = () => close();
  const entry = { close };

  window.addEventListener("pointerdown", onDown, { capture: true, passive: true });
  const timer = setTimeout(close, LINGER_MS);

  lingering = entry;
}

export class ToolTipViewer<CTX extends IContextBase = IContextBase> extends ToolBase<CTX> {
  tooltip: ToolTip<CTX> | undefined;
  element: Element | undefined;
  override changesLayout = false;

  /** Pointer ids currently down. */
  private down = new Set<number>();
  /**
   * detected via the presence of multiple pointer ids.
   */
  private multitouch = false;

  constructor(screen: Screen<CTX>) {
    super(screen);

    this.tooltip = undefined;
    this.element = undefined;

    // Close any lingering tooltip
    endLingeringTooltip();
  }

  static tooldef() {
    return {
      uiname     : "Help Tool",
      toolpath   : "screen.help_picker",
      icon       : ui_base.Icons.HELP,
      description: "view tooltips",
      is_modal   : true,
      undoflag   : UndoFlags.NO_UNDO,
      flag       : 0,
      inputs     : {},
      outputs    : {},
    };
  }

  override on_pointermove(e: PointerEvent) {
    this.pick(e);
  }

  on_pointerdown(e: PointerEvent) {
    this.down.add(e.pointerId);
    if (this.down.size > 1) {
      this.multitouch = true;
    }
    this.pick(e);
  }

  /**
   * Lifting off a titled element closes that tooltip and leaves the tool running, so a touch user
   * can press one control after another without re-arming. Lifting off empty space ends the tool,
   * which is how a touch user leaves it — a phone has no Escape key.
   *
   * A two-finger gesture is the exception, and the only case where the tooltip outlives the press.
   * A tooltip held with one finger sits under the hand that raised it, so lifting to read it would
   * close it under the rule above. When the last of two or more fingers comes up, the tool ends and
   * passes the tooltip to {@link lingerTooltip}, which keeps it up for `LINGER_MS`. The tool stops
   * being modal instead of holding the tooltip, so the press that dismisses it is not blocked.
   */
  override on_pointerup(e: PointerEvent) {
    this.down.delete(e.pointerId);

    if (this.multitouch && this.tooltip !== undefined) {
      // The gesture ends when the last finger lifts; while one is still down, nothing changes.
      if (this.down.size === 0) {
        this.strand();
      }
    } else if (this.element === undefined) {
      this.finish();
    } else {
      this.clear();
    }

    e.preventDefault();
    e.stopPropagation();
  }

  /** Hands the tooltip to {@link lingerTooltip} and ends the tool. */
  private strand() {
    const tip = this.tooltip;
    // Cleared before `finish` so the `clear` it calls does not end the tooltip being handed off.
    this.tooltip = undefined;
    this.element = undefined;
    this.multitouch = false;
    this.down.clear();

    this.finish();

    if (tip) {
      lingerTooltip(tip);
    }
  }

  override finish() {
    this.clear();
    super.finish();
  }

  /** Ends the current tooltip. */
  clear() {
    this.tooltip?.end();
    this.tooltip = undefined;
    this.element = undefined;
  }

  override on_keydown(e: KeyboardEvent) {
    switch (e.keyCode) {
      case keymap.Escape:
      case keymap.Enter:
      case keymap.Space:
        this.finish();
        break;
    }
  }

  pick(e: PointerEvent) {
    const x = e.x;
    const y = e.y;

    const ele = pickDescribed(x, y);

    if (ele !== this.element) {
      // Moving to a different element (or to one with no title) ends the current tooltip first.
      this.clear();

      if (ele) {
        this.element = ele;
        this.tooltip = ToolTip.show((ele as HTMLElement).title, this.screen, x, y, Infinity);
      }
    }

    e.preventDefault();
    e.stopPropagation();
  }
}
