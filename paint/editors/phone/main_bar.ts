import {
  PackFlags,
  simple,
  UIBase,
  type Container,
  type DataAPI,
  type DataStruct,
  type IconButton,
  type IContextBase,
} from "path.ux";

import { PaintIcons } from "../../core/icon_ids";
import { ToolPaths } from "../../core/toolpaths";
import { PHONE_BAR_FLAGS } from "./top_bar";
import { phoneTile, syncTile, type PhoneTile } from "./tile";

/**
 * The phone's main bar, along the bottom edge: the tool, the Properties and Layers sheets, and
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

  init() {
    super.init();

    this.minSize[1] = this.maxSize[1] = this.barHeight;

    const con = this.container;
    con.noMarginsOrPadding();
    con.background = this.getDefault("BarBG") as string;
    Object.assign(con.style, { height: "100%", boxSizing: "border-box" });

    const bar = (this.bar = con.row());
    bar.noMarginsOrPadding();
    Object.assign(bar.style, {
      width     : "100%",
      height    : "100%",
      alignItems: "center",
      gap       : `${this.getDefault("BarGap") as number}px`,
      padding   : `0px ${this.getDefault("BarPadding") as number}px`,
      boxSizing : "border-box",
    });

    this.buildTiles(bar);
  }

  /** Builds the tiles: the tool and the two sheets, a gap, then Undo and Redo. */
  protected buildTiles(bar: Container<CTX>) {
    // a tile whose sheet or picker is not built yet is drawn disabled, its reason in its help
    const later = (icon: number, text: string, reason: string) => {
      const tile = this.addTile(bar, text, (con) => con.iconbutton(icon, reason, () => {}));
      // after the tile's style class is set, so the disabled look is the bar's
      if (tile) {
        tile.button.disabled = true;
      }
    };

    later(
      PaintIcons.PAINT_MODE,
      "Tool",
      "The tool to paint or draw with. The picker is not built yet."
    );
    later(
      PaintIcons.PROPERTIES,
      "Properties",
      "The tool's settings and the document's. The sheet is not built yet."
    );
    later(PaintIcons.LAYERS, "Layers", "The layers and their shapes. The sheet is not built yet.");

    const gap = bar.row();
    gap.style.flexGrow = "1";

    this.addToolTile(bar, ToolPaths.UNDO, "Undo");
    this.addToolTile(bar, ToolPaths.REDO, "Redo");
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
      this.tiles.push(tile);
    }
    return tile;
  }

  update() {
    super.update();
    for (const tile of this.tiles) {
      syncTile(tile);
    }
  }

  copy() {
    return UIBase.createElement(PhoneMainBar.define().tagname) as PhoneMainBar<CTX>;
  }
}

simple.Editor.register(PhoneMainBar);
