import { simple, UIBase, type IContextBase, type ListBox } from "path.ux";

import { registerSection } from "../registry";
import { sectionBody } from "../body";
import { toolLog } from "../../core/toollog";

/**
 * Lists the tools the app runs, as the tool system reports them: each row names the toolstack
 * call, the tool, what reached it and how it ended. The text box and the buttons are here to
 * give the log something to show.
 */
export class ToolLogEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.ToolLogEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-toollog-x",
      areaname: "showcase_toollog",
      uiname  : "Tool Log",
      icon    : -1,
    };
  }

  private list: ListBox<CTX> | undefined;
  private shown = -1;

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("Tool log");
    body.label("Edit the name, then Undo and Redo. Each tool the app runs adds a row.");

    body.prop("doc.formName").playwrightId("log-name");
    const row = body.row();
    row.tool("app.undo()")?.playwrightId("log-undo");
    row.tool("app.redo()")?.playwrightId("log-redo");

    this.list = body.listbox() as ListBox<CTX>;
    this.list.playwrightId("log-list");
    this.list.style.width = "700px";
    this.list.style.height = "320px";
  }

  update() {
    super.update();

    // rows are added at the end, so a change of length is a change of content
    const list = this.list;
    if (list && this.shown !== toolLog.length) {
      this.shown = toolLog.length;
      list.clear();
      for (const row of toolLog) {
        list.addItem(`${row.call.padEnd(10)} ${row.name}   [${row.route}]  ${row.ended}`, row.id);
      }
    }
  }

  copy() {
    return UIBase.createElement(ToolLogEditor.define().tagname) as ToolLogEditor<CTX>;
  }
}
simple.Editor.register(ToolLogEditor);

registerSection({
  name   : "Tool Log",
  summary: "The tools the app runs, with the route that reached each and how it ended",
  doc    : "documentation/toolsystem.md",
});
