import type { CanRunResult, ContextLike } from "path.ux";
import type { PathPreds } from "path.ux/uxadapter";

import type { PaintDocument } from "../model/document";
import { VectorLayer, type Layer } from "../model/layer";
import { ToolModes } from "../model/toolsettings";
import { paintCtx } from "./op_base";

// the refusals and lookups every shape command shares, each with the UX model's precondition
// for it (paint/uxmodel), which reads the terms paint/core/context.ts adds

/** `layerRefusal` of the active layer finds nothing. */
export const editableVectorLayer = (p: PathPreds) =>
  p.and(
    p.eq("activeLayer.isVector", true),
    p.eq("activeLayer.visible", true),
    p.eq("activeLayer.locked", false)
  );

/**
 * `needsSelection` lets a command run. Selected shapes that still exist are the selection itself
 * while the invariant selection-on-active-layer holds, and the model holds it.
 */
export const editableSelection = (p: PathPreds) =>
  p.and(editableVectorLayer(p), p.nonEmpty("doc.selection"));

type Requires = (p: PathPreds) => ReturnType<PathPreds["eq"]>;

/** `requires` with shape mode added, the one mode whose canvas shows the selection. */
export const inShapeMode =
  (requires: Requires): Requires =>
  (p) =>
    p.and(p.eq("tools.mode", "SHAPE"), requires(p));

/**
 * Refuses outside shape mode, as `inShapeMode` says, then answers `check`. Only `canRun` asks it:
 * a redo in paint mode reapplies an edit made in shape mode, so `exec` checks `check` alone.
 */
export function needsShapeMode(ctx: ContextLike, check: () => CanRunResult): CanRunResult {
  if (paintCtx(ctx).tools.mode !== ToolModes.SHAPE) {
    return { reason: "Shapes can be edited only in shape mode." };
  }
  return check();
}

export function docOf(ctx: ContextLike): PaintDocument {
  return paintCtx(ctx).doc;
}

/** Why the shapes of `layer` cannot be edited, or undefined when they can. */
export function layerRefusal(layer: Layer | undefined): string | undefined {
  if (!layer) {
    return "There is no active layer.";
  }
  if (!(layer instanceof VectorLayer)) {
    return "The active layer is a raster layer. Shapes live on vector layers.";
  }
  if (!layer.visible) {
    return "The layer is hidden. Show it to edit its shapes.";
  }
  if (layer.locked) {
    return "The layer is locked. Unlock it to edit its shapes.";
  }
  return undefined;
}

export function asResult(reason: string | undefined): CanRunResult {
  return reason ? { reason } : true;
}

/** Refuses unless the active layer is a vector layer that can be edited. */
export function needsVectorLayer(ctx: ContextLike): CanRunResult {
  return asResult(layerRefusal(docOf(ctx).active));
}

/** Refuses unless the active layer can be edited and holds selected shapes. */
export function needsSelection(ctx: ContextLike): CanRunResult {
  const doc = docOf(ctx);
  const reason = layerRefusal(doc.active);
  if (reason) {
    return { reason };
  }
  return doc.selectedShapes.length > 0 ? true : { reason: "No shapes are selected." };
}

/** The active layer, which a passed refusal check has found to be a vector layer. */
export function activeVector(ctx: ContextLike): VectorLayer {
  return docOf(ctx).active as VectorLayer;
}

/** Ids from an id-list input, as whole numbers. */
export function idList(values: Iterable<number>): number[] {
  return Array.from(values, (v) => Math.round(v));
}

/**
 * The one vector layer holding every shape of `ids`, or the reason there is none: a shape
 * is gone, the shapes are on two layers, or their layer cannot be edited.
 */
export function layerOfShapes(
  doc: PaintDocument,
  ids: number[]
): { layer: VectorLayer } | { reason: string } {
  let layer: VectorLayer | undefined;
  for (const id of ids) {
    const found = doc.findShape(id);
    if (!found) {
      return { reason: "A shape this command names no longer exists." };
    }
    if (layer && found.layer !== layer) {
      return { reason: "The shapes are on different layers." };
    }
    layer = found.layer;
  }
  if (!layer) {
    return { reason: "No shapes are selected." };
  }

  const reason = layerRefusal(layer);
  return reason ? { reason } : { layer };
}

/** A shape list or the selection changed, so every watcher looks again. */
export function notifyShapes(ctx: ContextLike) {
  ctx.api.notifyChange();
}
