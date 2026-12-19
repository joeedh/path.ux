import type { Container, ContextLike } from "path.ux";

import { getToolMode, type ToolMode } from "./toolmode";

/**
 * A container whose contents belong to the active tool mode, built again when the mode changes.
 * The canvas header and the phone's context row both hold one.
 */
export class ModeControls {
  private _con: Container<ContextLike> | undefined;
  private _mode: number | undefined;

  /** `build` fills the container for a mode; `refresh`, if given, runs at every update. */
  constructor(
    private readonly build: (con: Container<ContextLike>, mode: ToolMode) => void,
    private readonly refresh?: (con: Container<ContextLike>, mode: ToolMode) => void
  ) {}

  /** The container the controls go in, or undefined before `attach`. */
  get container() {
    return this._con;
  }

  /** Puts the controls in `con`, built for `mode`. */
  attach(con: Container<ContextLike>, mode: number | undefined) {
    this._con = con;
    this.rebuild(mode);
  }

  /** Lets go of the container, as a header taken away does. */
  detach() {
    this._con = undefined;
    this._mode = undefined;
  }

  /** Empties the container and builds it for `mode`. */
  rebuild(mode: number | undefined) {
    const con = this._con;
    if (!con) {
      return;
    }
    con.clear();
    this._mode = mode;
    const toolMode = mode === undefined ? undefined : getToolMode(mode);
    if (toolMode) {
      this.build(con, toolMode);
    }
  }

  /** Builds the controls again if the mode is no longer the one they were built for. */
  update(mode: number | undefined) {
    if (!this._con) {
      return;
    }
    if (mode !== this._mode) {
      this.rebuild(mode);
    }
    const toolMode = mode === undefined ? undefined : getToolMode(mode);
    if (toolMode && this.refresh) {
      this.refresh(this._con, toolMode);
    }
  }
}
