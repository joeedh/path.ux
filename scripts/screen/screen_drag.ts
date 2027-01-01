import type { IContextBase } from "../core/context_base";
import { ToolHandler } from "../path-controller/toolsys/toolhandler";
import { keymap } from "../path-controller/util/simple_events";

/**
 * A drag that moves a part of the screen, such as a popup or a dock panel. It has no op, since no undo
 * step holds where those sit. Of the keys only Escape does anything, and it cancels.
 */
export class ScreenDrag<CTX extends IContextBase = IContextBase> extends ToolHandler<
  undefined,
  CTX
> {
  /**
   * Starts the drag without a press to capture, so `elem` and what is around it still hear the
   * pointer. `ctx` may be undefined, as a dock host's is before it joins a screen.
   */
  startFrom(elem: Element, ctx: CTX | undefined): void {
    void this.start(ctx as CTX, { elem });
  }

  override on_keydown(e: KeyboardEvent): unknown {
    if (e.keyCode === keymap["Escape"]) {
      this.end(true);
    }
    return undefined;
  }

  /** Ends the drag once. A subclass puts what it cleans up in `onEnd`. */
  override end(cancelled = false): void {
    if (this.ended) {
      return;
    }
    super.end(cancelled);
    this.onEnd(cancelled);
  }

  /** Runs once the drag has given the input back. */
  protected onEnd(_cancelled: boolean): void {}
}
