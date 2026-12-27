import { simple, UIBase, type IContextBase } from "path.ux";
// importing the markdown module registers the "markdown" format; the barrel leaves it out so an
// app that edits no markdown does not bundle the parser
import "path.ux/scripts/widgets/richtext/markdown.ts";

import { registerSection } from "../registry";
import { sectionBody } from "../body";

/**
 * Two bound rich text fields: a plain one whose value is the block texts joined by newlines,
 * and a markdown one whose value is the markdown source. Both write the document through the
 * app's toolstack, so Undo and Redo reach them.
 */
export class RichTextEditorSection<
  CTX extends IContextBase = IContextBase,
> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.RichTextEditorSection {
}
`;

  static define() {
    return {
      tagname : "showcase-richtext-x",
      areaname: "showcase_richtext",
      uiname  : "Rich Text",
      icon    : -1,
    };
  }

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("Rich text fields bound to document properties");

    body.label("Plain format: bold and italic marks live in the session, the value is plain text.");
    body.prop("doc.richText").playwrightId("rich-plain");

    body.label("Markdown format: the property holds the markdown source, and marks round-trip.");
    body.prop("doc.markdown").playwrightId("rich-markdown");
  }

  copy() {
    return UIBase.createElement(
      RichTextEditorSection.define().tagname
    ) as RichTextEditorSection<CTX>;
  }
}
simple.Editor.register(RichTextEditorSection);

registerSection({
  name   : "Rich Text",
  summary: "Bound rich text fields in a plain and a markdown format, on the app's undo stack",
  doc    : "documentation/richtext.md",
});
