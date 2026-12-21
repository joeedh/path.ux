import { BoolProperty, Icons, ToolOp, UndoFlags, type ContextLike } from "path.ux";
import type { Availability } from "path.ux/uxadapter";

/** Starts the library's help picker, with the guide to it on screen where `guide` asks for one. */
export type HelpPicker = (ctx: ContextLike, guide: boolean) => void;

let picker: HelpPicker | undefined;

/** Sets what starts the picker (editors/help_guide.ts). Without one, the command does nothing. */
export function setHelpPicker(to: HelpPicker | undefined) {
  picker = to;
}

/**
 * Turns the help picker on. Someone who has not used it twice yet gets a guide to it as well, and
 * `guide` shows that to anyone.
 */
export class HelpPickOp extends ToolOp<{ guide: BoolProperty }, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Read About a Control",
      toolpath   : "help.pick",
      icon       : Icons.HELP,
      description: "Point at a control, or hold a finger on it, to read what it does",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : { guide: new BoolProperty(false).ignoreLastValue() },
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = {
    "help.pick()"          : { writes: [] },
    "help.pick(guide=true)": { writes: [] },
  };

  exec(ctx: ContextLike) {
    picker?.(ctx, this.getInputs().guide);
  }
}
