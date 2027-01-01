import { afterEach, describe, expect, test, vi } from "vitest";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
  pushModalLight,
  pushPointerModal,
} from "../../scripts/path-controller/util/simple_events";

// A modal whose pointer cannot be captured listens on the window instead

let locked = 0;

/** An element that refuses pointer capture, as one outside the document does. */
function uncapturable() {
  const elem = document.createElement("div");
  elem.setPointerCapture = () => {
    throw new DOMException("no such pointer", "NotFoundError");
  };
  return elem;
}

function start() {
  locked = 0;
  // as the area wrangler counts, so an unlock with no lock of its own takes another modal's
  _setModalAreaClass({
    lock  : () => void locked++,
    unlock: () => void (locked = Math.max(locked - 1, 0)),
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
}

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  vi.restoreAllMocks();
});

describe("a modal whose pointer cannot be captured", () => {
  test("hears the pointer on the window, once for each event", () => {
    start();
    const elem = uncapturable();
    const log: string[] = [];
    const state = pushPointerModal(
      {
        on_pointermove: () => log.push("move"),
        on_pointerup() {
          log.push("up");
          popModalLight(state);
        },
      },
      elem,
      3
    );

    expect(state.pointer).toBeUndefined();
    elem.dispatchEvent(new PointerEvent("pointermove", { pointerId: 3, bubbles: true }));
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 3 }));
    window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 3 }));
    window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 3 }));
    expect(log).toEqual(["move", "up"]);
  });

  test("leaves the lock of the modal under it alone", () => {
    start();
    pushModalLight({ on_cancel: () => {} });
    expect(locked).toBe(1);

    const inner = pushPointerModal({ on_pointerup: () => {} }, uncapturable(), 3);
    expect(modalstack.length).toBe(2);
    expect(locked).toBe(2);

    popModalLight(inner);
    expect(locked).toBe(1);
  });
});
