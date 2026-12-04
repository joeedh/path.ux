import { simple, UIBase, type DataAPI, type DataStruct, type IContextBase } from "path.ux";

import { makeEditorBody } from "../editor_body";

/**
 * The Properties editor: a Tool tab that follows the tool mode, and a Document tab.
 * Milestone 3 fills the Tool tab in.
 */
export class PropertiesEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.PropertiesEditor {
}
`;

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

  init() {
    super.init();

    const tabs = makeEditorBody(this, this.container).tabs("top");

    const tool = tabs.tab("Tool");
    tool.prop("tools.brush.radius");
    tool.prop("tools.brush.strength");
    tool.prop("tools.brush.color");

    const doc = tabs.tab("Document");
    doc.prop("doc.width");
    doc.prop("doc.height");
    doc.prop("doc.background");
  }

  copy() {
    return UIBase.createElement(PropertiesEditor.define().tagname) as PropertiesEditor<CTX>;
  }
}

simple.Editor.register(PropertiesEditor);
