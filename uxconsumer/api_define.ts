import { NotesAppState } from "./app";

/** Builds the app state and returns its data API, for the catalog that `pnpm run gen:paths:uxconsumer` writes. */
export function defineAPI() {
  return new NotesAppState().api;
}
