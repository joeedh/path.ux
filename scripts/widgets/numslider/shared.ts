// Helpers the slider modules share. Never re-exported, so none of it reaches the pathux barrel

import type { UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
import type { NumberWidget } from "../../core/base/ui_base_numeric";
import type { ModalHandlers } from "../../path-controller/util/modal_events";
import { roundInRange, writePlaces } from "../slider_round";
import type { NumSlider } from "./roller";

/** Reloads `slider`'s number constraints, with the attributes read from `dom`. */
export function updateSliderFromDom(dom: UIBase, slider: UIBase = dom) {
  slider.loadNumConstraints(undefined, dom);
}

// Drawing on a canvas that has never been styled forces a style update, and sliders are
// redrawn many times while they are built, so a connected slider defers its draws until a
// ResizeObserver reports its canvas laid out. The callback runs after layout, before paint.
const sliderByCanvas = new WeakMap<Element, NumSlider>();
let sliderCanvasObserver: ResizeObserver | undefined;

function onSliderCanvasResize(entries: ResizeObserverEntry[]): void {
  for (const entry of entries) {
    const slider = sliderByCanvas.get(entry.target);
    if (slider === undefined) {
      continue;
    }

    const r = entry.contentRect;
    if (r.width === 0 || r.height === 0) {
      //hidden or detached: defer again until it is shown
      slider._laidOut = false;
      continue;
    }

    slider._laidOut = true;
    if (slider._drawPending) {
      slider._drawPending = false;
      try {
        //setCSS already ran when the draw was deferred; resizing here would loop
        slider._redraw(true);
      } catch (error) {
        console.error(error);
      }
    }
  }
}

export function watchSliderCanvas(slider: NumSlider): void {
  sliderCanvasObserver ??= new ResizeObserver(onSliderCanvasResize);
  sliderByCanvas.set(slider.dom, slider);
  sliderCanvasObserver.observe(slider.dom);
}

export function unwatchSliderCanvas(slider: NumSlider): void {
  sliderCanvasObserver?.unobserve(slider.dom);
  sliderByCanvas.delete(slider.dom);
}

let layoutProven = false;
let layoutProbe: ResizeObserver | undefined;

/**
 * Whether a ResizeObserver here has reported a laid-out element. The first call starts the
 * probe; DOM implementations without layout never call it back, so it stays false there.
 */
export function hasProvenLayout(): boolean {
  if (!layoutProven && layoutProbe === undefined && typeof ResizeObserver !== "undefined") {
    layoutProbe = new ResizeObserver((entries) => {
      //the root of an empty page has no height, so the width alone is the proof
      if (entries.some((entry) => entry.contentRect.width > 0)) {
        layoutProven = true;
        layoutProbe?.disconnect();
      }
    });
    layoutProbe.observe(document.documentElement);
  }

  return layoutProven;
}

/** `value` inside `slider`'s range, and whole when the slider holds an integer. */
export function valueInRange(slider: NumberWidget, value: number): number {
  const [min, max] = slider.numeric.range;
  value = Math.min(Math.max(value, min), max);
  return slider.integer ? Math.floor(value) : value;
}

/** The number a bound slider writes for `value`, which is the one it shows (J101). */
export function shownInRange(slider: UIBase & NumberWidget, value: number): number {
  const [min, max] = slider.numeric.range;
  return roundInRange(value, writePlaces(slider), slider, min, max);
}

/** What a drag needs of either slider. */
interface DraggedSlider extends UIBase {
  value: number;
  setValue(value: number, fire: boolean, write: boolean, force: boolean, round?: boolean): void;
}

/**
 * Pushes the modal of a drag that `beginPathInteractive` has begun. One that fails to start ends
 * the drag, since no handler of its own will.
 */
export function pushDragModal(slider: UIBase, handlers: ModalHandlers) {
  try {
    slider.pushModal(handlers);
  } catch (error) {
    slider.endPathInteractive(false);
    throw error;
  }
}

/**
 * Makes the last write of a drag that began at `startValue`, inside the drag. `restore` puts that
 * value back unrounded. Otherwise only a slider that is not realtime still has its value to write,
 * and one that moved nothing leaves the model and the undo stack as they were.
 */
export function writeDragEnd(
  slider: DraggedSlider,
  startValue: number,
  restore: boolean,
  fireOnChange: boolean
) {
  if (restore) {
    slider.setValue(startValue, fireOnChange, true, true, false);
  } else if (!slider.realtime && slider.value !== startValue) {
    slider.setValue(slider.value, fireOnChange, true, true);
  }
}

/** Ends a removed slider's drag. One the model was told of takes its modal down with it. */
export function endRemovedDrag<CTX extends IContextBase>(slider: UIBase<CTX>): void {
  if (slider._pathInteractive && slider.modalRunning) {
    slider.popModal();
  }
  slider.endPathInteractive(false);
}

/** Adds a listener to a slider's host that stands aside while the slider draws for a finger. */
export function hostListen<K extends keyof HTMLElementEventMap>(
  host: HTMLElement & { touch?: { inline: boolean } },
  type: K,
  fn: (e: HTMLElementEventMap[K]) => void,
  opts?: boolean | AddEventListenerOptions
) {
  // raw-listener: the slider's own desktop input, unchanged
  host.addEventListener(
    type,
    (e) => {
      if (host.touch === undefined || host.touch.inline) {
        fn(e);
      }
    },
    opts
  );
}
