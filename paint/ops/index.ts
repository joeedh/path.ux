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
import {
  AddShapeOp,
  DeleteShapesOp,
  DuplicateShapesOp,
  OrderShapesOp,
  SelectAllShapesOp,
  SelectNoneOp,
  SelectShapesOp,
  TranslateShapesOp,
} from "./shape_ops";
import { CornerDragOp } from "./shape_corner";
import { BoxSelectOp, CreateShapeOp, PickDragOp } from "./shape_gestures";
import { CopyShapesOp, CutShapesOp, PasteShapesOp } from "./clipboard_ops";
import { SetShapeToolOp, SetToolModeOp } from "./toolmode_ops";
import { ExportPNGOp } from "./file_ops";
import { HelpPickOp } from "./help_ops";
import {
  DiscardAndNewOp,
  DiscardAndOpenOp,
  KeepUnsavedOp,
  PaintNewOp,
  PaintOpenOp,
} from "./unsaved_ops";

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
  SetToolModeOp,
  SetShapeToolOp,
  AddShapeOp,
  TranslateShapesOp,
  SelectShapesOp,
  SelectAllShapesOp,
  SelectNoneOp,
  DeleteShapesOp,
  DuplicateShapesOp,
  OrderShapesOp,
  CopyShapesOp,
  CutShapesOp,
  PasteShapesOp,
  CreateShapeOp,
  PickDragOp,
  CornerDragOp,
  BoxSelectOp,
  ExportPNGOp,
  PaintNewOp,
  PaintOpenOp,
  DiscardAndNewOp,
  DiscardAndOpenOp,
  KeepUnsavedOp,
  HelpPickOp,
] as const;

/** Registers the app's ops. Safe to call more than once. */
export function registerOps() {
  for (const cls of paintOps) {
    if (!ToolOp.isRegistered(cls)) {
      ToolOp.register(cls);
    }
  }
}

registerOps();
