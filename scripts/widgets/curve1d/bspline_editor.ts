import { UIBase, Icons, PackFlags } from "../../core/ui_base";
import type { Container } from "../../core/ui";
import type { IContextBase } from "../../core/context_base";
import type { Curve1D } from "../../path-controller/curve/curve1d";
import { CurveFlags } from "../../path-controller/curve/curve1d_base";
import {
  BSplineCurve,
  SplineTemplateIcons,
  SplineTemplates,
  type Curve1DPoint,
} from "../../path-controller/curve/curve1d_bspline";
import {
  BSplineTransformHandler,
  BSplineTransformOp,
} from "../../path-controller/curve/curve1d_bspline_ops";
import { HotKey, KeyMap } from "../../path-controller/util/simple_events";
import { CurveEditor, registerCurveEditor, type CurveEditorBinding } from "./curve_editor";

/** How near a press or the pointer must come to a point to reach it, in canvas pixels. */
const PICK_RADIUS = 19;

/**
 * The B-spline curve's editor: the template strip, the point buttons, Degree and Interpolating,
 * and the canvas, where a press selects or adds a point and drags it as one modal tool (J99).
 */
export class BSplineCurveEditor extends CurveEditor {
  /** The id of the point under the pointer, which X and Delete delete (D7). */
  hover: number | undefined;
  keymap: KeyMap<IContextBase>;

  constructor() {
    super();

    const deleteHovered = () => this.deleteHovered();
    this.keymap = new KeyMap([
      new HotKey("X", [], deleteHovered, "Delete Point"),
      new HotKey("Delete", [], deleteHovered, "Delete Point"),
    ]);
  }

  build(container: Container, binding: CurveEditorBinding) {
    super.build(container, binding);

    const strip = container.row().strip();
    for (const key in SplineTemplates) {
      const uiname = (key[0] + key.slice(1).toLowerCase()).replace(/_/g, " ");
      const template = SplineTemplates[key as keyof typeof SplineTemplates];

      const button = strip.iconbutton(-1, uiname, () => {
        void this.runTool("curve1d.bspline_load_template", { template });
      });
      button.iconsheet = 0;
      button.customIcon = SplineTemplateIcons[key];
    }

    let row = container.row();
    if (Icons.LARGE_X === undefined) {
      console.error("Curve widget expects Icons.LARGE_X icon for delete button.");
    }
    row.iconbutton(Icons.LARGE_X ?? Icons.TINY_X, "Delete Point", () => {
      void this.runTool("curve1d.bspline_delete_point");
    });
    row.button("Reset", () => {
      void this.runTool("curve1d.reset_bspline");
    });
    row.prop(
      this.subPath("active.deg"),
      PackFlags.SIMPLE_NUMSLIDERS,
      binding.massPath("active.deg")
    );

    // the first check box inside the widget, as paint's tests find it
    row = container.row();
    row.prop(this.subPath("active.interpolating"), 0, binding.massPath("active.interpolating"));

    const canvas = binding.canvas;
    // focusable by a press, so X and Delete reach it, but kept out of the tab order
    canvas.tabIndex = -1;
    // raw-listener: a press starts the drag's gesture, which takes the pointer from there
    canvas.addEventListener("pointerdown", this.onPointerDown);
    // raw-listener: hover only moves the editor's own marker, and writes nothing
    canvas.addEventListener("pointermove", this.onPointerMove);
    // raw-listener: hover ends when the pointer leaves the canvas
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    // raw-listener: X and Delete act on the hovered point, so they reach the canvas only
    canvas.addEventListener("keydown", this.onKeyDown);
  }

  destroy() {
    const canvas = this.binding?.canvas;
    canvas?.removeEventListener("pointerdown", this.onPointerDown);
    canvas?.removeEventListener("pointermove", this.onPointerMove);
    canvas?.removeEventListener("pointerleave", this.onPointerLeave);
    canvas?.removeEventListener("keydown", this.onKeyDown);
  }

  /** The bound curve's B-spline, when that is its active type. */
  spline(): BSplineCurve | undefined {
    const gen = this.curve()?.generators.active;
    return gen instanceof BSplineCurve ? gen : undefined;
  }

  /** Client coordinates in curve units. */
  toCurve(clientX: number, clientY: number): [number, number] {
    const r = this.binding.canvas.getBoundingClientRect();
    const dpi = UIBase.getDPI();
    const [scale, offset] = this.binding.drawTransform;

    const x = (clientX - r.left) * dpi;
    const y = (clientY - r.top) * dpi;
    return [x / scale - offset[0], -y / scale - offset[1]];
  }

  /** The point nearest (x, y) in curve units, within reach of the pointer. */
  pick(spline: BSplineCurve, x: number, y: number): Curve1DPoint | undefined {
    const limit = PICK_RADIUS / this.binding.drawTransform[0];
    let best = limit * limit;
    let found: Curve1DPoint | undefined;

    for (const p of spline.points) {
      const dx = x - p.sco[0];
      const dy = y - p.sco[1];
      const dis = dx * dx + dy * dy;
      if (dis < best) {
        best = dis;
        found = p;
      }
    }

    return found;
  }

  onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.binding.disabled()) {
      return;
    }

    const curve = this.curve();
    const spline = this.spline();
    if (!curve || !spline) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    this.binding.canvas.focus({ preventScroll: true });

    const [x, y] = this.toCurve(e.x, e.y);
    const hit = this.pick(spline, x, y);
    this.hover = hit?.eid;

    // the select and the add are part of the gesture, which commits one step from here (J99)
    const gestureStart = curve.copy();
    if (hit) {
      const state = e.shiftKey ? !(hit.flag & CurveFlags.SELECT) : true;
      void this.runTool("curve1d.bspline_select_point", {
        point: hit.eid,
        state,
        unique: !e.shiftKey,
      });
    } else {
      void this.runTool("curve1d.bspline_add_point", { x, y }, false);
    }

    this.startDrag(gestureStart, e);
  };

  /**
   * Starts the drag of the selected points, and returns its handler. `gestureStart` is the
   * curve as the press found it, which a cancel puts back.
   */
  startDrag(gestureStart: Curve1D | undefined, e?: PointerEvent) {
    const op = new BSplineTransformOp<IContextBase>();
    op.inputs.dataPath.setValue(this.binding.path);
    // the op measures the drag in client pixels, and the canvas is drawn in device pixels
    op.inputs.dpi.setValue(UIBase.getDPI() / this.binding.drawTransform[0]);

    const handler = new BSplineTransformHandler<IContextBase>();
    handler.gestureStart = gestureStart as unknown as typeof handler.gestureStart;
    handler.commit = (ctx, commitOp) => {
      void this.runTool(commitOp, {}, true, undefined, ctx);
    };

    const ctx = this.binding.ctx();
    void ctx.toolstack.execTool(ctx, op, e, { handler });
    return handler;
  }

  onPointerMove = (e: PointerEvent) => {
    const spline = this.spline();
    if (!spline) {
      return;
    }

    const [x, y] = this.toCurve(e.x, e.y);
    const eid = this.pick(spline, x, y)?.eid;
    if (eid !== this.hover) {
      this.hover = eid;
      this.binding.redraw();
    }
  };

  onPointerLeave = () => {
    if (this.hover !== undefined) {
      this.hover = undefined;
      this.binding.redraw();
    }
  };

  onKeyDown = (e: KeyboardEvent) => {
    if (this.binding.disabled()) {
      return;
    }
    if (this.hover !== undefined && this.keymap.handle(this.binding.ctx(), e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  /** Deletes the point under the pointer, through the delete tool (D7). */
  deleteHovered() {
    if (this.hover === undefined) {
      return;
    }

    const point = this.hover;
    this.hover = undefined;
    void this.runTool("curve1d.bspline_delete_point", { point });
  }

  draw(g: CanvasRenderingContext2D) {
    const spline = this.spline();
    if (!spline) {
      return;
    }

    const w = 0.03;
    for (const p of spline.points) {
      if (p.eid === this.hover) {
        g.fillStyle = "green";
      } else if (p.flag & CurveFlags.SELECT) {
        g.fillStyle = "red";
      } else {
        g.fillStyle = "orange";
      }

      g.beginPath();
      g.rect(p.sco[0] - w / 2, p.sco[1] - w / 2, w, w);
      g.fill();
    }
  }
}

registerCurveEditor("BSplineCurve", BSplineCurveEditor);
