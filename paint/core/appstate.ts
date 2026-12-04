import { simple } from "path.ux";

import { PaintContext } from "./context";
import "../editors/canvas/canvas_editor";

/** The paint app's state: the data API, the context, the toolstack and the screen. */
export class PaintAppState extends simple.AppState {
  constructor() {
    super(PaintContext);

    this.fileMagic = "PXPT";
    this.fileExt = "pxpaint";
  }
}
