import {
  PackFlags,
  type Container,
  type CSSFont,
  type IconButton,
  type Label,
  type UIBase,
} from "path.ux";

import { COMMAND_LOOKS, selectionRows } from "../../core/commands";
import { PaintIcons } from "../../core/icon_ids";
import { ToolPaths } from "../../core/toolpaths";
import { ToolModes } from "../../model/toolsettings";
import { paintCtx } from "../../ops/op_base";
import { setButtonText } from "../button_text";
import { PropertiesEditor } from "../properties/properties_editor";
import { openBottomPopup, type BottomPopup } from "./bottom_popup";
import { makeCommandList } from "./command_list";
import { PhoneScopes, tagOpener } from "./opener";
import type { PhoneSheets } from "./sheets";
import { barButton, phoneTile, syncTile, type PhoneTile } from "./tile";

/** What the action bar needs of the main bar: its theme, its screen and the Properties sheet. */
export interface ActionsHost extends UIBase {
  readonly sheets: PhoneSheets;
}

// two commands share a tool, whose own description would tell neither from the other
const ACTIONS = [
  { path: ToolPaths.SHAPE_DUPLICATE, text: "Duplicate" },
  {
    path: ToolPaths.SHAPE_RAISE,
    text: "Raise",
    tip : "Raise the selected shapes one place",
  },
  {
    path: ToolPaths.SHAPE_LOWER,
    text: "Lower",
    tip : "Lower the selected shapes one place",
  },
  { path: ToolPaths.SHAPE_DELETE, text: "Delete" },
];

const NUDGES = [
  { path: ToolPaths.SHAPE_LEFT, icon: PaintIcons.ARROW_LEFT, way: "left" },
  { path: ToolPaths.SHAPE_UP, icon: PaintIcons.ARROW_UP, way: "up" },
  { path: ToolPaths.SHAPE_DOWN, icon: PaintIcons.ARROW_DOWN, way: "down" },
  { path: ToolPaths.SHAPE_RIGHT, icon: PaintIcons.ARROW_RIGHT, way: "right" },
];

/**
 * The context row while shapes are selected: what is selected, the commands used most on it, and
 * More, which opens the rest over the bars.
 */
export class ShapeActions {
  private readonly _tiles: PhoneTile[] = [];
  private readonly _count: Label;
  private readonly _layer: Label;
  private _shown = "";
  private _more: BottomPopup | undefined;

  constructor(
    private readonly host: ActionsHost,
    private readonly row: Container
  ) {
    row.setAttribute("data-shape-actions", "");
    const names = row.col();
    names.noMarginsOrPadding();
    Object.assign(names.style, {
      flexGrow: "1",
      minWidth: "0px",
      overflow: "hidden",
      padding : `0px ${host.getDefault("NameGap") as number}px`,
    });
    this._count = names.label("");
    this._layer = names.label("");
    this._count.font = host.getDefault("NameText") as CSSFont;
    this._layer.font = host.getDefault("StateText") as CSSFont;
    for (const label of [this._count, this._layer]) {
      Object.assign(label.style, {
        whiteSpace  : "nowrap",
        overflow    : "hidden",
        textOverflow: "ellipsis",
      });
    }

    for (const { path, text, tip } of ACTIONS) {
      this._tile(text, (tile) => {
        const icon = COMMAND_LOOKS[path]?.icon;
        const button = tile.tool(path, { packflag: PackFlags.USE_ICONS, icon });
        if (tip) {
          setButtonText(button, tip);
        }
        return button as IconButton | undefined;
      });
    }
    this._tile("More", (tile) => {
      const button = tile.iconbutton(
        PaintIcons.MORE,
        "Everything that can be done to the selected shapes",
        () => this.openMore()
      );
      tagOpener(button, "opens", PhoneScopes.MORE);
      return button;
    });
  }

  private _tile(text: string, make: (tile: Container) => IconButton | undefined) {
    const tile = phoneTile(this.host, this.row, text, make);
    if (tile) {
      tile.tile.setAttribute("data-tile", text);
      this._tiles.push(tile);
    }
  }

  /** Whether there are shapes to act on, which is when the context row shows this. */
  get active(): boolean {
    if (!this.host.ctx) {
      return false;
    }
    const { doc, tools } = paintCtx(this.host.ctx);
    return tools.mode === ToolModes.SHAPE && doc.selectedShapes.length > 0;
  }

  /** Follows the selection and the commands' refusals. The main bar calls it at each update. */
  update() {
    if (!this.active) {
      return;
    }
    for (const tile of this._tiles) {
      syncTile(tile);
    }
    const { count, layer } = this._target();
    const shown = `${count}\n${layer}`;
    if (shown !== this._shown) {
      this._shown = shown;
      this._count.text = count;
      this._layer.text = layer;
    }
  }

  private _target() {
    const doc = paintCtx(this.host.ctx).doc;
    const n = doc.selectedShapes.length;
    return { count: `${n} ${n === 1 ? "shape" : "shapes"}`, layer: doc.active?.name ?? "" };
  }

  /** Opens the selection's full set of commands, with the shapes kept in view over it. */
  openMore() {
    const host = this.host;
    this._more?.close();
    const { count, layer } = this._target();
    const more = openBottomPopup(host, PhoneScopes.MORE, `${count} on ${layer}`, () =>
      this._moreTop()
    );
    if (!more) {
      return;
    }
    this._more = more;
    more.popup.setAttribute("data-shape-more", "");
    const { body } = more;
    const px = (key: string) => `${host.getDefault(key) as number}px`;

    const sheet = makeCommandList(host);
    sheet.searchable = false;
    sheet.setGroups([{ name: "", rows: selectionRows() }]);
    // a command here often ends the selection the list is about
    sheet.addEventListener("commandrun", () => more.close());
    body.add(sheet as unknown as UIBase);
    sheet.style.flex = "0 1 auto";
    sheet.setCSS();

    const caption = body.label("Nudge by 1 px");
    caption.font = host.getDefault("PopupCaption") as CSSFont;
    caption.style.margin = `${px("PopupPadding")} 0px 0px ${px("NameGap")}`;

    const foot = body.row();
    foot.noMarginsOrPadding();
    Object.assign(foot.style, {
      width     : "100%",
      alignItems: "center",
      flexShrink: "0",
      marginTop : px("NameGap"),
      gap       : px("ContextRowGap"),
    });
    // a nudge is pressed again and again, so it leaves the list open
    for (const { path, icon, way } of NUDGES) {
      const box = foot.row();
      box.setAttribute("data-nudge", way);
      box.noMarginsOrPadding();
      Object.assign(box.style, {
        border      : `1px solid ${host.getDefault("border-color") as string}`,
        borderRadius: px("border-radius"),
        background  : host.getDefault("ToolTileBG") as string,
      });
      const button = box.tool(path, { packflag: PackFlags.USE_ICONS, icon });
      setButtonText(button, `Move the selected shapes ${way} by 1 pixel`);
      if (button) {
        barButton(button as IconButton);
      }
    }
    const gap = foot.row();
    gap.style.flexGrow = "1";
    const edit = foot.button("Edit in Properties", () => {
      more.close();
      const sheets = host.sheets;
      sheets.show("properties");
      const area = sheets.area("properties").area;
      if (area instanceof PropertiesEditor) {
        area.showTab("Tool");
      }
    });
    edit.description = "Opens the Properties sheet on the shape selected last";
    tagOpener(edit, "opens", PhoneScopes.PROPERTIES);
    edit.overrideClass("phonebox");
    edit.setCSS();
  }

  // the list's highest place: under the selected shapes, or lower down their layer's view when
  // they leave it too little room
  private _moreTop() {
    const host = this.host;
    const { doc, canvas } = paintCtx(host.ctx);
    const num = (key: string) => host.getDefault(key) as number;
    const lowest = window.innerHeight - num("MoreMinHeight");
    const view = canvas?.view?.canvas.getBoundingClientRect();
    if (!canvas || !view) {
      return lowest;
    }
    const { panY, zoom } = canvas.viewTransform;
    const bottoms = doc.selectedShapes.map(
      (shape) => shape.bounds().y2 + (shape.useStroke ? shape.strokeWidth / 2 : 0)
    );
    const bottom = view.top + panY + Math.max(...bottoms) * zoom + num("MoreGap");
    const highest = num("TopBarHeight");
    return Math.min(Math.max(bottom, highest), lowest);
  }
}
