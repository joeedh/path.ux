import { ToolOp, ToolRefusedError, UndoFlags } from "../../path-controller/toolsys/toolop";
import { ToolHandler, type GestureStart } from "../../path-controller/toolsys/toolhandler";
import type { ContextLike, ToolOpAny } from "../../path-controller/controller/controller_abstract";
import * as util from "../../path-controller/util/util";
import { trackFractionOf, trackValue, type SliderDragHost } from "./touch_mode";

// The slider panel's two drags. Neither op has an undo of its own: a drag writes through the
// slider, which folds its writes into the panel session's step

/** A drag on the slider panel, from the press to the release. */
abstract class SliderDragHandler<Op extends ToolOpAny> extends ToolHandler<Op> {
  protected host: SliderDragHost | undefined;
  /** The value at the press, which a cancel puts back. */
  protected pressValue = 0;
  protected value = 0;
  protected pressType = "mouse";
  /** The press's pointer lifted before the drag began, which then ends as soon as it starts. */
  liftedEarly = false;

  constructor(host?: SliderDragHost, e?: PointerEvent) {
    super();
    this.host = host;
    if (host !== undefined) {
      this.pressValue = this.value = host.target.value;
    }
    if (e !== undefined) {
      this.pressType = e.pointerType || "mouse";
    }
  }

  override start(ctx: ContextLike, how?: GestureStart) {
    // the panel can close before the drag starts
    if (this.ended) {
      return;
    }
    if (this.host === undefined) {
      throw new ToolRefusedError("This drag starts from a press on a slider's panel", this.op);
    }
    super.start(ctx, how);
    if (this.liftedEarly) {
      this.end();
    }
  }

  /** Writes `value` while realtime, or only shows it. */
  protected move(value: number, offset?: number) {
    const host = this.host;
    if (host === undefined) {
      return;
    }
    this.value = host.target.clamp(value);
    if (host.target.realtime) {
      host.target.write(this.value);
    } else {
      host.target.preview(this.value);
    }
    host.dragShow(this.value, offset);
  }

  on_pointerup(_e: PointerEvent) {
    this.end();
  }

  /**
   * Ends the drag and tells the panel. A cancel puts the press value back. A drag that was not
   * realtime writes its value here, once.
   */
  override end(cancelled = false) {
    const host = this.host;
    this.host = undefined;
    if (host !== undefined && cancelled) {
      host.target.write(this.pressValue, false);
      host.dragShow(this.pressValue, 0);
    } else if (host !== undefined && !host.target.realtime && this.value !== this.pressValue) {
      host.target.write(this.value);
    }
    super.end(cancelled);
    host?.dragEnded(cancelled);
  }
}

/** Changes a slider by its panel's ruler, in the gesture {@link SliderRulerHandler}. */
export class SliderRulerOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Drag Ruler",
      description: "Drag to change the value",
      toolpath   : "numslider.ruler",
      modal      : SliderRulerHandler,
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/**
 * Drags a slider panel's ruler. The ticks follow the finger 1:1, and the value moves as the
 * roller's does: `dx × step × 0.1 × slideSpeed`, raised to `expRate` unless the slider is linear.
 */
export class SliderRulerHandler extends SliderDragHandler<SliderRulerOp> {
  private avg: util.MovingAvg | undefined;
  private lastX: number | undefined;
  /** The drag's travel in value units before `expRate`. */
  private travel = 0;
  private offset = 0;
  private step = 1;

  constructor(host?: SliderDragHost, e?: PointerEvent) {
    super(host, e);
    if (host !== undefined) {
      this.step = host.target.step;
    }
    this.avg = new util.MovingAvg(this.pressType === "touch" ? 8 : 2);
    if (e !== undefined) {
      this.lastX = this.avg.add(e.clientX);
    }
  }

  on_pointermove(e: PointerEvent) {
    const host = this.host;
    if (host === undefined || this.avg === undefined) {
      return;
    }
    const x = this.avg.add(e.clientX);
    if (this.lastX === undefined) {
      this.lastX = x;
      return;
    }
    let dx = x - this.lastX;
    this.lastX = x;
    if (host.fine) {
      dx *= 0.1;
    }

    const target = host.target;
    const slide = target.slider.numeric.slideSpeed;
    const travel = this.travel + dx * this.step * 0.1 * slide;
    const [lo, hi] = target.range;
    const value = this.pressValue + this.shape(travel);

    if (value < lo || value > hi) {
      // the ticks stop at a hard limit, and the travel waits there so a turn back answers at once
      const limit = value < lo ? lo : hi;
      this.travel = this.unshape(limit - this.pressValue);
      this.move(limit, this.offset);
      return;
    }

    this.travel = travel;
    this.offset += dx;
    this.move(value, this.offset);
  }

  private exp(): number {
    const host = this.host;
    return host === undefined || host.target.linear ? 1 : host.target.slider.numeric.expRate;
  }

  /** The roller's curve: the travel raised to `expRate`, keeping its sign. */
  private shape(travel: number) {
    return Math.sign(travel) * Math.pow(Math.abs(travel), this.exp());
  }

  private unshape(delta: number) {
    return Math.sign(delta) * Math.pow(Math.abs(delta), 1 / this.exp());
  }
}

/** Changes a slider by its panel's track, in the gesture {@link SliderTrackHandler}. */
export class SliderTrackOp extends ToolOp<{}, {}, ContextLike> {
  static tooldef() {
    return {
      uiname     : "Drag Track",
      description: "Drag to change the value",
      toolpath   : "numslider.track",
      modal      : SliderTrackHandler,
      undoflag   : UndoFlags.NO_UNDO,
      inputs     : {},
      outputs    : {},
    };
  }
}

/**
 * Drags a slider panel's track. The press moves the thumb to the finger and it follows; with
 * Fine on, the thumb moves from where it was at a tenth of the finger's rate.
 */
export class SliderTrackHandler extends SliderDragHandler<SliderTrackOp> {
  private lastX = 0;
  private fraction = 0;

  constructor(host?: SliderDragHost, e?: PointerEvent) {
    super(host, e);
    if (host !== undefined && e !== undefined) {
      this.lastX = e.clientX;
      if (host.fine) {
        this.fraction = trackFractionOf(host.target, host.target.value).fraction;
      } else {
        this.fraction = host.trackFraction(e.clientX);
        this.move(trackValue(host.target, this.fraction));
      }
    }
  }

  on_pointermove(e: PointerEvent) {
    const host = this.host;
    if (host === undefined) {
      return;
    }
    if (host.fine) {
      const length = Math.max(host.trackLength(), 1);
      this.fraction += ((e.clientX - this.lastX) / length) * 0.1;
      this.fraction = Math.min(Math.max(this.fraction, 0), 1);
    } else {
      this.fraction = host.trackFraction(e.clientX);
    }
    this.lastX = e.clientX;
    this.move(trackValue(host.target, this.fraction));
  }
}

ToolOp.register(SliderRulerOp as unknown as Parameters<typeof ToolOp.register>[0]);
ToolOp.register(SliderTrackOp as unknown as Parameters<typeof ToolOp.register>[0]);
