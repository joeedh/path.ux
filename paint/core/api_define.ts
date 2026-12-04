import { PaintAppState } from "./appstate";

/** Builds the app state and returns its data API, for `pnpm run gen:paths:paint`. */
export function defineAPI() {
  return new PaintAppState().api;
}
