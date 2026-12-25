import {
  Curve1DProperty,
  FloatArrayProperty,
  FloatProperty,
  IntProperty,
  ToolHandler,
  Vec4Property,
  type CanRunResult,
  type ContextLike,
  type GestureStart,
} from "path.ux";

import type { PathPreds } from "path.ux/uxadapter";

import {
  IDLE,
  keyEvent,
  noFacts,
  startGesture,
  type GesturePress,
  type GestureRow,
  type GestureRun,
} from "../core/gestures";
import { RasterLayer, type PixelRect } from "../model/layer";
import type { PaintDocument } from "../model/document";
import { BrushTypes } from "../model/brush";
import { DabSpacer, dabStep } from "../brush/spacing";
import { sampleFalloff } from "../brush/falloff";
import { dabRect, drawDab, type PixelBuffer } from "../brush/draw";
import { blurDab } from "../brush/blur";
import { TileStore } from "../brush/tiles";
import { checkAgain, DocOp, paintCtx } from "./op_base";
import { claimSecondTouch, OwnPointer, type PinchSource } from "./pinch";

/** What a stroke's gesture needs from the editor it was started in. */
export interface StrokeHost extends PinchSource {
  /** The point under a pointer event, in document pixels. */
  eventToDoc(e: PointerEvent): [number, number];
}

/** Why a brush cannot paint on the active layer, or undefined when it can. */
export function strokeRefusal(doc: PaintDocument): string | undefined {
  const layer = doc.active;

  if (!layer) {
    return "There is no active layer to paint on.";
  }
  if (!(layer instanceof RasterLayer)) {
    return "The active layer holds shapes. Brushes paint on raster layers.";
  }
  if (!layer.visible) {
    return "The active layer is hidden. Show it to paint on it.";
  }
  if (layer.locked) {
    return "The active layer is locked. Unlock it to paint on it.";
  }
  return undefined;
}

/** `strokeRefusal` finds nothing: the UX model's precondition for a stroke. */
export const strokeRequires = (p: PathPreds) =>
  p.and(
    p.memberOf("doc.activeLayer", "doc.layers"),
    p.eq("activeLayer.isVector", false),
    p.eq("activeLayer.visible", true),
    p.eq("activeLayer.locked", false)
  );

/** The state of the paint mode's machine while a stroke runs. */
export const STROKING = "stroking";

/**
 * The rows a stroke takes once it has started. The press row is the paint mode's
 * (paint_mode.ts); the stroke is on the toolstack from that press.
 */
export const STROKE_ROWS: readonly GestureRow[] = [
  { name: "stroke.move", from: STROKING, on: "move", to: STROKING, does: "stroke.dab" },
  { name: "stroke.release", from: STROKING, on: "release", to: IDLE, does: "stroke.finish" },
  {
    name    : "stroke.cancel",
    from    : STROKING,
    on      : "cancel",
    to      : IDLE,
    does    : "stroke.restore",
    restores: true,
  },
  {
    name    : "stroke.escape",
    from    : STROKING,
    on      : "key:Escape",
    to      : IDLE,
    does    : "stroke.restore",
    restores: true,
  },
];

type StrokeInputs = {
  layer: IntProperty;
  points: FloatArrayProperty;
  brushType: IntProperty;
  radius: FloatProperty;
  spacing: FloatProperty;
  strength: FloatProperty;
  color: Vec4Property;
  falloff: Curve1DProperty;
};

/**
 * A brush stroke on one raster layer, through `points`. A press starts it in the gesture
 * {@link StrokeHandler}, which adds points as the pointer moves; `{ modal: false }` runs the whole
 * stroke at once. It undoes and redoes from 64-pixel tiles, so a redo never runs the brush again.
 */
export class StrokeOp extends DocOp<StrokeInputs> {
  private _tiles: TileStore | undefined;
  private _spacer: DabSpacer | undefined;
  private _falloff: Float32Array | undefined;
  // index into points of the first pair not yet placed
  private _placed = 0;

  static tooldef() {
    return {
      uiname     : "Brush Stroke",
      toolpath   : "paint.stroke",
      description: "Paint with the active brush",
      modal      : StrokeHandler,
      inputs: {
        layer    : new IntProperty(-1).ignoreLastValue(),
        points   : new FloatArrayProperty().ignoreLastValue(),
        brushType: new IntProperty(BrushTypes.DRAW).ignoreLastValue(),
        radius   : new FloatProperty(12).ignoreLastValue(),
        spacing  : new FloatProperty(0.15).ignoreLastValue(),
        strength : new FloatProperty(1).ignoreLastValue(),
        color    : new Vec4Property([0, 0, 0, 1]).ignoreLastValue(),
        falloff  : new Curve1DProperty().ignoreLastValue(),
      },
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    const reason = strokeRefusal(paintCtx(ctx).doc);
    return reason ? { reason } : true;
  }

  /** A stroke with the active brush's settings, on the active layer, starting at (x, y). */
  static fromBrush(ctx: ContextLike, x: number, y: number): StrokeOp {
    const { doc, tools } = paintCtx(ctx);
    const brush = tools.brush;
    const op = new StrokeOp();
    const inputs = op.inputs;

    inputs.layer.setValue(doc.activeLayer);
    inputs.points.setValue([x, y]);
    inputs.brushType.setValue(brush.type);
    inputs.radius.setValue(brush.radius);
    inputs.spacing.setValue(brush.spacing);
    inputs.strength.setValue(brush.strength);
    inputs.color.setValue(brush.color);
    inputs.falloff.setValue(brush.falloff);

    return op;
  }

  undoPreDoc(ctx: ContextLike) {
    const doc = paintCtx(ctx).doc;
    this._tiles = new TileStore(doc.width, doc.height);
  }

  calcUndoMem(_ctx: ContextLike) {
    return this._tiles?.memSize() ?? 0;
  }

  exec(ctx: ContextLike) {
    this._begin(ctx);
    this._placePoints(ctx);
    this._complete(ctx);
  }

  /** Places only the points added since the last time, over the dabs already there. */
  reexec(ctx: ContextLike) {
    if (!this._spacer) {
      this._begin(ctx);
    }
    this._placePoints(ctx);
  }

  finish(ctx: ContextLike, cancelled: boolean) {
    if (!cancelled) {
      this._complete(ctx);
    }
  }

  /** Throws a refusal when the stroke's layer cannot be painted on. */
  checkLayer(ctx: ContextLike) {
    const doc = paintCtx(ctx).doc;
    const layer = doc.getLayer(this.inputs.layer.getValue());
    // checked again here, since a hotkey or a script can reach exec past a disabled control
    const reason = layer === doc.active ? strokeRefusal(doc) : "The stroke's layer is gone.";
    if (reason) {
      checkAgain(this, { reason });
    }
  }

  undoDoc(ctx: ContextLike) {
    this._restore(ctx, (tiles, buf) => tiles.restoreBefore(buf));
  }

  redo(ctx: ContextLike) {
    this._was_redo = true;
    this.restoreBegun(ctx);
    this._restore(ctx, (tiles, buf) => tiles.restoreAfter(buf));
  }

  private _target(ctx: ContextLike): { layer: RasterLayer; buf: PixelBuffer } | undefined {
    const doc = paintCtx(ctx).doc;
    const layer = doc.getLayer(this.inputs.layer.getValue());

    if (!(layer instanceof RasterLayer)) {
      return undefined;
    }
    return { layer, buf: { pixels: layer.pixels, width: doc.width, height: doc.height } };
  }

  private _begin(ctx: ContextLike) {
    this.checkLayer(ctx);

    const doc = paintCtx(ctx).doc;
    const { radius, spacing } = this.getInputs();
    this._falloff = sampleFalloff(this.inputs.falloff.getValue());
    this._spacer = new DabSpacer(dabStep(radius, spacing));
    this._placed = 0;
    this._tiles ??= new TileStore(doc.width, doc.height);
  }

  private _placePoints(ctx: ContextLike) {
    const target = this._target(ctx);
    const spacer = this._spacer;
    const tiles = this._tiles;
    if (!target || !spacer || !tiles) {
      return;
    }

    const points = this.inputs.points.getValue();
    const dab = this.inputs.brushType.getValue() === BrushTypes.BLUR ? blurDab : drawDab;
    const settings = {
      radius  : this.inputs.radius.getValue(),
      strength: this.inputs.strength.getValue(),
      color   : this.inputs.color.getValue(),
      falloff : this._falloff!,
    };

    for (; this._placed + 1 < points.length; this._placed += 2) {
      const dabs = spacer.add(points[this._placed], points[this._placed + 1]);

      for (let i = 0; i < dabs.length; i += 2) {
        const rect = dabRect(target.buf, dabs[i], dabs[i + 1], settings.radius);
        if (!rect) {
          continue;
        }

        tiles.touch(target.buf, rect);
        const changed = dab(target.buf, dabs[i], dabs[i + 1], settings);
        if (changed) {
          target.layer.markDirty(changed);
        }
      }
    }
  }

  private _complete(ctx: ContextLike) {
    const target = this._target(ctx);
    if (target && this._tiles) {
      this._tiles.finish(target.buf);
    }
    this._notify(ctx);
  }

  private _restore(
    ctx: ContextLike,
    write: (tiles: TileStore, buf: PixelBuffer) => PixelRect | undefined
  ) {
    const target = this._target(ctx);
    if (!target || !this._tiles) {
      return;
    }

    const rect = write(this._tiles, target.buf);
    if (rect) {
      target.layer.markDirty(rect);
    }
    this._notify(ctx);
  }

  private _notify(ctx: ContextLike) {
    ctx.api.notifyChange(`doc.layers[${this.inputs.layer.getValue()}].revision`);
  }
}

/**
 * The gesture of {@link StrokeOp}: the press leaves a dab, each move adds points, release ends the
 * stroke, and Escape, a cancelled pointer or a second touch withdraws it.
 */
export class StrokeHandler extends ToolHandler<StrokeOp> {
  /** The editor the stroke was started in. */
  host: StrokeHost | undefined;
  /** The press that started the gesture, set by the canvas, and the run it began once started. */
  press: GesturePress | undefined;
  gesture: GestureRun | undefined;

  private readonly _own = new OwnPointer();

  start(ctx: ContextLike, how?: GestureStart) {
    this.op.checkLayer(ctx);
    this._own.follow(this.press?.cause as PointerEvent | undefined);
    this.gesture = startGesture(this.press);
    super.start(ctx, how);

    // the press itself leaves a dab, so a click without movement paints
    this.apply();
  }

  on_pointermove(e: PointerEvent) {
    const host = this.host;
    if (!host || !this._isOwn(e)) {
      return;
    }

    this._own.follow(e);
    this.gesture?.take("stroke.move", noFacts, e);
    const events = e.getCoalescedEvents?.() ?? [];
    for (const ev of events.length > 0 ? events : [e]) {
      const [x, y] = host.eventToDoc(ev);
      this.inputs.points.push(x);
      this.inputs.points.push(y);
    }

    this.apply();
  }

  on_pointerup(e: PointerEvent) {
    if (this._isOwn(e)) {
      this.gesture?.take("stroke.release", noFacts, e);
      this.end();
    }
  }

  on_pointercancel(e: PointerEvent) {
    if (this._isOwn(e)) {
      this.gesture?.take("stroke.cancel", noFacts, e);
      this.end(true);
    }
  }

  /** A second touch withdraws the stroke, with nothing painted, and pinches the view. */
  on_extrapointerdown(e: PointerEvent) {
    return claimSecondTouch(this, this._own, e, this.host, () =>
      this.gesture?.take("stroke.cancel", noFacts, e)
    );
  }

  on_keydown(e: KeyboardEvent) {
    // every other key is ignored; the library's default would end the stroke on Space
    if (e.key === "Escape") {
      this.gesture?.take("stroke.escape", noFacts, e);
      this.end(true);
    } else {
      this.gesture?.hold(keyEvent(e), noFacts, e);
    }
  }

  end(cancelled?: boolean) {
    this.gesture = this.press = this.host = undefined;
    super.end(cancelled);
  }

  private _isOwn(e: PointerEvent) {
    return this.ownPointer === undefined || e.pointerId === this.ownPointer.id;
  }
}
