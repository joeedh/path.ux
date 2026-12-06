import type { CanRunResult, ContextLike } from "path.ux";

import { start } from "../app";
import { setClipboardBackend } from "../core/clipboard";
import { enterPaintState, readPaintModel } from "./read";

// the entry of the page a test loads to read the app's model: the app itself, plus a reader
// the test calls through the window

const state = start();

type ToolClass = {
  canRun(ctx: ContextLike, toolop?: unknown): CanRunResult | Promise<CanRunResult>;
};
type ToolApi = {
  parseToolPath(path: string): ToolClass;
  createTool(ctx: unknown, path: string): unknown;
};

/** What `canRun` answers for one command id, asked as a menu row asks it; "" when it may run. */
async function refusal(id: string) {
  const api = state.ctx.api as unknown as ToolApi;
  const answer = api.parseToolPath(id).canRun(state.ctx as never, api.createTool(state.ctx, id));
  const later = answer instanceof Promise;
  const settled = await answer;
  const reason = settled === true ? "" : settled === false ? "refused" : settled.reason;
  return { reason, later };
}

/** Puts an in-memory clipboard in place of the system's, which a test page cannot rely on. */
function useMemoryClipboard() {
  let text = "";
  setClipboardBackend({
    readText : async () => text,
    writeText: async (next) => {
      text = next;
    },
  });
}

Object.assign(window, {
  readPaintModel : () => readPaintModel(state.ctx),
  enterPaintState: (i: number) => enterPaintState(state.ctx, i),
  refusals: async (ids: string[]) =>
    Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await refusal(id)]))),
  useMemoryClipboard,
});
