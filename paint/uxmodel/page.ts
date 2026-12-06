import { start } from "../app";
import { enterPaintState, readPaintModel } from "./read";

// the entry of the page a test loads to read the app's model: the app itself, plus a reader
// the test calls through the window

const state = start();

Object.assign(window, {
  readPaintModel : () => readPaintModel(state.ctx),
  enterPaintState: (i: number) => enterPaintState(state.ctx, i),
});
