import { ToolOp, UndoFlags, error, message, type ContextLike } from "path.ux";
import type { Availability } from "path.ux/uxadapter";

import { exportFileName } from "../core/file_name";
import { exportPNG } from "../render/export";
import { paintCtx } from "./op_base";

/**
 * Composites the visible layers at the document's size and saves them as a PNG. The file
 * is not the document's own, so the undo stack and the remembered file are left alone.
 */
export class ExportPNGOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Export PNG",
      toolpath   : "paint.export_png",
      description: "Save the visible layers as a PNG image",
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = {
    "paint.export_png()": { writes: [], outside: "a PNG file the platform saves" },
  };

  async exec(ctx: ContextLike) {
    const screen = ctx.screen as Parameters<typeof message>[0] | undefined;
    try {
      const { doc, state } = paintCtx(ctx);
      const name = await exportPNG(doc, exportFileName(state?.currentFileRef));
      if (name !== undefined && screen) {
        message(screen, `Exported ${name}`);
      }
    } catch (err) {
      const text = "Export failed: " + (err instanceof Error ? err.message : String(err));
      if (screen) {
        error(screen, text);
      } else {
        console.error(text);
      }
    }
  }
}
