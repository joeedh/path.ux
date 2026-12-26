// first, so that a recorder would hear each input ahead of every listener path.ux and the app add
import "path.ux/uxadapter/input_tap";
import {
  readApp,
  readSnapshot,
  schemaFromJSON,
  type AdapterContext,
  type AppStateDef,
  type SchemaJSON,
} from "path.ux/uxadapter";

import { start } from "../app";
import { noteDeclarations } from "./declarations";
import { NotePaths } from "../toolpaths";

// the entry of the page a test loads to read the app's model: the app itself, plus a reader the
// test calls through the window. The window names are paint's (paint/uxmodel/page.ts)

const state = start();
const adapterCtx = state.ctx as unknown as AdapterContext;

const run = async (path: string) => {
  await (
    state.ctx as unknown as { api: { execTool(ctx: unknown, path: string): Promise<unknown> } }
  ).api.execTool(state.ctx, path);
};

/** The states the app's controls are read in, in order. Each starts from where the last left it. */
const states: readonly AppStateDef[] = [
  { name: "empty", enter: () => {} },
  { name: "with notes", enter: () => run(NotePaths.ADD) },
];

Object.assign(window, {
  readAppModel: () =>
    readApp(adapterCtx, {
      states,
      declare     : noteDeclarations,
      // the library's saved tool inputs and last tool run are not state of this app
      excludeTerms: ["toolDefaults", "last_tool", "activeArea"],
    }),
  readSnapshot: (schema: SchemaJSON) => {
    const { model } = schemaFromJSON(schema, { protocols: [], terms: [] });
    return readSnapshot(adapterCtx, { model });
  },
  enterState  : (i: number) => Promise.resolve(states[i].enter(adapterCtx)),
});
