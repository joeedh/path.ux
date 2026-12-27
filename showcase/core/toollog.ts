import { toolActivity } from "path.ux";

/** One finished tool, as the Tool Log section lists it. */
export interface ToolLogRow {
  /** The id the tool's start and end events share. */
  id: number;
  /** The toolstack entry point: exec, fold, undo, redo and so on. */
  call: string;
  /** The toolpath, or the command as written when the event has no toolpath. */
  name: string;
  /** What reached the tool: a hotkey, menu row, button, bound widget or code. */
  route: string;
  /** How it ended: ran, refused, threw or cancelled. */
  ended: string;
}

/** The newest rows, oldest first. Kept past the Tool Log section's own life. */
export const toolLog: ToolLogRow[] = [];

const MAX_ROWS = 200;

let started = false;

/**
 * Turns tool tracking on and keeps a row for each tool that ends. The log lives here and not in
 * the section, so a tool that runs while another section is showing is still listed.
 */
export function startToolLog() {
  if (started) {
    return;
  }
  started = true;

  toolActivity.setActivityTracking(true);
  toolActivity.onToolEvent((event) => {
    if (event.phase !== "end") {
      return;
    }

    toolLog.push({
      id   : event.id,
      call : event.call,
      name : event.toolpath ?? event.command ?? "(unnamed)",
      route: event.route.detail ? `${event.route.kind}: ${event.route.detail}` : event.route.kind,
      ended: event.ended ?? "ran",
    });
    if (toolLog.length > MAX_ROWS) {
      toolLog.shift();
    }
  });
}
