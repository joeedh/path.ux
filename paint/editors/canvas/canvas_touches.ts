import type { HandedPointer } from "path.ux";

// the touches down on one canvas, so that a second one with nothing running starts a pinch

/**
 * Follows the touch pointers pressed on a canvas until they lift. Their moves, releases and
 * cancels are heard on the window, since a modal op may hold the pointer meanwhile.
 */
export class CanvasTouches {
  private readonly _down = new Map<number, HandedPointer>();
  private _on = false;

  private readonly _move = (e: PointerEvent) => {
    const touch = this._down.get(e.pointerId);
    if (touch) {
      touch.x = e.clientX;
      touch.y = e.clientY;
    }
  };

  private readonly _lift = (e: PointerEvent) => {
    this._down.delete(e.pointerId);
  };

  /** Starts or stops hearing the window. Stopping forgets every touch. */
  listen(on: boolean) {
    if (this._on === on) {
      return;
    }
    this._on = on;
    const options = { capture: true, passive: true };
    if (on) {
      // raw-listener: follows each touch while a modal op may hold it, for the pinch's start
      window.addEventListener("pointermove", this._move, options);
      // raw-listener: a lifted touch is forgotten
      window.addEventListener("pointerup", this._lift, options);
      // raw-listener: a cancelled touch is forgotten
      window.addEventListener("pointercancel", this._lift, options);
    } else {
      window.removeEventListener("pointermove", this._move, options);
      window.removeEventListener("pointerup", this._lift, options);
      window.removeEventListener("pointercancel", this._lift, options);
    }
    if (!on) {
      this._down.clear();
    }
  }

  /**
   * Notes the touch press `e`, and answers the touch that was already down, if one was. A press
   * that is not a touch is not noted.
   */
  press(e: PointerEvent): HandedPointer | undefined {
    if (e.pointerType !== "touch") {
      return undefined;
    }
    const first = [...this._down.values()].find((t) => t.pointerId !== e.pointerId);
    this._down.set(e.pointerId, {
      pointerId  : e.pointerId,
      pointerType: e.pointerType,
      x          : e.clientX,
      y          : e.clientY,
    });
    return first;
  }

  /** The touch with id `pointerId`, while it is down. */
  get(pointerId: number): HandedPointer | undefined {
    return this._down.get(pointerId);
  }
}
