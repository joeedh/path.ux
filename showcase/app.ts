import { ShowcaseAppState } from "./core/appstate";
import { registerMenu } from "./core/menu";
import { instancedTheme } from "./core/theme";
import { startToolLog } from "./core/toollog";
import "./sections";

/** Starts the showcase app. Called once by index.html. */
export function start() {
  registerMenu();
  startToolLog();

  const state = new ShowcaseAppState();
  state.start({ registerSaveOpenOps: true, theme: instancedTheme });
  return state;
}
