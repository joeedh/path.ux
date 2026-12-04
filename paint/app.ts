import { PaintAppState } from "./core/appstate";

/** Starts the paint app. Called once by each host page. */
export function start() {
  const state = new PaintAppState();
  state.start({ registerSaveOpenOps: true });
  return state;
}
