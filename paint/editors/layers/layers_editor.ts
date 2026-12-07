import {
  simple,
  UIBase,
  type DataAPI,
  type DataStruct,
  type Container,
  type IContextBase,
  type KeyMap,
} from "path.ux";

import { makeEditorBody } from "../editor_body";
import { setButtonText } from "../button_text";
import { typedOnEnter } from "../typed_number";
import { ToolPaths } from "../../core/toolpaths";
import type { PaintDocument } from "../../model/document";
import type { ToolSettings } from "../../model/toolsettings";
import { getToolMode } from "../../toolmodes/toolmode";
import "../../toolmodes/paint_mode";
import "../../toolmodes/shape_mode";
import type { LayerList } from "./layer_list";
import "./layer_list";

/** What the Layers editor reads of the context to choose its keymaps. */
type LayersKeyCtx = {
  tools?: ToolSettings;
  canvas?: { keymap?: KeyMap; owning_sarea?: { area?: object } };
  canvases?: readonly object[];
};

/** The commands under the list, each with the short label its button shows. */
// each button's label, and the tooltip of a button whose tool shares its description with another
const COMMANDS: [string, string, [string, string?]?][] = [
  [
    ToolPaths.LAYER_NEW_RASTER,
    "Raster",
    ["Add a raster layer above the active one", "Ctrl+Shift+N"],
  ],
  [ToolPaths.LAYER_NEW_VECTOR, "Vector", ["Add a vector layer above the active one"]],
  [ToolPaths.LAYER_DUPLICATE, "Duplicate"],
  [ToolPaths.LAYER_DELETE, "Delete"],
  [ToolPaths.LAYER_UP, "Up", ["Move the active layer up"]],
  [ToolPaths.LAYER_DOWN, "Down", ["Move the active layer down"]],
  [ToolPaths.LAYER_CLEAR, "Clear"],
];

/**
 * The Layers editor: the layer list, the active layer's opacity, and the layer commands.
 * The opacity slider binds to the active layer's id and is rebuilt when the active layer
 * changes, so its undo lands on the layer it edited.
 */
export class LayersEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.LayersEditor {
}
`;

  list: LayerList<CTX> | undefined;
  private _activeProps: Container<CTX> | undefined;
  private _activeId: number | undefined;

  static define() {
    return {
      tagname    : "paint-layers-editor-x",
      areaname   : "paint_layers",
      uiname     : "Layers",
      description: "The document's layers, top layer first",
      icon       : -1,
      style      : "paintpanel",
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    st.int("_area_id", "areaId", "Area Id").readOnly().noUndo();
    st.int("", "renaming", "Renaming Layer")
      .customGet<LayersEditor>(function () {
        return this.dataref.list?.renaming ?? -1;
      })
      .readOnly()
      .noUndo();
    return st;
  }

  get doc(): PaintDocument | undefined {
    return (this.ctx as unknown as { doc?: PaintDocument } | undefined)?.doc;
  }

  /**
   * The active mode's keymap, then the keymap of the canvas in use, so that the keys of both work
   * with the pointer over the layers (4.9, F6).
   */
  getKeyMaps() {
    const ctx = this.ctx as unknown as LayersKeyCtx | undefined;
    const mode = ctx?.tools ? getToolMode(ctx.tools.mode) : undefined;
    const maps: KeyMap[] = mode ? [mode.keymap] : [];
    // the context's canvas can be a closed editor, or one its area has switched away from
    const canvas = ctx?.canvas;
    const shown = canvas !== undefined && canvas.owning_sarea?.area === canvas;
    if (canvas?.keymap !== undefined && shown && ctx?.canvases?.includes(canvas)) {
      maps.push(canvas.keymap);
    }
    return maps;
  }

  init() {
    super.init();

    const body = makeEditorBody(this, this.container);

    this.list = UIBase.constructElement<LayerList<CTX>>("paint-layer-list-x", this.ctx);
    body.add(this.list);

    this._activeProps = body.col();

    const buttons = body.row();
    buttons.style.flexWrap = "wrap";
    for (const [path, label, text] of COMMANDS) {
      const button = buttons.tool(`${path}|${label}`);
      if (text !== undefined) {
        setButtonText(button, ...text);
      }
    }
  }

  update() {
    super.update();

    const id = this.doc?.activeLayer;
    if (id !== this._activeId) {
      this._activeId = id;
      this._buildActiveProps(id);
    }
  }

  private _buildActiveProps(id: number | undefined) {
    const con = this._activeProps;
    if (!con) {
      return;
    }

    con.clear();
    if (id !== undefined && this.doc?.getLayer(id)) {
      typedOnEnter(con.prop(`doc.layers[${id}].opacity`));
    }
  }

  copy() {
    return UIBase.createElement(LayersEditor.define().tagname) as LayersEditor<CTX>;
  }
}

simple.Editor.register(LayersEditor);
