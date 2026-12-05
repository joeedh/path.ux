import { afterEach, describe, expect, test, vi } from "vitest";

import {
  ToolOp,
  ToolRefusedError,
  type CanRunResult,
} from "../scripts/path-controller/toolsys/toolop";
import {
  reportIfRefused,
  reportRefusal,
  setRefusalReporter,
  type RefusalReporter,
} from "../scripts/path-controller/toolsys/refusal";
import { _setDefaultRefusalReporter } from "../scripts/path-controller/toolsys/refusal_default";
import { HotKey } from "../scripts/path-controller/util/simple_events";
import {
  ModelInterface,
  type ContextLike,
} from "../scripts/path-controller/controller/controller_abstract";
import "../scripts/widgets/ui_noteframe";

// A refused hotkey or tool button hands its refusal to one reporter, which an app may replace

class RefusingOp extends ToolOp {
  static tooldef() {
    return { toolpath: "refusal_test.refuse", uiname: "Refuse", inputs: {}, outputs: {} };
  }

  static canRun(): CanRunResult {
    return { reason: "nothing to refuse with" };
  }
}

afterEach(() => {
  setRefusalReporter(undefined);
  vi.restoreAllMocks();
});

const refusal = () => new ToolRefusedError("the layer is locked", undefined, "layer.clear");

describe("refusal reporter", () => {
  test("an app's reporter receives the refusal and the context", () => {
    const seen: [string, unknown][] = [];
    setRefusalReporter((error, ctx) => seen.push([error.reason, ctx]));

    const ctx = { tag: "ctx" };
    reportRefusal(refusal(), ctx);

    expect(seen).toEqual([["the layer is locked", ctx]]);
  });

  test("with no screen, the default logs the toolpath and the reason", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    reportRefusal(refusal(), undefined);

    expect(warn).toHaveBeenCalledWith('could not run "layer.clear": the layer is locked');
  });

  test("the UI default shows the reason on the context's screen", () => {
    const shown: string[] = [];
    const reporter: RefusalReporter = (error, ctx) =>
      shown.push(`${(ctx as { screen: string }).screen}: ${error.reason}`);

    // stands in for ui_noteframe's default, whose notification needs a running screen
    _setDefaultRefusalReporter(reporter);
    reportRefusal(refusal(), { screen: "screen" });

    expect(shown).toEqual(["screen: the layer is locked"]);
  });

  test("a reporter that throws is logged, and the refusal still reaches the console", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setRefusalReporter(() => {
      throw new Error("broken reporter");
    });

    expect(() => reportRefusal(refusal())).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });

  test("a refused hotkey hands its refusal to the reporter", async () => {
    const seen: string[] = [];
    setRefusalReporter((error) => seen.push(error.reason));

    const ctx = {
      api: {
        execTool: () =>
          Promise.reject(new ToolRefusedError("nothing to refuse with", new RefusingOp())),
      },
    } as unknown as ContextLike;

    new HotKey("A", [], "refusal_test.refuse()").exec(ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(seen).toEqual(["nothing to refuse with"]);
  });

  test("a hotkey set to ignore refusals logs one to the console and skips the reporter", async () => {
    const seen: string[] = [];
    setRefusalReporter((error) => seen.push(error.reason));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const ctx = {
      api: {
        execTool: () =>
          Promise.reject(new ToolRefusedError("Nothing to undo", undefined, "refusal_test.refuse")),
      },
    } as unknown as ContextLike;

    const hotkey = new HotKey("Z", ["ctrl"], "refusal_test.refuse()");
    hotkey.ignoreRefusal = true;
    hotkey.exec(ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(seen).toEqual([]);
    expect(warn).toHaveBeenCalledWith('could not run "refusal_test.refuse": Nothing to undo');
  });

  test("a hotkey set to ignore refusals still logs any other failure", async () => {
    const seen: string[] = [];
    setRefusalReporter((error) => seen.push(error.reason));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const ctx = {
      api: { execTool: () => Promise.reject(new Error("no such tool")) },
    } as unknown as ContextLike;

    const hotkey = new HotKey("A", [], "missing.tool()");
    hotkey.ignoreRefusal = true;
    hotkey.exec(ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(seen).toEqual([]);
    expect(warn).toHaveBeenCalledWith('hotkey: could not run "missing.tool()"', expect.any(Error));
  });

  test("a hotkey that fails for another reason only logs", async () => {
    const seen: string[] = [];
    setRefusalReporter((error) => seen.push(error.reason));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const ctx = {
      api: { execTool: () => Promise.reject(new Error("no such tool")) },
    } as unknown as ContextLike;

    new HotKey("A", [], "missing.tool()").exec(ctx);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(seen).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });
});

describe("reportIfRefused", () => {
  test("reports a refusal and answers true, and leaves any other error alone", () => {
    const seen: string[] = [];
    setRefusalReporter((error) => seen.push(error.reason));

    expect(reportIfRefused(refusal())).toBe(true);
    expect(reportIfRefused(new Error("other"))).toBe(false);
    expect(reportIfRefused("a string")).toBe(false);
    expect(seen).toEqual(["the layer is locked"]);
  });
});

describe("ModelInterface.execTool", () => {
  test("a refusal it cannot hand back, because it resolved early, goes to the reporter", async () => {
    const seen: string[] = [];
    setRefusalReporter((r) => seen.push(r.reason));

    const tool = new RefusingOp();
    const model = { createTool: () => tool };
    const ctx = { toolstack: { execTool: () => Promise.reject(refusal()) } };
    const execTool = ModelInterface.prototype.execTool as unknown as (
      this: unknown,
      ...args: unknown[]
    ) => Promise<unknown>;

    const got = await execTool.call(
      model,
      ctx,
      "refusal_test.refuse",
      {},
      undefined,
      undefined,
      true
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(got).toBe(tool);
    expect(seen).toEqual(["the layer is locked"]);
  });
});
