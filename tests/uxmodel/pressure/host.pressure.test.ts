import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { UIBase } from "../../../scripts/core/ui_base";
import { TextBox, checkForTextBox } from "../../../scripts/widgets/ui_textbox";
import { Screen } from "../../../scripts/screen/FrameManager";
import type { Area } from "../../../scripts/screen/ScreenArea";
import { getMeta, StdUXMeta } from "../../../scripts/core/base/ui_meta_tags";
import { createMenu } from "../../../scripts/menu/menu_ops";
import type { IContextBase } from "../../../scripts/core/context_base";
import { ToolOp } from "../../../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../../../scripts/path-controller/toolsys/toolstack";
import type { ContextLike } from "../../../scripts/path-controller/controller/controller_abstract";
import {
  DataAPI,
  clearPathWatchers,
  flushPathNotifications,
} from "../../../scripts/path-controller/controller/controller";
import {
  machine,
  MachineRunner,
  row,
  stepFault,
  type MachineStep,
} from "../../../scripts/uxmodel/machine";

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
    font: "",
    measureText: (text: string) => ({ width: text.length * 7 }),
  })) as unknown as HTMLCanvasElement["getContext"]);
});
afterEach(() => {
  clearPathWatchers();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("pressure: real path.ux code, with DOM supplied by happy-dom", () => {
  it("H1 the TextBox inner input handler runs before any editor context wrapper", () => {
    const box = UIBase.createElement("textbox-x") as TextBox;
    let current = "other-editor";
    let seen = "";
    const push = vi.fn(() => {
      current = "source-editor";
    });
    box.findArea = () =>
      ({
        push_ctx_active: push,
        pop_ctx_active : () => {
          current = "other-editor";
        },
      }) as unknown as Area;
    box.on_change = () => {
      seen = current;
    };
    box.dom.value = "changed";
    box.dom.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    expect(seen).toBe("other-editor");
    expect(push).not.toHaveBeenCalled();
    box.addEventListener("pressure-control", () => {
      seen = current;
    });
    box.dispatchEvent(new Event("pressure-control"));
    expect(seen).toBe("source-editor");
    expect(push).toHaveBeenCalledOnce();
    console.log("H1 inner input=other-editor; UIBase listener=source-editor");
  });

  it("H2 a draggable under the pointer suppresses global keymaps without text focus", () => {
    const draggable = document.createElement("div");
    draggable.draggable = true;
    document.body.append(draggable);
    const fake = { pickElement: () => draggable } as unknown as UIBase;
    expect(document.activeElement).toBe(document.body);
    expect(checkForTextBox(fake, 0, 0)).toBe(true);
    const dispatch = vi.fn(() => true);
    const screen = {
      pickElement: () => draggable,
      mpos: [0, 0],
      execKeyMap: dispatch,
    } as unknown as Screen;
    Screen.prototype.on_keydown.call(screen, new KeyboardEvent("keydown", { key: "a" }));
    expect(dispatch).not.toHaveBeenCalled();
    console.log("H2 no focused input, draggable=true, keymap dispatch count=0");
  });

  it("H3 a completed notification flush leaves a trailing reaction pending", () => {
    vi.useFakeTimers();
    class Root {
      value = 0;
    }
    const api = new DataAPI();
    const struct = api.mapStruct(Root);
    struct.float("value", "value");
    api.rootContextStruct = struct;
    const root = new Root();
    let displayed: unknown = -1;
    const ctx = root as unknown as ContextLike;
    const watch = api.watch(
      ctx,
      "value",
      (value) => {
        displayed = value;
      },
      { debounce: { trailing: 200 } }
    );
    flushPathNotifications();
    vi.advanceTimersByTime(200);
    expect(displayed).toBe(0);
    api.setValue(ctx, "value", 1);
    flushPathNotifications();
    expect(root.value).toBe(1);
    expect(displayed).toBe(0);
    vi.advanceTimersByTime(199);
    expect(displayed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(displayed).toBe(1);
    watch.remove();
    console.log("H3 after flush: model=1 displayed=0; after 200ms: displayed=1");
  });

  it("H4 refused real menu row metadata says disabled and carries the refusal", () => {
    class Refused extends ToolOp {
      static override canRun() {
        return { reason: "No selection" };
      }
      static override tooldef() {
        return { toolpath: "pressure.refused", inputs: {}, outputs: {} };
      }
    }
    const ctx = {
      api: {
        getToolDef       : () => ({ uiname: "Refused", icon: -1 }),
        getToolPathHotkey: () => undefined,
        parseToolPath    : () => Refused,
        createTool       : () => new Refused(),
        execTool         : () => {},
      },
    } as unknown as IContextBase;
    const menu = createMenu(ctx, "Pressure", ["pressure.refused"]);
    const item = menu.items[0];
    const meta = getMeta(item, StdUXMeta)!;
    expect(item._disabled).toBe(true);
    expect(item._refusalReason?.reason).toBe("No selection");
    expect(meta.enabled).toBe(false);
    expect(meta.refusal?.reason).toBe("No selection");
    console.log("H4", {
      rowDisabled: item._disabled,
      rowRefusal: item._refusalReason,
      metaEnabled: meta.enabled,
      metaRefusal: meta.refusal,
    });
  });

  it("H5 a real modal ToolOp runs and records a table, and takes a key before a focused input", async () => {
    const table = machine("adapter", "idle", [
      row("idle", "press", "held"),
      row("held", "key:Escape", "idle", { does: "restore", restores: true }),
    ]);
    const steps: MachineStep[] = [];
    let restored = false;
    class Adapter extends ToolOp {
      readonly runner = new MachineRunner<KeyboardEvent | undefined>(table, {
        restore: () => {
          restored = true;
        },
      });
      static override tooldef() {
        return { toolpath: "pressure.adapter", is_modal: true, inputs: {}, outputs: {} };
      }
      override on_keydown(e: KeyboardEvent) {
        const index = this.runner.match(`key:${e.key}`, () => undefined);
        if (index >= 0) steps.push(this.runner.fire(index, e));
        if (this.runner.idle) this.modalEnd(true);
      }
    }
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    let fieldKeys = 0;
    input.addEventListener("keydown", () => {
      fieldKeys++;
    });
    const op = new Adapter();
    steps.push(
      op.runner.fire(
        op.runner.match("press", () => undefined),
        undefined
      )
    );
    const pending = op.modalStart({ screen: document.body } as unknown as ContextLike);
    try {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(restored).toBe(true);
      expect(fieldKeys).toBe(0);
      expect(op.modalRunning).toBe(false);
      await pending;
      expect(steps.map((s) => s.on)).toEqual(["press", "key:Escape"]);
      expect(stepFault(table, "idle", steps[0], () => undefined)).toBeUndefined();
      expect(stepFault(table, "held", steps[1], () => undefined)).toBeUndefined();
      console.log("H5", { steps, restored, fieldKeys });
    } finally {
      if (op.modalRunning) op.modalEnd(true);
    }
  });

  it("H6 a later input completes while an earlier canRun is still pending", async () => {
    let allow: (value: boolean) => void = () => {};
    const answer = new Promise<boolean>((resolve) => {
      allow = resolve;
    });
    let value = 0;
    const order: string[] = [];
    class Slow extends ToolOp {
      static override tooldef() {
        return { toolpath: "pressure.slow", inputs: {}, outputs: {} };
      }
      static override canRun() {
        return answer;
      }
      override undoPre() {}
      override exec() {
        value = 1;
        order.push("slow");
      }
    }
    class Fast extends ToolOp {
      static override tooldef() {
        return { toolpath: "pressure.fast", inputs: {}, outputs: {} };
      }
      override undoPre() {}
      override exec() {
        value = 2;
        order.push("fast");
      }
    }
    const ctx = { state: {}, api: {}, screen: {}, toolstack: undefined } as unknown as ContextLike;
    const stack = new ToolStack(ctx);
    (ctx as { toolstack: unknown }).toolstack = stack;
    const firstBefore = value;
    const first = stack.execTool(ctx, new Slow());
    const secondBefore = value;
    await stack.execTool(ctx, new Fast());
    const secondAfter = value;
    allow(true);
    await first;
    expect(order).toEqual(["fast", "slow"]);
    expect([firstBefore, secondBefore, secondAfter, value]).toEqual([0, 0, 2, 1]);
    console.log("H6", { order, first: [firstBefore, value], second: [secondBefore, secondAfter] });
  });
});
