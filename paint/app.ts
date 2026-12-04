import { PaintAppState } from "./core/appstate";
import { instancedTheme } from "./core/theme";
import { LibraryIconOverrides, loadIconSheet, PaintIcons } from "./core/icons";
import { registerMainMenu } from "./editors/menu";

/** Starts the paint app. Called once by each host page. */
export function start() {
  registerMainMenu();

  const state = new PaintAppState();
  state.start({
    registerSaveOpenOps: true,
    theme              : instancedTheme,
    iconsheet          : loadIconSheet(),
    icons              : { ...PaintIcons, ...LibraryIconOverrides },
  });
  return state;
}
