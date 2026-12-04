import { ToolOp } from "path.ux";

import { StrokeOp } from "./stroke";
import { AddBrushOp, DeleteBrushOp, StepRadiusOp } from "./brush_ops";
import {
  AddLayerOp,
  ClearLayerOp,
  DeleteLayerOp,
  DuplicateLayerOp,
  MoveLayerOp,
  SetActiveLayerOp,
} from "./layer_ops";
import { ViewActualSizeOp, ViewFitOp, ViewPanOp, ViewZoomOp } from "./view_ops";

/** Every op the app defines. They are registered from this list, and a test walks it. */
export const paintOps = [
  StrokeOp,
  StepRadiusOp,
  AddBrushOp,
  DeleteBrushOp,
  AddLayerOp,
  DeleteLayerOp,
  DuplicateLayerOp,
  MoveLayerOp,
  SetActiveLayerOp,
  ClearLayerOp,
  ViewPanOp,
  ViewZoomOp,
  ViewFitOp,
  ViewActualSizeOp,
] as const;

type Registrable = Parameters<typeof ToolOp.register>[0];

/** Registers the app's ops. Safe to call more than once. */
export function registerOps() {
  for (const cls of paintOps) {
    if (!ToolOp.isRegistered(cls as unknown as Parameters<typeof ToolOp.isRegistered>[0])) {
      ToolOp.register(cls as Registrable);
    }
  }
}

registerOps();
