/** A view the frame loop draws. */
export interface FrameView {
  /** A string that changes whenever the view must be drawn again. */
  drawKey(): string;
  draw(): void;
  /** False once the view has left the page, which removes it from the loop. */
  readonly isConnected: boolean;
}

const views = new Set<FrameView>();
const lastKeys = new WeakMap<FrameView, string>();
let running = false;

function frame() {
  for (const view of views) {
    if (!view.isConnected) {
      views.delete(view);
      continue;
    }

    const key = view.drawKey();
    if (key !== lastKeys.get(view)) {
      lastKeys.set(view, key);
      view.draw();
    }
  }

  if (views.size > 0) {
    requestAnimationFrame(frame);
  } else {
    running = false;
  }
}

/** Adds a view to the app's one animation-frame loop. Adding a view twice does nothing. */
export function addFrameView(view: FrameView) {
  if (views.has(view)) {
    return;
  }
  views.add(view);
  lastKeys.delete(view);

  if (!running) {
    running = true;
    requestAnimationFrame(frame);
  }
}
