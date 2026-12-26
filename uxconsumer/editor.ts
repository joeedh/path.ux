import { simple, UIBase, type IContextBase } from "path.ux";

import { NotePaths } from "./toolpaths";

/** The one editor: the document's title, how many notes it holds, and the three note commands. */
export class NotesEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
uxconsumer.NotesEditor {
}
`;

  static define() {
    return {
      tagname : "uxconsumer-notes-editor-x",
      areaname: "uxconsumer_notes",
      uiname  : "Notes",
      icon    : -1,
    };
  }

  init() {
    super.init();

    const con = this.container;
    con.prop("doc.title");
    con.prop("doc.count");

    const row = con.row();
    row.tool(`${NotePaths.ADD}|Add`);
    row.tool(`${NotePaths.DELETE}|Delete`);
    row.tool(`${NotePaths.CLEAR}|Clear`);
  }

  copy() {
    return UIBase.createElement(NotesEditor.define().tagname) as NotesEditor<CTX>;
  }
}

simple.Editor.register(NotesEditor);
