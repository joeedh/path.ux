import {
  simple,
  UIBase,
  type Container,
  type ContextLike,
  type DataAPI,
  type DataStruct,
  type IContextBase,
} from "path.ux";

import { makeEditorBody } from "../editor_body";
import type { ToolSettings } from "../../model/toolsettings";
import { getToolMode } from "../../toolmodes/toolmode";
import "../../toolmodes/paint_mode";
import "../../toolmodes/shape_mode";

/**
 * The Properties editor: a Tool tab built by the active tool mode, and a Document tab. The
 * Tool tab is rebuilt when the mode changes, so a mode's controls exist only in that mode.
 */
export class PropertiesEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.PropertiesEditor {
}
`;

  private _toolTab: Container<CTX> | undefined;
  private _tabs: { maxExtent: number | undefined } | undefined;
  private _mode: number | undefined;

  static define() {
    return {
      tagname    : "paint-properties-editor-x",
      areaname   : "paint_properties",
      uiname     : "Properties",
      description: "Settings of the active tool and of the document",
      icon       : -1,
      style      : "paintpanel",
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    return st;
  }

  get tools(): ToolSettings | undefined {
    return (this.ctx as unknown as { tools?: ToolSettings } | undefined)?.tools;
  }

  init() {
    super.init();

    const tabs = makeEditorBody(this, this.container).tabs("top");
    this._tabs = tabs;

    this._toolTab = tabs.tab("Tool");

    const doc = tabs.tab("Document");
    doc.prop("doc.width");
    doc.prop("doc.height");
    doc.prop("doc.background");
  }

  update() {
    super.update();

    // the bar scrolls its tabs within the pane rather than running them off its edge
    const width = this.size?.[0];
    if (this._tabs && width !== undefined && this._tabs.maxExtent !== width) {
      this._tabs.maxExtent = width;
    }

    const mode = this.tools?.mode;
    if (mode !== this._mode) {
      this._mode = mode;
      this._buildToolTab(mode);
    }

    const con = this._toolTab;
    if (con && mode !== undefined) {
      getToolMode(mode)?.updateProperties(con as unknown as Container<ContextLike>);
    }
  }

  private _buildToolTab(mode: number | undefined) {
    const con = this._toolTab;
    if (!con) {
      return;
    }

    con.clear();
    const toolMode = mode === undefined ? undefined : getToolMode(mode);
    toolMode?.buildProperties(con as unknown as Container<ContextLike>);
  }

  copy() {
    return UIBase.createElement(PropertiesEditor.define().tagname) as PropertiesEditor<CTX>;
  }
}

simple.Editor.register(PropertiesEditor);
