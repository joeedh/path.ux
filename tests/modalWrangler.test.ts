import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { UIBase } from "../scripts/core/ui_base";
import { Area, contextWrangler } from "../scripts/screen/ScreenArea";
import { modalstack, popModalLight } from "../scripts/path-controller/util/simple_events";
import "../scripts/pathux";

// A modal handler sees the wrangler as it was when the modal began, and the live wrangler is back
// after the call, so a screen pass suspended between its push and its pop still finds its entry

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  contextWrangler.reset();
});

class ModalEditor extends Area {
  static define() {
    return { tagname: "test-modal-wrangler-x", areaname: "test_modal_wrangler", uiname: "Modal" };
  }
}
Area.register(ModalEditor);

describe("a modal handler call", () => {
  test("leaves a push made after pushModal for the pop that follows", () => {
    const area = UIBase.createElement("test-modal-wrangler-x") as ModalEditor;
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.setPointerCapture = () => {};
    host.releasePointerCapture = () => {};

    let during = -1;
    const handlers = {
      on_pointermove() {
        during = contextWrangler.stack.length;
      },
    };
    area.pushModal(handlers);

    // a pass suspended after its push, as the screen's update generator is between areas
    area.push_ctx_active();
    const pushed = contextWrangler.stack.length;
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, composed: true }));

    expect(during).toBe(0);
    expect(contextWrangler.stack.length).toBe(pushed);
    expect(() => area.pop_ctx_active()).not.toThrow();
    expect(contextWrangler.stack.length).toBe(0);
  });
});
