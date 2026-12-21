import * as ui_base from "../core/ui_base";
import { UndoFlags } from "../path-controller/toolsys/toolop";
import { keymap } from "../util/simple_events";
import { ToolTip } from "../widgets/ui_widgets2";
import type { IContextBase } from "../core/context_base";
import type { Screen } from "./FrameManager";
import { ToolBase } from "./FrameManager_ops";
import { getMeta, PathToolMeta, StdUXMeta, type MetaOwner } from "../core/base/ui_meta_tags";

/**
 * Returns the innermost element under the pointer that carries a `title`, descending through
 * shadow roots.
 *
 * `screen.pickElement` is not used here because it returns the innermost `UIBase`. An app whose
 * panes draw raw DOM inside a shadow root puts most of its tooltips on plain elements, which that
 * result never reaches. Keeping the last titled node found on the way down also means a widget
 * with untitled innards falls back to the widget's own title.
 */
export function pickDescribed(x: number, y: number): Element | undefined {
  let node: Element | null = document.elementFromPoint(x, y);
  let found: Element | undefined;
  const seen = new Set<Element>();

  while (node && !seen.has(node)) {
    seen.add(node);

    // a tag with nothing to show is passed over: an enabled control with only a refusal
    if (describes(node)) {
      found = node;
    }

    const root = (node as unknown as { shadow?: ShadowRoot }).shadow ?? node.shadowRoot;
    node = root ? root.elementFromPoint(x, y) : null;
  }

  return found;
}

// the meta tag of a control that describes itself, or undefined
function metaOf(node: Element): StdUXMeta | undefined {
  const tag = getMeta(node as MetaOwner, StdUXMeta);
  return tag?.description || tag?.refusal ? tag : undefined;
}

// what the picker can say about an element: its meta tag, or else its title
function helpOf(node: Element): StdUXMeta | string | undefined {
  const title = (node as HTMLElement).title;
  return metaOf(node) ?? (typeof title === "string" && title ? title : undefined);
}

// a tag's lines that need no hotkey lookup: the description, and a disabled control's refusal
function tagLines(help: StdUXMeta): string[] {
  const lines: string[] = [];
  if (help.description) {
    lines.push(help.description);
  }
  const refusal = help.enabled ? undefined : help.refusal;
  if (refusal?.reason) {
    lines.push(`Unavailable: ${refusal.reason}`);
  }
  return lines;
}

// whether `node` has help to show, short of a hotkey, which is looked up only for the node picked
function describes(node: Element): boolean {
  const help = helpOf(node);
  if (help === undefined || typeof help === "string") {
    return help !== undefined;
  }
  return tagLines(help).length > 0 || !!(node as HTMLElement).title;
}

/**
 * The help for `node`: from its meta tag, the description, why it refuses while it is disabled,
 * and the hotkey of its tool; from its `title` when it has no tag.
 */
export function helpText(node: Element, ctx: IContextBase | undefined): string {
  const help = helpOf(node);
  if (help === undefined || typeof help === "string") {
    return help ?? "";
  }

  const lines = tagLines(help);
  const tool = help.tools.find((t): t is PathToolMeta => t instanceof PathToolMeta);
  const path = tool?.fullPath ?? tool?.classPath;
  const api = (ctx as { api?: { getToolPathHotkey(ctx: unknown, path: string): unknown } })?.api;
  const hotkey = path === undefined ? undefined : api?.getToolPathHotkey(ctx, path);
  if (typeof hotkey === "string" && hotkey) {
    lines.push(`Shortcut: ${hotkey}`);
  }
  // an enabled control whose tag holds only a refusal shows its title instead
  const title = (node as HTMLElement).title;
  return lines.length > 0 ? lines.join("\n") : typeof title === "string" ? title : "";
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

/**
 * What an app hears of one run of the help picker, such as to explain the picker to someone who
 * has not used it. It cannot change what the picker does.
 */
export interface HelpPickerWatcher {
  /** Help for `element` came up, raised by a finger where `touch` is set. */
  shown?(element: Element, touch: boolean): void;
  /** The help that was up went away, or was left up by itself as the picker ended. */
  hidden?(): void;
  /** The picker ended. This comes once, after the last `hidden`. */
  ended?(): void;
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

  constructor(
    screen: Screen<CTX>,
    private watcher?: HelpPickerWatcher
  ) {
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
   * A cancelled finger (the browser took it for a scroll, say) is forgotten, and its tooltip
   * closed. The tool stays up for the next press.
   */
  on_pointercancel(e: PointerEvent) {
    this.down.delete(e.pointerId);
    if (this.down.size === 0) {
      this.multitouch = false;
    }
    this.clear();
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

    if (tip) {
      this.watcher?.hidden?.();
    }
    this.finish();

    if (tip) {
      lingerTooltip(tip);
    }
  }

  override finish() {
    const watcher = this.watcher;
    this.clear();
    this.watcher = undefined;
    super.finish();
    watcher?.ended?.();
  }

  /** Ends the current tooltip. */
  clear() {
    const shown = this.tooltip !== undefined;
    this.tooltip?.end();
    this.tooltip = undefined;
    this.element = undefined;
    if (shown) {
      this.watcher?.hidden?.();
    }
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
        const touch = e.pointerType === "touch";
        const text = helpText(ele, this.screen.ctx);
        this.tooltip = ToolTip.show(text, this.screen, x, y, Infinity, touch);
        this.watcher?.shown?.(ele, touch);
      }
    }

    e.preventDefault();
    e.stopPropagation();
  }
}
