import { CreateSnapshot, simple, nstructjs, Vector4, type DataAPI, type DataStruct } from "path.ux";
import { Brush, BrushTypes } from "./brush";
import { PaintIcons } from "../core/icon_ids";

/** The tool modes. The mode registry in paint/toolmodes holds one mode for each. */
export const ToolModes = {
  PAINT: 0,
  SHAPE: 1,
} as const;

export const ShapeTools = {
  SELECT : 0,
  RECT   : 1,
  ELLIPSE: 2,
  LINE   : 3,
} as const;

/**
 * The tool mode, the brushes and the shape tool, with the defaults for a new shape.
 * Saved in the file and kept off the undo stack. Each mode keeps its own active tool.
 */
export class ToolSettings extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
paint.ToolSettings {
  mode        : int;
  brushes     : array(paint.Brush);
  activeBrush : int;
  shapeTool   : int;
  fill        : vec4;
  stroke      : vec4;
  strokeWidth : double;
  useFill     : bool;
  useStroke   : bool;
  idgen       : int;
}
`
  );

  mode: number = ToolModes.PAINT;
  brushes: Brush[] = [];
  activeBrush = -1;
  shapeTool: number = ShapeTools.SELECT;
  fill = new Vector4([0.85, 0.85, 0.85, 1]);
  stroke = new Vector4([0.1, 0.1, 0.1, 1]);
  strokeWidth = 2;
  useFill = true;
  useStroke = true;
  idgen = 1;
  // the settings as written when the file was made or opened: they are noUndo, so an edit of
  // one runs no tool, and only a comparison tells it
  private _opened: string | undefined;

  /** Notes the settings as they are now, which a new or opened file holds. */
  markOpened() {
    this._opened = this.fingerprint();
  }

  /** Whether the settings differ from what `markOpened` noted, or nothing was noted. */
  changedSinceOpened(): boolean {
    return this._opened !== this.fingerprint();
  }

  /** The settings as a save would write them, to compare. */
  fingerprint() {
    return JSON.stringify(nstructjs.writeJSON(this));
  }

  /** The settings a new file starts with: one draw brush and one blur brush. */
  static create() {
    const tools = new ToolSettings();

    const draw = tools.addBrush("Draw", BrushTypes.DRAW);
    const blur = tools.addBrush("Blur", BrushTypes.BLUR);
    blur.radius = 24;
    blur.strength = 0.5;

    tools.activeBrush = draw.id;
    return tools;
  }

  addBrush(name: string, type: number) {
    const brush = new Brush();
    brush.id = this.idgen++;
    brush.name = name;
    brush.type = type;
    this.brushes.push(brush);
    return brush;
  }

  getBrush(id: number) {
    return this.brushes.find((brush) => brush.id === id);
  }

  /** What the brush list shows, so a watcher on `tools.brushes` sees a brush added or renamed. */
  [CreateSnapshot](): string {
    return [this.activeBrush, ...this.brushes.map((b) => `${b.id}:${b.name}`)].join("|");
  }

  /**
   * Puts right what a loaded file can hold but the app never writes: no brushes at all, an id
   * counter at or below a brush's id, and an active brush that is gone. True when it had to add
   * brushes.
   */
  repairLoaded(): boolean {
    this.idgen = Math.max(this.idgen, ...this.brushes.map((brush) => brush.id + 1));

    const empty = this.brushes.length === 0;
    if (empty) {
      const defaults = ToolSettings.create();
      for (const brush of defaults.brushes) {
        brush.id = this.idgen++;
        this.brushes.push(brush);
      }
    }
    if (!this.getBrush(this.activeBrush)) {
      this.activeBrush = this.brushes[0].id;
    }
    return empty;
  }

  /** The active brush. A file always holds at least one. */
  get brush(): Brush {
    return this.getBrush(this.activeBrush) ?? this.brushes[0];
  }

  static defineAPI(api: DataAPI, st: DataStruct) {
    st.enum("mode", "mode", ToolModes, "Mode")
      .uiNames({ PAINT: "Paint", SHAPE: "Shape" })
      // each names its key on the canvas (canvas_editor.ts), as the button's tooltip
      .descriptions({ PAINT: "Paint with brushes (B)", SHAPE: "Draw and edit shapes (V)" })
      .icons({ PAINT: PaintIcons.PAINT_MODE, SHAPE: PaintIcons.SHAPE_MODE })
      .noUndo();
    st.enum("shapeTool", "shapeTool", ShapeTools, "Shape Tool")
      .uiNames({ SELECT: "Select", RECT: "Rectangle", ELLIPSE: "Ellipse", LINE: "Line" })
      // each names its key in shape mode (shape_mode.ts buildKeymap)
      .descriptions({
        SELECT : "Select shapes, move them, or drag a corner to resize one (S)",
        RECT   : "Draw rectangles (R)",
        ELLIPSE: "Draw ellipses (E)",
        LINE   : "Draw lines (L)",
      })
      .icons({
        SELECT : PaintIcons.TOOL_SELECT,
        RECT   : PaintIcons.TOOL_RECT,
        ELLIPSE: PaintIcons.TOOL_ELLIPSE,
        LINE   : PaintIcons.TOOL_LINE,
      })
      .noUndo();
    st.int("activeBrush", "activeBrush", "Active Brush").noUndo();

    st.color4("fill", "fill", "Fill").noUndo();
    st.color4("stroke", "stroke", "Stroke").noUndo();
    st.float("strokeWidth", "strokeWidth", "Stroke Width")
      .range(0, 64)
      .step(0.5)
      .decimalPlaces(1)
      .noUnits()
      .noUndo();
    st.bool("useFill", "useFill", "Fill").noUndo();
    st.bool("useStroke", "useStroke", "Stroke").noUndo();

    const brushStruct = api.mapStruct(Brush, true);
    st.struct("brush", "brush", "Brush", brushStruct);

    st.list<ToolSettings, number, Brush | undefined>("", "brushes", {
      getStruct() {
        return brushStruct;
      },
      get(_api: DataAPI, tools: ToolSettings, key: number) {
        return tools.getBrush(key);
      },
      getKey(_api: DataAPI, _tools: ToolSettings, brush: Brush | undefined) {
        return brush?.id;
      },
      getActive(_api: DataAPI, tools: ToolSettings) {
        return tools.brush;
      },
      setActive(api: DataAPI, tools: ToolSettings, brush: Brush | undefined) {
        if (brush) {
          tools.activeBrush = brush.id;
          api.notifyChange();
        }
      },
      getIter(_api: DataAPI, tools: ToolSettings) {
        return tools.brushes;
      },
      getLength(_api: DataAPI, tools: ToolSettings) {
        return tools.brushes.length;
      },
    });

    return st;
  }
}
simple.DataModel.register(ToolSettings);
