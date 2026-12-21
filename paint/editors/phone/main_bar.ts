import {
  PackFlags,
  simple,
  UIBase,
  type Container,
  type ContextLike,
  type DataAPI,
  type DataStruct,
  type IconButton,
  type IContextBase,
  type MarkingMenu,
} from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import { ToolPaths } from "../../core/toolpaths";
import { PHONE_BAR_FLAGS } from "./top_bar";
import { phoneTile, syncTile, type PhoneTile } from "./tile";
import { PhoneScopes, tagOpener } from "./opener";
import { PhoneSheets, type SheetHost, type SheetName } from "./sheets";
import { ShapeActions, type ActionsHost } from "./shape_actions";
import { attachToolMarks } from "./tool_marks";
import { SHAPE_TOOLS, ToolPicker, type PickerHost } from "./tool_picker";
import { ModeControls } from "../../toolmodes/mode_controls";
import { getToolMode } from "../../toolmodes/toolmode";
import { paintCtx } from "../../ops/op_base";
import { ToolModes } from "../../model/toolsettings";

/**
 * The phone's main bar, along the bottom edge: the context row, which holds what the next press
 * on the canvas will use or what to do with the selected shapes, over the tiles for the tool, the Properties and Layers sheets, and
 * Undo and Redo.
 */
export class PhoneMainBar<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.PhoneMainBar {
}
`;

  /** The row of tiles. */
  bar: Container<CTX> | undefined;
  protected tiles: PhoneTile<CTX>[] = [];
  // the tile that opens each sheet, drawn selected while its sheet is open
  private _sheetTiles = new Map<SheetName, PhoneTile<CTX>>();
  private _sheets: PhoneSheets | undefined;
  private _picker: ToolPicker | undefined;
  private _toolTile: PhoneTile<CTX> | undefined;
  private _marks: MarkingMenu | undefined;
  private _actions: ShapeActions | undefined;
  private _actionRow: Container<CTX> | undefined;
  private _context = new ModeControls(
    (row, mode) => mode.buildContextRow(row),
    (row, mode) => mode.updateContextRow(row)
  );

  static define() {
    return {
      tagname    : "paint-phone-main-bar-x",
      areaname   : "paint_phone_main_bar",
      uiname     : "Main Bar",
      description: "The tool, the Properties and Layers sheets, and Undo and Redo",
      icon       : -1,
      style      : "phonebar",
      flag       : PHONE_BAR_FLAGS,
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    return st;
  }

  constructor() {
    super();
    this.borderLock = 1 | 2 | 4 | 8;
    this.areaDragToolEnabled = false;
  }

  /** The bar's height in pixels, from the theme. */
  get barHeight() {
    return this.getDefault("MainBarHeight") as number;
  }

  /** The context row's height in pixels, from the theme. */
  get contextHeight() {
    return this.getDefault("ContextRowHeight") as number;
  }

  /** Pixels the sheets leave free at the foot of the screen: the context row and the tiles. */
  get sheetInset() {
    return this.barHeight + this.contextHeight;
  }

  /** The page y of the tiles' top: the tool picker covers the context row, as the mockups do. */
  get pickerBottom() {
    return (this.bar ?? this.container).getBoundingClientRect().top;
  }

  /** The tool picker, made at its first use. */
  get picker(): ToolPicker {
    this._picker ??= new ToolPicker(this as unknown as PickerHost);
    return this._picker;
  }

  /** The Properties and Layers sheets, made on the screen at their first use. */
  get sheets(): PhoneSheets {
    this._sheets ??= new PhoneSheets(this as unknown as SheetHost);
    return this._sheets;
  }

  /** The open sheet's name, or "" with none open; read by the `phone.sheet` datapath. */
  get openSheet(): string {
    return this._sheets?.open ?? "";
  }

  init() {
    super.init();

    this.minSize[1] = this.maxSize[1] = this.sheetInset;

    const con = this.container;
    con.noMarginsOrPadding();
    con.background = this.getDefault("BarBG") as string;
    Object.assign(con.style, { height: "100%", boxSizing: "border-box" });

    const px = (key: string) => `${this.getDefault(key) as number}px`;
    const context = con.row();
    context.noMarginsOrPadding();
    context.setAttribute("data-context-row", "");
    Object.assign(context.style, {
      width     : "100%",
      height    : px("ContextRowHeight"),
      flexShrink: "0",
      alignItems: "center",
      gap       : px("ContextRowGap"),
      padding   : `0px ${px("ContextRowPadding")}`,
      boxSizing : "border-box",
      background: this.getDefault("ContextRowBG") as string,
      overflow  : "hidden",
    });
    const fill = (row: Container<CTX>, gap: string) => {
      row.noMarginsOrPadding();
      Object.assign(row.style, { width: "100%", height: "100%", alignItems: "center", gap });
      return row;
    };
    const controls = fill(context.row(), px("ContextRowGap"));
    // the modes build into the row with no sight of the bar's style class, so it hands them these
    for (const key of ["ContextSwatchWidth", "ContextSwatchHeight"]) {
      controls.overrideDefault(key, this.getDefault(key));
    }
    this._context.attach(controls as unknown as Container<ContextLike>, this._paintTools()?.mode);
    this._actionRow = fill(context.row(), "0px");
    this._actions = new ShapeActions(
      this as unknown as ActionsHost,
      this._actionRow as unknown as Container
    );
    this._showActions();

    const bar = (this.bar = con.row());
    bar.noMarginsOrPadding();
    Object.assign(bar.style, {
      width     : "100%",
      height    : px("MainBarHeight"),
      alignItems: "center",
      gap       : `${this.getDefault("BarGap") as number}px`,
      padding   : `0px ${this.getDefault("BarPadding") as number}px`,
      boxSizing : "border-box",
    });

    this.buildTiles(bar);
  }

  /** Builds the tiles: the tool and the two sheets, a gap, then Undo and Redo. */
  protected buildTiles(bar: Container<CTX>) {
    this._toolTile = phoneTile(
      this as unknown as UIBase<CTX>,
      bar,
      "Tool",
      (con) =>
        con.iconbutton(
          PaintIcons.PAINT_MODE,
          "The tool to paint or draw with. Opens the tool picker, or closes it. " +
            "Hold it or drag from it to switch tools in one go.",
          () => this.picker.toggle()
        ),
      "Mode"
    );
    if (this._toolTile) {
      const tile = this._toolTile.tile;
      tile.setAttribute("data-tool-tile", "");
      tagOpener(this._toolTile.button as unknown as UIBase, "opens", PhoneScopes.PICKER);
      this.tiles.push(this._toolTile);
      this._marks = attachToolMarks(this as unknown as UIBase, tile, () => this.picker.toggle());
    }
    this.addSheetTile(
      bar,
      "properties",
      PaintIcons.PROPERTIES,
      "Properties",
      "The tool's settings and the document's"
    );
    this.addSheetTile(bar, "layers", PaintIcons.LAYERS, "Layers", "The layers and their shapes");

    const gap = bar.row();
    gap.style.flexGrow = "1";

    this.addToolTile(bar, ToolPaths.UNDO, "Undo");
    this.addToolTile(bar, ToolPaths.REDO, "Redo");
  }

  /** Adds a tile that opens the sheet `name`, or closes it when it is open. */
  protected addSheetTile(
    bar: Container<CTX>,
    name: SheetName,
    icon: number,
    text: string,
    description: string
  ) {
    const tile = this.addTile(bar, text, (con) =>
      con.iconbutton(icon, `${description}. Opens the ${text} sheet, or closes it.`, () =>
        this.sheets.toggle(name)
      )
    );
    if (tile) {
      tile.tile.setAttribute("data-sheet-tile", name);
      const scope = name === "layers" ? PhoneScopes.LAYERS : PhoneScopes.PROPERTIES;
      tagOpener(tile.button as unknown as UIBase, "opens", scope);
      this._sheetTiles.set(name, tile);
    }
  }

  /** Adds a tile whose button runs `path`, disabled while the tool cannot run. */
  protected addToolTile(bar: Container<CTX>, path: string, text: string) {
    return this.addTile(
      bar,
      text,
      (tile) => tile.tool(path, PackFlags.USE_ICONS) as IconButton<CTX> | undefined
    );
  }

  /** Adds a tile to `bar`, kept so its word follows the button's disabled state. */
  protected addTile(
    bar: Container<CTX>,
    text: string,
    make: (tile: Container<CTX>) => IconButton<CTX> | undefined
  ) {
    const tile = phoneTile(this as unknown as UIBase<CTX>, bar, text, make);
    if (tile) {
      tile.tile.setAttribute("data-tile", text);
      this.tiles.push(tile);
    }
    return tile;
  }

  update() {
    super.update();
    const tools = this._paintTools();
    this._context.update(tools?.mode);
    this._showActions();
    this._actions?.update();
    this._syncToolTile();
    this._picker?.update();
    this._marks?.refresh();
    const open = this._sheets?.open;
    for (const tile of this.tiles) {
      const selected =
        tile === this._toolTile
          ? !!this._picker?.isOpen
          : open !== undefined && this._sheetTiles.get(open) === tile;
      syncTile(tile, selected);
    }
    this._sheets?.update();
  }

  // the action bar takes the context row's place while shapes are selected
  private _showActions() {
    const controls = this._context.container;
    const actions = this._actionRow;
    if (controls && actions) {
      const active = !!this._actions?.active;
      controls.style.display = active ? "none" : "flex";
      actions.style.display = active ? "flex" : "none";
    }
  }

  // the tool settings, once the bar has a paint context
  private _paintTools() {
    return this.ctx ? paintCtx(this.ctx).tools : undefined;
  }

  // the tool tile names the brush in paint mode and the shape tool in shape mode, over the mode
  private _syncToolTile() {
    const tile = this._toolTile;
    const tools = this._paintTools();
    if (!tile || !tools) {
      return;
    }
    const mode = getToolMode(tools.mode)?.def();
    let name = tools.brush.name;
    let icon: number = PaintIcons.PAINT_MODE;
    if (tools.mode === ToolModes.SHAPE) {
      const tool = SHAPE_TOOLS.find((t) => t.value === tools.shapeTool);
      name = tool?.text ?? "";
      icon = tool?.icon ?? PaintIcons.SHAPE_MODE;
    }
    if (tile.word.text !== name) {
      tile.word.text = name;
    }
    const modeName = mode?.uiname ?? "";
    if (tile.sub && tile.sub.text !== modeName) {
      tile.sub.text = modeName;
    }
    if (tile.button.icon !== icon) {
      tile.button.icon = icon;
    }
  }

  _ondestroy() {
    this._marks?.detach();
    super._ondestroy();
  }

  copy() {
    return UIBase.createElement(PhoneMainBar.define().tagname) as PhoneMainBar<CTX>;
  }
}

simple.Editor.register(PhoneMainBar);
