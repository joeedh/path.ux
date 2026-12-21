import { PaintAppState } from "./core/appstate";
import { storeOrNone } from "./core/settings";
import { chooseMobile } from "./core/shell";
import { instancedTheme } from "./core/theme";
import { LibraryIconOverrides, loadIconSheet, PaintIcons } from "./core/icons";
import { registerMainMenu } from "./editors/menu";
import { discardQuestion } from "./editors/discard_question";
import { helpPicker } from "./editors/help_guide";
import { drawTouchQuestion } from "./editors/phone/touch_question";
import { setHelpPicker } from "./ops/help_ops";
import { setDiscardQuestion } from "./ops/unsaved_ops";
import { setRefusalReporter } from "path.ux";

/** Starts the paint app. Called once by each host page. */
export function start() {
  registerMainMenu();

  // the user's settings are kept between runs; tests build the state with none
  const state = new PaintAppState(storeOrNone(() => window.localStorage));

  // a refused hotkey, button or press shows its reason in the canvas's status line
  setRefusalReporter((refusal) => {
    state.showRefusal(refusal.reason);
  });
  // New and Open ask first when the picture has unsaved changes (F23)
  const mobile = chooseMobile();
  setDiscardQuestion(discardQuestion(() => state.screen, mobile ? drawTouchQuestion : undefined));
  setHelpPicker(helpPicker(mobile));
  state.start({
    registerSaveOpenOps: true,
    // the touch shell is fixed for the run; theme sizes and the help picker follow it
    mobile,
    // nothing on a phone's screen rearranges the layout
    fixedLayout: mobile,
    // Android's Back closes what is open before it leaves the app
    backCloses : mobile,
    theme      : instancedTheme,
    iconsheet  : loadIconSheet(),
    icons      : { ...PaintIcons, ...LibraryIconOverrides },
  });
  return state;
}
