import { DataAPI } from "../../path-controller/controller/controller";
import { Curve1D } from "../../path-controller/curve/curve1d";
import { ToolStack } from "../../path-controller/toolsys/toolstack";
import { updateToolSysAPI } from "../../path-controller/toolsys/toolsys";
import type { IContextBase } from "../../core/context_base";

// Imported by the curve widget and never re-exported, so the class stays out of the barrel

let sharedApi: DataAPI | undefined;

/**
 * The context an unbound curve widget writes through: it holds only the widget's own curve, at
 * the path `curve`, so its editor has the one code path a bound widget's has (D4).
 */
export class LocalCurveContext {
  curve: Curve1D;
  state = {};
  toolstack: ToolStack;
  readonly #host: () => IContextBase | undefined;

  /** `host` gives the context of the widget's app, whose screen this context lends. */
  constructor(curve: Curve1D, host: () => IContextBase | undefined) {
    this.curve = curve;
    this.#host = host;
    this.toolstack = new ToolStack(this as never);
    this.toolstack.ctx = this as never;
  }

  /** One api for every local context, so each widget does not build its own tool tree. */
  get api(): DataAPI {
    if (sharedApi === undefined) {
      const api = new DataAPI();
      const st = api.mapStruct(LocalCurveContext);
      st.curve1d("curve", "curve", "Curve");
      api.rootContextStruct = st;
      updateToolSysAPI(api);
      sharedApi = api;
    }

    return sharedApi;
  }

  /** The app's screen, for tooltips, copy and paste, and a modal tool's pointer capture. */
  get screen() {
    return this.#host()?.screen;
  }

  toLocked() {
    return this;
  }
}
