import { ShowcaseAppState } from "./appstate";

/** Builds the app state and returns its data API, for `pnpm run gen:paths:showcase`. */
export function defineAPI() {
  return new ShowcaseAppState().api;
}
