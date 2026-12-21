// a finger on a tab bar; internal, since tabs/bar.ts imports it and the barrel does not re-export it

/** How long a finger rests on a tab before the tab can be dragged to a new place, in ms. */
export const LONG_PRESS_MS = 500;
/** How far a finger moves, in CSS pixels, before it is scrolling rather than pressing. */
const TOUCH_SLOP = 8;

/** Whether `el` is in the document with no ancestor, through shadow roots, set to display none. */
function isShown(el: Element): boolean {
  if (!el.isConnected) {
    return false;
  }
  let node: Node | null = el;
  while (node) {
    if (node instanceof Element && getComputedStyle(node).display === "none") {
      return false;
    }
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
  return true;
}

/** What a finger on a tab bar needs from the bar. */
export interface TouchTabBar {
  horiz: boolean;
  scrollPos: number;
  canvas: HTMLCanvasElement;
  setScroll(value: number): boolean;
  getDPI(): number;
}

/** What a finger that did not scroll turns into. */
export interface TouchTabActions {
  /** A finger lifted before the long press, having not moved: the down event, as a click. */
  tap(down: PointerEvent): void;
  /** A finger held still for {@link LONG_PRESS_MS}: the down event, to start a tab drag. */
  longPress(down: PointerEvent): void;
  /** The gesture is over, whatever came of it. */
  ended(): void;
}

/**
 * One finger on a tab bar. Moving it scrolls the bar by hand, since `touch-action: none` leaves
 * the browser nothing to scroll; lifting it without moving is a tap, and holding it still starts
 * a tab drag. The gesture ends at the first of those.
 */
export class TouchTabGesture {
  readonly pointerId: number;
  private readonly down: PointerEvent;
  private readonly start: number;
  private last: number;
  private scrolling = false;
  private timer: number | undefined;
  /** Set once the gesture has turned into something, so nothing else comes of it. */
  done = false;

  constructor(
    private readonly bar: TouchTabBar,
    down: PointerEvent,
    private readonly actions: TouchTabActions
  ) {
    this.pointerId = down.pointerId;
    this.down = down;
    this.start = this.last = this.along(down);
    this.timer = window.setTimeout(() => this.press(), LONG_PRESS_MS);
    // raw-listener: any other finger, on the bar or off it, means this one is not a press
    window.addEventListener("pointerdown", this.otherDown, true);

    try {
      bar.canvas.setPointerCapture(down.pointerId);
    } catch (error) {
      // a pointer that cannot be captured still reaches the canvas while it stays over it
    }
  }

  private along(e: PointerEvent) {
    return this.bar.horiz ? e.clientX : e.clientY;
  }

  private readonly otherDown = (e: PointerEvent) => {
    if (e.pointerId !== this.pointerId) {
      this.cancel();
    }
  };

  private press() {
    this.timer = undefined;
    if (this.done) {
      return;
    }
    // a bar taken away or hidden while the finger rested has nothing left to drag
    const shown = isShown(this.bar.canvas);
    this.end();
    if (shown) {
      this.actions.longPress(this.down);
    }
  }

  /** Scrolls the bar once the finger has moved past the slop. Answers whether `e` was ours. */
  move(e: PointerEvent): boolean {
    if (this.done || e.pointerId !== this.pointerId) {
      return false;
    }

    const along = this.along(e);
    if (!this.scrolling && Math.abs(along - this.start) > TOUCH_SLOP) {
      this.scrolling = true;
      this.clearTimer();
    }

    if (this.scrolling) {
      // the tabs follow the finger, so the offset into them moves against it
      this.bar.setScroll(this.bar.scrollPos - (along - this.last) * this.bar.getDPI());
    }
    this.last = along;
    return true;
  }

  /** Ends the gesture, as a tap if the finger never moved. Answers whether `e` was ours. */
  up(e: PointerEvent): boolean {
    if (this.done || e.pointerId !== this.pointerId) {
      return false;
    }

    const tap = !this.scrolling;
    this.end();
    if (tap) {
      this.actions.tap(this.down);
    }
    return true;
  }

  /** Ends the gesture with nothing coming of it. */
  cancel() {
    this.end();
  }

  private clearTimer() {
    if (this.timer !== undefined) {
      window.clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private end() {
    if (this.done) {
      return;
    }
    this.done = true;
    this.clearTimer();
    window.removeEventListener("pointerdown", this.otherDown, true);

    try {
      this.bar.canvas.releasePointerCapture(this.pointerId);
    } catch (error) {
      // nothing was captured
    }
    this.actions.ended();
  }
}

/** What {@link touchTabDown} needs from the bar beyond scrolling. */
export interface TouchTabOwner extends TouchTabBar {
  _touchGesture?: TouchTabGesture;
  _doclick(e: PointerEvent, allowMove?: boolean): void;
  _findCloseHit(x: number, y: number): unknown;
  _canvasCoords(e: PointerEvent): [number, number];
  isDead(): boolean;
}

/**
 * Starts a finger's gesture on a tab bar: it scrolls when it moves, opens a tab when lifted, and
 * starts a tab drag when held still, since a drag that began at once would leave nothing to
 * scroll with. A long press on a close X does nothing; a tap there closes the tab.
 */
export function touchTabDown(bar: TouchTabOwner, e: PointerEvent): TouchTabGesture | undefined {
  // a second finger belongs to the bar's two-finger swipe, and has already ended the first's
  if (!e.isPrimary) {
    return undefined;
  }
  const gesture = new TouchTabGesture(bar, e, {
    tap      : (down) => bar._doclick(down, false),
    longPress: (down) => {
      if (bar.isDead() || bar._findCloseHit(...bar._canvasCoords(down))) {
        return;
      }
      bar._doclick(down, true);
    },
    ended: () => {
      if (bar._touchGesture === gesture) {
        bar._touchGesture = undefined;
      }
    },
  });
  return gesture;
}
