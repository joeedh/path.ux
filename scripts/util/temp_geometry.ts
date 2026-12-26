import type { AnyToolHandler } from "../path-controller/toolsys/toolhandler";
import type { Vector2Like } from "../path-controller/util/vectormath";
import type { Overdraw } from "./ScreenOverdraw";
import "./ScreenOverdraw";

// TypeScript requires `any` of a mixin's base
type HandlerBase = new (...args: any[]) => AnyToolHandler;

// a type alias, because an app that emits declarations could not name an interface from this file
type WithTempGeometry = new (...args: any[]) => {
  /** What was drawn and not reset. */
  tempGeom: Element[];
  /** The layer the geometry is drawn on, made at the first call. Throws before `start`. */
  getOverdraw(): Overdraw;
  /** Draws a line between two points in screen pixels. */
  makeTempLine(
    v1: Vector2Like | number[],
    v2: Vector2Like | number[],
    color?: string
  ): SVGLineElement;
  /** Draws a label at a point in screen pixels. */
  makeTempText(
    text: string,
    x: number,
    y: number,
    args?: Parameters<Overdraw["text"]>[3]
  ): HTMLDivElement;
  /** Removes what was drawn, so that the next move can draw it again. */
  resetTempGeom(): void;
};

/**
 * Adds lines and labels drawn over the screen to a `ToolHandler` class. They go when the gesture
 * ends:
 *
 * ```ts
 * class MeasureHandler extends TempGeometry(ToolHandler<MeasureOp>) {}
 * ```
 */
export function TempGeometry<Base extends HandlerBase>(base: Base): Base & WithTempGeometry {
  return class TempGeometryHandler extends base {
    _overdraw: Overdraw | undefined;
    tempGeom: Element[] = [];

    getOverdraw(): Overdraw {
      if (this._overdraw === undefined) {
        const screen = this.ctx?.screen;
        if (!screen) {
          throw new Error("Temporary geometry can be drawn only while the gesture runs");
        }
        this._overdraw = document.createElement("overdraw-x") as Overdraw;
        this._overdraw.start(screen);
        // a gesture whose start threw settles without a call to `end`
        void this.done.then(() => this._endOverdraw());
      }
      return this._overdraw;
    }

    makeTempLine(v1: Vector2Like | number[], v2: Vector2Like | number[], color?: string) {
      const line = this.getOverdraw().line(v1, v2, color);
      this.tempGeom.push(line);
      return line;
    }

    makeTempText(text: string, x: number, y: number, args?: Parameters<Overdraw["text"]>[3]) {
      const label = this.getOverdraw().text(text, x, y, args);
      this.tempGeom.push(label);
      return label;
    }

    resetTempGeom() {
      for (const elem of this.tempGeom) {
        elem.remove();
      }
      this.tempGeom.length = 0;
    }

    override end(cancelled?: boolean) {
      this._endOverdraw();
      super.end(cancelled);
    }

    _endOverdraw() {
      this.resetTempGeom();
      this._overdraw?.end();
      this._overdraw = undefined;
    }
  };
}
