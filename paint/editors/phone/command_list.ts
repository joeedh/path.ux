import { UIBase, type CommandSheet, type ContextLike } from "path.ux";

import { COMMAND_GROUPS, COMMAND_LOOKS } from "../../core/commands";
import { MAX_PINS, type UserSettings } from "../../core/settings";
import { ToolPaths } from "../../core/toolpaths";
import { PhoneScopes } from "./opener";
import { openBottomPopup, type BottomPopup } from "./bottom_popup";

/** What the lists read of the app: the user's pins, the undo stack, and a place for a notice. */
interface ListCtx {
  settings: UserSettings;
  state: { showNotice(text: string): void };
  api: ContextLike["api"];
  toolstack: { cur: number; [index: number]: object | undefined };
}

type ToolClass = { tooldef(): { uiname?: string } };

/** The name of the undo stack's step at `index`, or undefined with no step there. */
function stepName(ctx: ListCtx, index: number) {
  const op = ctx.toolstack[index];
  return op && (op.constructor as unknown as ToolClass).tooldef().uiname;
}

/** Whether a browser can write back to a file it saved, rather than download a copy each time. */
function canWriteBack() {
  return "showSaveFilePicker" in window;
}

const ASKS_FIRST = "Asks first: the picture has unsaved changes.";

/** The line under a command's name, where there is more to say than the name does. */
function noteOf(ctx: ListCtx, toolpath: string): string | undefined {
  const unsaved = () => ctx.api.getValue(ctx as unknown as ContextLike, "doc.unsaved") === true;
  switch (toolpath) {
    case ToolPaths.NEW:
      return unsaved() ? ASKS_FIRST : undefined;
    case ToolPaths.OPEN:
      return unsaved() ? ASKS_FIRST : "Choose a .pxpaint file.";
    case ToolPaths.SAVE:
      return canWriteBack()
        ? undefined
        : "Saves a copy to Downloads. This browser cannot write back to a file it opened.";
    case ToolPaths.UNDO:
      return stepName(ctx, ctx.toolstack.cur);
    case ToolPaths.REDO:
      return stepName(ctx, ctx.toolstack.cur + 1);
  }
  return undefined;
}

/** A command sheet for `host`, with paint's icons, notes and pins. The caller sets its groups. */
export function makeCommandList(host: UIBase): CommandSheet {
  const ctx = host.ctx as unknown as ListCtx;
  const sheet = UIBase.constructElement("command-sheet-x", host.ctx) as unknown as CommandSheet;
  sheet.describe = (path) => ({ ...COMMAND_LOOKS[path], note: noteOf(ctx, path) });
  sheet.pins = {
    list  : () => ctx.settings.pinnedCommands,
    toggle: (path) => {
      if (!ctx.settings.togglePin(path)) {
        ctx.state.showNotice(`${MAX_PINS} commands can be pinned. Take one off first.`);
      }
    },
  };
  return sheet;
}

/** Opens every command the menu bar holds, by group, under the top bar `host`. */
export function openCommands(host: UIBase): BottomPopup | undefined {
  const top = () => host.getDefault("CommandsTop") as number;
  const list = openBottomPopup(host, PhoneScopes.COMMANDS, "Commands", top, true);
  if (!list) {
    return undefined;
  }
  list.popup.setAttribute("data-commands", "");
  const sheet = makeCommandList(host);
  sheet.setGroups(COMMAND_GROUPS);
  sheet.addEventListener("commandrun", () => list.close());
  list.body.add(sheet as unknown as UIBase);
  sheet.style.flex = "1 1 auto";
  sheet.setCSS();
  return list;
}
