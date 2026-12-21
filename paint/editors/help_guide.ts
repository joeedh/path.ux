import {
  UIBase,
  type CSSFont,
  type HelpPickerWatcher,
  type IContextBase,
  type Screen,
  type UIBaseDefinition,
} from "path.ux";

import { HELP_USES_KNOWN } from "../core/settings";
import { type HelpPicker } from "../ops/help_ops";
import { paintCtx } from "../ops/op_base";
import { guideCSS, guidePicture } from "./help_guide_picture";

/** What the guide says: one line for each thing to do, in the order the picture does them. */
export const GUIDE_WORDS = {
  touch: [
    "Hold a finger on a control to read about it.",
    "Lift, then hold another one.",
    // on a phone nearly every other place has help of its own, the canvas too
    "Tap the file name at the top to stop.",
  ],
  mouse: [
    "Point at a control to read about it.",
    "Move on to another one.",
    "Click an empty place, or press Esc, to stop.",
  ],
};

/** How long help has to stay up to count as read, in milliseconds. */
export const READ_MS = 600;

/**
 * The guide to the help picker: a card with a moving picture and three lines, over the top of the
 * canvas while the picker is on. No press lands on it, so the picker finds the controls under it.
 */
export class HelpGuide<CTX extends IContextBase = IContextBase> extends UIBase<CTX> {
  /** Whether the words and the picture are for a finger, rather than for a mouse. */
  touch = false;
  /** The page box the card lies at the top of, read again as the window changes. */
  over: () => DOMRect = () => document.body.getBoundingClientRect();

  static define(): UIBaseDefinition {
    return { tagname: "paint-help-guide-x", style: "helpguide" };
  }

  constructor() {
    super();
    this.visibleToPick = false;
  }

  init() {
    super.init();
    // a screen reader speaks a status whose words arrive once the status itself is there
    this.setAttribute("role", "status");
    this.setCSS();
    this.style.opacity = "0";
    window.setTimeout(() => this._fill(), 100);
  }

  setCSS() {
    super.setCSS();
    const px = (key: string) => `${this.getDefault(key) as number}px`;
    const text = this.getDefault("StepText") as CSSFont;
    this.style.font = text.genCSS();
    this.style.color = text.color as string;
    Object.assign(this.style, {
      position     : "fixed",
      display      : "flex",
      alignItems   : "center",
      gap          : px("Gap"),
      padding      : px("Padding"),
      boxSizing    : "border-box",
      pointerEvents: "none",
      lineHeight   : "1.35",
      background   : this.getDefault("background-color") as string,
      borderRadius : px("border-radius"),
      boxShadow    : this.getDefault("Shadow") as string,
      // with the sheets, and under a tip, which is added after it
      zIndex       : `${this.getDefault("Layer") as number}`,
    });
    const colors = {
      lit    : text.color as string,
      waiting: this.getDefault("Waiting") as string,
      tile   : this.getDefault("PictureTile") as string,
      ink    : this.getDefault("PictureInk") as string,
      hand   : this.getDefault("PictureHand") as string,
      picture: px("PictureWidth"),
      gap    : px("StepGap"),
    };
    for (const [name, value] of Object.entries(colors)) {
      this.style.setProperty(`--${name}`, value);
    }
    this.place();
  }

  update() {
    super.update();
    this.place();
  }

  /** Lays the card over the top of its box, as wide as the theme lets it be. */
  place() {
    const edge = this.getDefault("Edge") as number;
    const least = this.getDefault("MinWidth") as number;
    const box = this.over();
    const room = window.innerWidth - edge * 2;
    const width = Math.min(
      Math.max(Math.min(box.width - edge * 2, this.getDefault("MaxWidth") as number), least),
      room
    );
    const left = box.left + (box.width - width) / 2;
    this.style.width = `${width}px`;
    this.style.left = `${Math.min(Math.max(left, edge), edge + room - width)}px`;
    this.style.top = `${box.top + edge}px`;
  }

  private _fill() {
    const style = document.createElement("style");
    style.textContent = guideCSS(this.touch);
    const picture = document.createElement("div");
    picture.className = "picture";
    picture.innerHTML = guidePicture(this.touch);
    const steps = document.createElement("ol");
    for (const words of GUIDE_WORDS[this.touch ? "touch" : "mouse"]) {
      const step = document.createElement("li");
      step.textContent = words;
      steps.append(step);
    }
    this.shadow.append(style, picture, steps);
    this.style.opacity = "";
  }
}
UIBase.register(HelpGuide);

/**
 * What a run of the picker does with its guide and with the user's settings. The guide makes room
 * while help is up. Help that was up for `READ_MS` counts as read: the guide is then gone, and the
 * run is counted as one use.
 */
export function watchHelp(
  guide: Pick<HTMLElement, "remove" | "style"> | undefined,
  settings: { countHelpUse(): void },
  now = () => performance.now()
): HelpPickerWatcher {
  let since = 0;
  let read = false;
  return {
    shown() {
      since = now();
      if (guide) {
        guide.style.visibility = "hidden";
      }
    },
    hidden() {
      if (!read && now() - since >= READ_MS) {
        read = true;
        guide?.remove();
        settings.countHelpUse();
      } else if (guide) {
        guide.style.visibility = "";
      }
    },
    ended() {
      guide?.remove();
    },
  };
}

/**
 * Runs what it is given once no button or finger is down. A menu row runs its command on the
 * press, and the release of that press would end a picker already on.
 */
function afterPress(): (run: () => void) => void {
  const down = new Set<number>();
  let waiting: (() => void) | undefined;
  const released = (e: PointerEvent) => {
    down.delete(e.pointerId);
    if (down.size === 0 && waiting) {
      // the release goes to every other listener before the picker listens
      window.setTimeout(waiting, 0);
      waiting = undefined;
    }
  };
  // raw-listener: tells whether a press is on now, which no widget event reports
  window.addEventListener("pointerdown", (e) => void down.add(e.pointerId), true);
  // raw-listener: the end of that press
  window.addEventListener("pointerup", released, true);
  // raw-listener: the end of that press, when the browser takes it
  window.addEventListener("pointercancel", released, true);
  return (run) => {
    if (down.size > 0) {
      waiting = run;
    } else {
      run();
    }
  };
}

/** Starts the picker for a shell, and shows the guide to someone who does not know it yet. */
export function helpPicker(touch: boolean): HelpPicker {
  const soon = afterPress();
  const start: HelpPicker = (ctx, asked) => {
    const { settings, canvas } = paintCtx(ctx);
    const screen = ctx.screen as unknown as Screen;
    let guide: HelpGuide | undefined;
    if (asked || settings.helpUses < HELP_USES_KNOWN) {
      guide = UIBase.constructElement("paint-help-guide-x", screen.ctx) as HelpGuide;
      guide.touch = touch;
      guide.over = () => {
        const view = canvas?.view?.canvas;
        return (view?.isConnected ? view : screen).getBoundingClientRect();
      };
      screen.appendChild(guide);
      guide.place();
    }
    screen.hintPickerTool(watchHelp(guide, settings));
  };
  return (ctx, asked) => soon(() => start(ctx, asked));
}
