import {
  AreaFlags,
  PackFlags,
  createMenu,
  type Container,
  type CSSFont,
  type IconButton,
  type IContextBase,
  type Label,
  type Screen,
  type ScreenArea,
  type UIBase,
} from "path.ux";

import { COMMAND_LOOKS } from "../../core/commands";
import { PaintIcons } from "../../core/icon_ids";
import { ToolPaths } from "../../core/toolpaths";
import { setButtonText } from "../button_text";
import { PropertiesEditor } from "../properties/properties_editor";
import { LayersEditor } from "../layers/layers_editor";
import { LAYER_COMMANDS } from "../layers/layer_commands";
import { RasterLayer } from "../../model/layer";
import type { PaintDocument } from "../../model/document";
import { addGrip } from "./bottom_popup";
import { PhoneScopes, tagOpener, type PhoneScope } from "./opener";
import { barButton, phoneTile, syncTile, type PhoneTile } from "./tile";

// the Properties and Layers sheets: the desktop's own editors, risen from the bottom edge

/** The sheets the main bar opens, one at a time. */
export const SHEET_NAMES = ["properties", "layers"] as const;
export type SheetName = (typeof SHEET_NAMES)[number];

const TITLES: Record<SheetName, string> = { properties: "Properties", layers: "Layers" };

// the sheet's state is reached through the area, as the library exports only the area
type SheetArea = ScreenArea & { sheet: NonNullable<ScreenArea["sheet"]> };

/** What the sheets need of the main bar: its theme, its screen and the room it keeps. */
export interface SheetHost extends UIBase {
  /** Pixels the sheets leave free at the bottom of the screen. */
  readonly sheetInset: number;
}

/**
 * The phone's two sheets over one screen. Each holds the desktop's editor of the same name;
 * opening one hides the other, and a hidden sheet keeps its editor's state.
 */
export class PhoneSheets {
  private readonly _areas = new Map<SheetName, SheetArea>();
  private readonly _chevrons: IconButton[] = [];
  private _full = false;
  private _layerBar: LayerBar | undefined;

  constructor(readonly host: SheetHost) {
    const screen = host.getScreen();
    if (!screen) {
      throw new Error("the sheets need the main bar to be on a screen");
    }
    this.screen = screen;
    for (const name of SHEET_NAMES) {
      this._areas.set(name, this._make(name));
    }
    this.hide();
  }

  private readonly screen: Screen;

  /** The open sheet's name, or undefined with none open. */
  get open(): SheetName | undefined {
    return SHEET_NAMES.find((name) => this._areas.get(name)?.sheet.shown);
  }

  /** Whether the sheets fill the screen below the top bar rather than half of it. */
  get full() {
    return this._full;
  }

  /** The screen area of the sheet `name`. */
  area(name: SheetName): SheetArea {
    return this._areas.get(name)!;
  }

  /** Opens `name`, or closes it if it is the one open. */
  toggle(name: SheetName) {
    if (this.open === name) {
      this.hide();
    } else {
      this.show(name);
    }
  }

  /** Opens `name` and hides the other. */
  show(name: SheetName) {
    for (const [other, sarea] of this._areas) {
      if (other !== name) {
        sarea.sheet.hide();
      }
    }
    const sheet = this.area(name).sheet;
    sheet.bottomInset = this.host.sheetInset;
    sheet.height = this._height();
    sheet.show();
    // its editor was not updated while hidden, so the first frame would show it empty or out of date
    this.area(name).area?.flushUpdate();
  }

  /** Hides whichever sheet is open. */
  hide() {
    for (const sarea of this._areas.values()) {
      sarea.sheet.hide();
    }
  }

  /** Sets both sheets to all of the screen below the top bar, or to half of it. */
  setFull(full: boolean) {
    this._full = full;
    for (const button of this._chevrons) {
      button.icon = full ? PaintIcons.CHEVRON_DOWN : PaintIcons.CHEVRON_UP;
      button.description = full
        ? "Lower the sheet to half height"
        : "Raise the sheet to full height";
    }
    const open = this.open;
    if (open) {
      this.area(open).sheet.height = this._height();
    }
  }

  /** Keeps the layer bar in step with the document; the main bar calls it at each update. */
  update() {
    this._layerBar?.update();
  }

  // half the screen, or all of it below the top bar
  private _height() {
    const host = this.host;
    const screenHeight = this.screen.size[1];
    const room = screenHeight - host.sheetInset - (host.getDefault("TopBarHeight") as number);
    if (this._full) {
      return room;
    }
    const half = Math.round(screenHeight * (host.getDefault("SheetHalfShare") as number));
    return Math.min(room, half);
  }

  private _make(name: SheetName): SheetArea {
    const cls = name === "properties" ? PropertiesEditor : LayersEditor;
    const sarea = this.screen.popupArea(cls, {
      sheet: {
        height     : this._height(),
        bottomInset: this.host.sheetInset,
        headHeight : this.host.getDefault("SheetHeadHeight") as number,
      },
      flag     : AreaFlags.NO_HEADER,
      configure: (area) => {
        // the layer bar at the sheet's foot holds the commands
        if (area instanceof LayersEditor) {
          area.commandRow = false;
        }
      },
    }) as unknown as SheetArea;
    sarea.setAttribute("data-sheet", name);

    this._buildHead(name, sarea);
    if (name === "layers") {
      this._layerBar = new LayerBar(sarea, this.host);
    }
    return sarea;
  }

  private _buildHead(name: SheetName, sarea: SheetArea) {
    const host = this.host;
    const px = (key: string) => `${host.getDefault(key) as number}px`;
    const head = sarea.sheet.head;

    addGrip(head, host);

    const row = head.row();
    row.noMarginsOrPadding();
    Object.assign(row.style, {
      width     : "100%",
      flexGrow  : "1",
      alignItems: "center",
      padding   : `0px ${px("BarPadding")} 0px ${px("SheetTitleInset")}`,
      boxSizing : "border-box",
    });

    const title = row.label(TITLES[name]);
    title.font = host.getDefault("NameText") as CSSFont;
    title.style.flexGrow = "1";

    const chevron = row.iconbutton(PaintIcons.CHEVRON_UP, "Raise the sheet to full height", () =>
      this.setFull(!this._full)
    );
    this._chevrons.push(barButton(chevron));
    const cross = row.iconbutton(PaintIcons.CLOSE, `Close ${TITLES[name]}`, () => this.hide());
    barButton(cross);
    const scope = name === "layers" ? PhoneScopes.LAYERS : PhoneScopes.PROPERTIES;
    tagOpener(chevron, "resizes", scope);
    tagOpener(cross, "closes", scope);
  }
}

/** The layer command a toolpath names, from the list the desktop's button row reads. */
function command(path: string) {
  return LAYER_COMMANDS.find((c) => c.path === path)!;
}

/** What the command at `path` does: the app's own words for it, or its tool's. */
function commandHelp(ctx: IContextBase, path: string) {
  return COMMAND_LOOKS[path]?.description ?? ctx.api.getToolDef(path).description ?? "";
}

type MenuTemplate = Parameters<typeof createMenu>[2];

/**
 * The bar at the foot of the Layers sheet: the active layer's name and kind, and the layer
 * commands as tiles. Add and More open short menus.
 */
class LayerBar {
  private readonly _name: Label;
  private readonly _kind: Label;
  private readonly _tiles: PhoneTile[] = [];
  private _shown = "";

  constructor(
    readonly sarea: SheetArea,
    readonly host: SheetHost
  ) {
    const bar = this._makeBar();

    const names = bar.col();
    names.noMarginsOrPadding();
    Object.assign(names.style, {
      flexGrow : "1",
      minWidth : "0px",
      overflow : "hidden",
      padding  : `0px ${host.getDefault("NameGap") as number}px`,
      boxSizing: "border-box",
    });
    this._name = names.label("");
    this._kind = names.label("");
    this._name.font = host.getDefault("NameText") as CSSFont;
    this._kind.font = host.getDefault("StateText") as CSSFont;
    for (const label of [this._name, this._kind]) {
      Object.assign(label.style, {
        whiteSpace  : "nowrap",
        overflow    : "hidden",
        textOverflow: "ellipsis",
      });
    }

    this._menuTile(
      bar,
      PaintIcons.ADD,
      "Add",
      "Add a layer above the active one",
      PhoneScopes.LAYER_ADD,
      () => [
        `${ToolPaths.LAYER_NEW_RASTER}|${command(ToolPaths.LAYER_NEW_RASTER).label}`,
        `${ToolPaths.LAYER_NEW_VECTOR}|${command(ToolPaths.LAYER_NEW_VECTOR).label}`,
      ]
    );
    this._toolTile(bar, ToolPaths.LAYER_DUPLICATE, PaintIcons.DUPLICATE);
    this._toolTile(bar, ToolPaths.LAYER_UP, PaintIcons.ARROW_UP);
    this._toolTile(bar, ToolPaths.LAYER_DOWN, PaintIcons.ARROW_DOWN);
    this._menuTile(
      bar,
      PaintIcons.MORE,
      "More",
      "Delete, clear or rename the active layer",
      PhoneScopes.LAYER_MORE,
      () => [
        `${ToolPaths.LAYER_DELETE}|${command(ToolPaths.LAYER_DELETE).label}`,
        `${ToolPaths.LAYER_CLEAR}|${command(ToolPaths.LAYER_CLEAR).label}`,
        { name: "Rename", tooltip: "Rename the active layer", callback: () => this._rename() },
      ]
    );
  }

  private get doc() {
    return (this.sarea.ctx as unknown as { doc?: PaintDocument } | undefined)?.doc;
  }

  // the bar sits over the editor's foot, so the editor leaves that much room below its list
  private _makeBar() {
    const { sarea, host } = this;
    const height = host.getDefault("LayerBarHeight") as number;
    const head = sarea.sheet.head;
    const bar = head.row();
    sarea.shadow.appendChild(bar as unknown as Node);
    bar.noMarginsOrPadding();
    bar.setAttribute("data-layer-bar", "");
    bar.background = host.getDefault("LayerBarBG") as string;
    Object.assign(bar.style, {
      position  : "absolute",
      left      : "0px",
      bottom    : "0px",
      width     : "100%",
      height    : `${height}px`,
      alignItems: "center",
      gap       : `${host.getDefault("BarGap") as number}px`,
      padding   : `0px ${host.getDefault("BarPadding") as number}px`,
      boxSizing : "border-box",
      borderTop : `1px solid ${host.getDefault("border-color") as string}`,
      zIndex    : head.style.zIndex,
    });
    const editor = sarea.area as unknown as HTMLElement | undefined;
    if (editor) {
      editor.style.paddingBottom = `${height}px`;
      editor.style.boxSizing = "border-box";
    }
    return bar;
  }

  private _add(bar: Container, text: string, make: (tile: Container) => IconButton | undefined) {
    const tile = phoneTile(this.host, bar, text, make);
    if (tile) {
      tile.tile.setAttribute("data-layer-tile", text);
      this._tiles.push(tile);
    }
    return tile;
  }

  private _toolTile(bar: Container, path: string, icon: number) {
    return this._add(bar, command(path).label, (tile) => {
      const button = tile.tool(path, { packflag: PackFlags.USE_ICONS, icon });
      const description = COMMAND_LOOKS[path]?.description;
      if (description) {
        setButtonText(button, description);
      }
      return button as unknown as IconButton | undefined;
    });
  }

  // a tile whose press opens a short menu above it
  private _menuTile(
    bar: Container,
    icon: number,
    text: string,
    description: string,
    scope: PhoneScope,
    items: () => MenuTemplate
  ) {
    let button: IconButton | undefined;
    this._add(bar, text, (tile) => {
      button = tile.iconbutton(icon, description, () => {
        const rect = button!.getBoundingClientRect();
        const template = items();
        const menu = createMenu(this.sarea.ctx, "", template);
        template.forEach((item, i) => {
          const row = menu.items[i];
          // the help picker asks the innermost element under a finger, and the help is the row's
          for (const part of row.children) {
            (part as HTMLElement).style.pointerEvents = "none";
          }
          // the menu writes a refusal on a command's row, and its description on none
          if (typeof item === "string") {
            row._description = commandHelp(this.sarea.ctx, item.split("|")[0]);
            row.title ||= row._description;
          }
        });
        menu.setAttribute("data-phone-menu", scope);
        this.sarea.getScreen()?.popupMenu(menu, rect.left, rect.top);
      });
      tagOpener(button, "opens", scope);
      return button;
    });
  }

  private _rename() {
    const doc = this.doc;
    const layers = this.sarea.area as LayersEditor | undefined;
    if (doc && layers) {
      layers.list?.startRename(doc.activeLayer);
    }
  }

  update() {
    for (const tile of this._tiles) {
      syncTile(tile);
    }
    const doc = this.doc;
    const layer = doc?.layers.find((l) => l.id === doc.activeLayer);
    const name = layer?.name ?? "";
    const kind = layer ? (layer instanceof RasterLayer ? "Raster" : "Vector") : "";
    const shown = `${name}\n${kind}`;
    if (shown !== this._shown) {
      this._shown = shown;
      this._name.text = name;
      this._kind.text = kind;
    }
  }
}
