import {
  color2css,
  PackFlags,
  type Container,
  type CSSFont,
  type IconCheck,
  type IContextBase,
  type Label,
  type ListItem,
  type PopupContainer,
  type UIBase,
} from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import { Brush, BrushTypes } from "../../model/brush";
import { paintCtx } from "../../ops/op_base";
import { ShapeTools, ToolModes } from "../../model/toolsettings";
import { setButtonText } from "../button_text";

/** The bar the picker opens over, whose `phonebar` theme values the picker reads. */
export interface PickerHost extends UIBase {
  /** The page y of the main bar's top edge: the context row and the tiles. */
  readonly pickerBottom: number;
}

/** A choice in the picker: a check bound to one enum value, its icon beside or over a word. */
interface Choice {
  readonly tile: Container<IContextBase>;
  readonly check: IconCheck<IContextBase>;
  readonly word: Label<IContextBase>;
}

const MODES = [
  {
    value: ToolModes.PAINT,
    text : "Paint",
    icon : PaintIcons.PAINT_MODE,
    help : "Paint on a raster layer with a brush",
  },
  {
    value: ToolModes.SHAPE,
    text : "Shape",
    icon : PaintIcons.SHAPE_MODE,
    help : "Draw shapes on a vector layer, and select and move them",
  },
];

/** The shape tools, as the picker's tiles and the tool tile name them. */
export const SHAPE_TOOLS = [
  {
    key  : "SELECT",
    value: ShapeTools.SELECT,
    text : "Select",
    icon : PaintIcons.TOOL_SELECT,
    help : "Tap a shape to pick it, drag it to move it, or drag a square corner to resize it",
  },
  {
    key  : "RECT",
    value: ShapeTools.RECT,
    text : "Rectangle",
    icon : PaintIcons.TOOL_RECT,
    help : "Drag on the canvas to draw a rectangle",
  },
  {
    key  : "ELLIPSE",
    value: ShapeTools.ELLIPSE,
    text : "Ellipse",
    icon : PaintIcons.TOOL_ELLIPSE,
    help : "Drag on the canvas to draw an ellipse",
  },
  {
    key  : "LINE",
    value: ShapeTools.LINE,
    text : "Line",
    icon : PaintIcons.TOOL_LINE,
    help : "Drag on the canvas to draw a line",
  },
];

const CAPTIONS: Record<number, string> = {
  [ToolModes.PAINT]: "New brushes and their settings are in Properties.",
  [ToolModes.SHAPE]: "Drag on the canvas to draw. Select picks, moves, resizes and boxes shapes.",
};

/**
 * The phone's tool picker: a popover over the main bar holding the Paint and Shape switch, then
 * the brush list or the four shape tools. It binds the datapaths the desktop header binds, and
 * closes at a press outside it or once a brush or a shape tool is chosen.
 */
export class ToolPicker {
  private popup: PopupContainer | undefined;
  private body: Container<IContextBase> | undefined;
  private builtMode: number | undefined;
  private choices: Choice[] = [];
  // the brush and shape tool when the picker opened, so a new one closes it
  private chosen = "";
  // whether the picker was open when the latest press began, which closes it before the tap ends
  private openAtPress = false;

  constructor(private readonly host: PickerHost) {
    // raw-listener: notes whether the picker was open as a press began, and takes nothing from it
    window.addEventListener("pointerdown", () => (this.openAtPress = this.isOpen), {
      capture: true,
    });
  }

  /** Whether the picker is on screen. */
  get isOpen() {
    return this.popup?.isConnected ?? false;
  }

  /**
   * Opens the picker, or closes it. A tap on the tool tile while the picker is open closes it
   * at the press, so that tap must not open it again.
   */
  toggle() {
    const wasOpen = this.isOpen || this.openAtPress;
    this.openAtPress = false;
    if (wasOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  open() {
    const host = this.host;
    const screen = host.getScreen();
    if (!screen || this.isOpen) {
      return;
    }
    const num = (key: string) => host.getDefault(key) as number;
    // placed inside the screen here, so the clamp, which a delay of 0 skips, has nothing to do
    const popup = screen.popup(host, 0, 0, "click", 0);
    popup.setAttribute("data-tool-picker", "");
    // the popup only places the picker, whose own box draws it
    popup.frameless = true;
    popup.noMarginsOrPadding();
    const margin = num("PickerMargin");
    Object.assign(popup.style, {
      top   : "",
      left  : `${margin}px`,
      bottom: `${window.innerHeight - host.pickerBottom + margin}px`,
      width : `${window.innerWidth - margin * 2}px`,
    });

    const box = popup.col();
    box.noMarginsOrPadding();
    box.background = host.getDefault("PickerBG") as string;
    Object.assign(box.style, {
      width       : "100%",
      padding     : `${num("PickerPadding")}px`,
      boxSizing   : "border-box",
      border      : `1px solid ${host.getDefault("border-color") as string}`,
      borderRadius: `${num("border-radius")}px`,
      boxShadow   : host.getDefault("PickerShadow") as string,
      gap         : `${num("PickerGap")}px`,
    });

    const switcher = box.row();
    switcher.noMarginsOrPadding();
    switcher.style.width = "100%";
    for (const mode of MODES) {
      const choice = this.choice(switcher, `tools.mode == ${mode.value}`, mode, true);
      choice.tile.style.flex = "1";
      choice.tile.style.height = `${num("SegmentHeight")}px`;
    }

    this.body = box.col();
    this.body.noMarginsOrPadding();
    this.body.style.width = "100%";
    this.popup = popup;
    this.builtMode = undefined;
    this.update();
  }

  close() {
    const popup = this.popup;
    this.popup = this.body = undefined;
    this.choices = [];
    if (popup?.isConnected) {
      popup.end();
    }
  }

  /** Builds the picker's lower part for a new mode, draws the chosen items, and closes it once a choice is made. */
  update() {
    if (!this.isOpen) {
      if (this.popup) {
        this.close();
      }
      return;
    }
    const tools = paintCtx(this.host.ctx).tools;
    const chosen = `${tools.activeBrush}:${tools.shapeTool}`;
    if (this.builtMode === undefined) {
      this.chosen = chosen;
    } else if (chosen !== this.chosen) {
      this.close();
      return;
    }
    if (tools.mode !== this.builtMode) {
      this.buildBody(tools.mode);
    }
    for (const choice of this.choices) {
      this.syncChoice(choice);
    }
  }

  private buildBody(mode: number) {
    const body = this.body!;
    const host = this.host;
    body.clear();
    this.choices = this.choices.slice(0, MODES.length);
    this.builtMode = mode;
    body.style.gap = `${host.getDefault("PickerGap") as number}px`;

    if (mode === ToolModes.SHAPE) {
      const row = body.row();
      row.noMarginsOrPadding();
      row.style.width = "100%";
      row.style.gap = `${host.getDefault("PickerGap") as number}px`;
      for (const tool of SHAPE_TOOLS) {
        const choice = this.choice(row, `tools.shapeTool == ${tool.value}`, tool, false);
        Object.assign(choice.tile.style, {
          flex  : "1",
          height: `${host.getDefault("ShapeTileHeight") as number}px`,
          border: `1px solid ${host.getDefault("border-color") as string}`,
        });
      }
    } else {
      body.listbox("tools.brushes").decorateItems((item) => this.decorateBrush(item));
    }

    const caption = body.label(CAPTIONS[mode] ?? "");
    caption.font = host.getDefault("PickerCaption") as CSSFont;
    // a label's text is as wide as it runs (Label.init); the caption wraps at the picker's edge
    caption.checkInit();
    caption.dom.style.width = "100%";
  }

  // a dot of the brush's colour before its name and its radius at the row's end, both following it
  private decorateBrush(item: ListItem<IContextBase>) {
    const host = this.host;
    const px = (key: string) => `${host.getDefault(key) as number}px`;
    Object.assign(item.style, {
      alignItems: "center",
      gap       : px("BrushRowGap"),
      padding   : `0px ${px("BrushRowPadding")}`,
      boxSizing : "border-box",
    });

    const dot = document.createElement("span");
    dot.setAttribute("data-brush-dot", "");
    Object.assign(dot.style, {
      width       : px("BrushDotSize"),
      height      : px("BrushDotSize"),
      flexShrink  : "0",
      boxSizing   : "border-box",
      borderRadius: "50%",
      border      : `1px solid ${host.getDefault("border-color") as string}`,
    });
    const name = item.textLabel!;
    name.before(dot);
    name.style.flexGrow = "1";
    const size = item.label("");
    size.setAttribute("data-brush-size", "");

    let drawn = "";
    return (obj: unknown) => {
      const brush = obj as Brush;
      const fill =
        brush.type === BrushTypes.BLUR
          ? (host.getDefault("BrushBlurDot") as string)
          : color2css(brush.color);
      const text = `${Number(brush.radius.toFixed(1))} px`;
      const now = `${fill}|${text}|${item.is_active}`;
      if (now === drawn) {
        return;
      }
      drawn = now;
      dot.style.background = fill;
      size.text = text;
      size.font = host.getDefault(item.is_active ? "BrushSizeOnText" : "BrushSizeText") as CSSFont;
    };
  }

  /** Adds a tile holding the check bound to `path`, its icon beside the word or over it. */
  private choice(
    con: Container<IContextBase>,
    path: string,
    item: { text: string; icon: number; help: string },
    beside: boolean
  ): Choice {
    const host = this.host;
    const tile = beside ? con.row() : con.col();
    tile.noMarginsOrPadding();
    // the form the desktop's icon strips bind (container_enum.ts), true while the value is set
    const check = tile.check(path, "", PackFlags.USE_ICONS) as IconCheck<IContextBase>;
    // tools.mode and tools.shapeTool carry noUndo, which prop() reads for the desktop's strips
    check.useDataPathUndo = false;
    check.icon = item.icon;
    check.drawCheck = false;
    check.overrideClass("phonechoice");
    // on the tile too, since the help picker asks whatever lies under the finger
    setButtonText(check, item.help);
    tile.title = item.help;
    check.setCSS();
    const word = tile.label(item.text);
    word.style.pointerEvents = "none";
    Object.assign(tile.style, {
      alignItems    : "center",
      justifyContent: "center",
      gap           : beside ? `${host.getDefault("NameGap") as number}px` : "0px",
      borderRadius  : `${host.getDefault("border-radius") as number}px`,
      boxSizing     : "border-box",
    });
    // raw-listener: forwards a press on the tile's word or padding to its check, which does the work
    tile.addEventListener("click", (e: Event) => {
      if (!e.composedPath().includes(check as unknown as EventTarget)) {
        check.click();
      }
    });
    tile.setAttribute("data-choice", item.text);
    const choice = { tile, check, word };
    this.choices.push(choice);
    this.syncChoice(choice);
    return choice;
  }

  // the chosen item is drawn on the dark fill, as the open sheet's tile is
  private syncChoice({ tile, check, word }: Choice) {
    const host = this.host;
    const on = !!check.checked;
    const font = host.getDefault(on ? "SegmentOnText" : "SegmentText") as CSSFont;
    if (word.font !== font) {
      word.font = font;
    }
    const background = host.getDefault(on ? "TileSelectedBG" : "SegmentBG") as string;
    if (tile.style.background !== background) {
      tile.style.background = background;
      tile.setAttribute("aria-pressed", on ? "true" : "false");
      check.style.filter = on ? (host.getDefault("TileSelectedFilter") as string) : "";
    }
  }
}
