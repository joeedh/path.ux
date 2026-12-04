import { PaintAppState } from "./core/appstate";
import { instancedTheme } from "./core/theme";
import { LibraryIconOverrides, loadIconSheet, PaintIcons } from "./core/icons";
import { registerMainMenu } from "./editors/menu";
import { setRefusalReporter } from "path.ux";

/** Starts the paint app. Called once by each host page. */
export function start() {
  registerMainMenu();

  const state = new PaintAppState();

  // a refused hotkey, button or press shows its reason in the canvas's status line
  setRefusalReporter((refusal) => {
    state.lastRefusal = refusal.reason;
  });
  state.start({
    registerSaveOpenOps: true,
    theme              : instancedTheme,
    iconsheet          : loadIconSheet(),
    icons              : { ...PaintIcons, ...LibraryIconOverrides },
  });
  return state;
}
