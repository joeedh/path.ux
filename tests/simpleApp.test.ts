import { beforeAll, describe, expect, test } from "vitest";
import { AppState } from "../scripts/simple/app";
import { register } from "../scripts/simple/app_ops";
import type { DataAPI } from "../scripts/path-controller/controller/controller";

/**
 * The simple framework's app state and its file ops, built without a screen. Each test
 * makes its own AppState, so no state carries from one to the next.
 */

class TestContext {
  static defineAPI(_api: DataAPI, st: unknown) {
    return st;
  }
}

class TestAppState extends AppState {
  newFiles = 0;

  override createNewFile() {
    this.newFiles++;
  }
}

type AnyCtx = Parameters<DataAPI["execTool"]>[0];

beforeAll(() => {
  register();
});

describe("the app ops", () => {
  test("app.new reaches the app state through the context, with no global", async () => {
    const state = new TestAppState(TestContext);

    await state.api.execTool(state.ctx as unknown as AnyCtx, "app.new()");

    expect(state.newFiles).toBe(1);
    expect((globalThis as Record<string, unknown>)._appstate).toBeUndefined();
  });
});
