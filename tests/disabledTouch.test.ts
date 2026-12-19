import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";

import { UIBase } from "../scripts/core/ui_base";
import "../scripts/core/ui_containers";
import "../scripts/widgets/ui_widgets";
import { ToolTip } from "../scripts/widgets/ui_widgets2";
import type { Refusal } from "../scripts/path-controller/toolsys/toolop";

// A finger's release on a disabled button shows its refusal above the finger; a mouse's does
// not, since a hover already shows it, and an enabled button's release shows nothing

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window ||= globalThis;
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A disabled widget of `tag` that refuses with "Nothing to undo", in a document. */
function disabledWidget(tag: string) {
  const widget = UIBase.createElement(tag) as UIBase;
  widget.ctx = { screen: UIBase.createElement("container-x") } as unknown as UIBase["ctx"];
  widget.description = "Undo the last change";
  widget.disabled = true;
  widget.refusalReason = { reason: "Nothing to undo" } as Refusal;
  document.body.appendChild(widget);
  return widget;
}

/** Presses and releases `widget` with a pointer of `type`. */
function tap(widget: UIBase, type: string) {
  const init = { bubbles: true, composed: true, pointerId: 7, pointerType: type, clientX: 30 };
  widget.dispatchEvent(new PointerEvent("pointerdown", init));
  widget.dispatchEvent(new PointerEvent("pointerup", init));
}

describe("a touch release on a disabled button", () => {
  for (const tag of ["iconbutton-x", "button-x"]) {
    test(`${tag} shows the refusal over the description`, () => {
      const show = vi.spyOn(ToolTip, "show").mockReturnValue({ end() {} } as unknown as ToolTip);
      const widget = disabledWidget(tag);
      tap(widget, "touch");
      expect(show).toHaveBeenCalledTimes(1);
      expect(show.mock.calls[0][0]).toBe("Nothing to undo\n\nUndo the last change");
      widget.remove();
    });
  }

  test("a mouse release shows nothing", () => {
    const show = vi.spyOn(ToolTip, "show").mockReturnValue({ end() {} } as unknown as ToolTip);
    const widget = disabledWidget("iconbutton-x");
    tap(widget, "mouse");
    expect(show).not.toHaveBeenCalled();
    widget.remove();
  });

  test("an enabled button's release shows nothing", () => {
    const show = vi.spyOn(ToolTip, "show").mockReturnValue({ end() {} } as unknown as ToolTip);
    const widget = disabledWidget("iconbutton-x");
    widget.disabled = false;
    tap(widget, "touch");
    expect(show).not.toHaveBeenCalled();
    widget.remove();
  });
});
