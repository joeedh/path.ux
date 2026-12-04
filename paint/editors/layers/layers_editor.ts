import {
  simple,
  UIBase,
  type DataAPI,
  type DataStruct,
  type Container,
  type IContextBase,
} from "path.ux";

import { makeEditorBody } from "../editor_body";

import type { PaintDocument } from "../../model/document";

/**
 * The Layers editor: the document's layers, top first. Milestone 3 replaces the
 * placeholder rows with the layer list widget.
 */
export class LayersEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
paint.LayersEditor {
}
`;

  private _lastKey = "";
  private _rows: Container<CTX> | undefined;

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
    return st;
  }

  get doc(): PaintDocument | undefined {
    return (this.ctx as unknown as { doc?: PaintDocument } | undefined)?.doc;
  }

  init() {
    super.init();
    this._rows = makeEditorBody(this, this.container);
    this.rebuild();
  }

  /** Builds one row for each layer, top first. */
  rebuild() {
    const doc = this.doc;
    const list = this._rows;
    if (!list) {
      return;
    }

    list.clear();
    if (!doc) {
      return;
    }

    for (const layer of doc.layers.slice().reverse()) {
      list.label(layer.name);
    }
  }

  update() {
    super.update();

    const doc = this.doc;
    const key = doc ? doc.layers.map((layer) => layer.id + ":" + layer.name).join() : "";
    if (key !== this._lastKey) {
      this._lastKey = key;
      this.rebuild();
    }
  }

  copy() {
    return UIBase.createElement(LayersEditor.define().tagname) as LayersEditor<CTX>;
  }
}

simple.Editor.register(LayersEditor);
