import { initPage, mount, simple, UIBase, type IContextBase } from "path.ux";

import { registerSection } from "../registry";
import { sectionBody } from "../body";
import { JsxForm } from "./jsx_form";

/** The same form as the JSX one beside it, written as an xmlpage template string. */
const XML_FORM = `
<column>
  <panel label="xmlpage" closed="false">
    <prop path="doc.formName"/>
    <prop path="doc.formCount"/>
    <prop path="doc.formEnabled"/>
  </panel>
</column>
`;

/**
 * Two builds of one form. The left half is an xmlpage template, which a page can fetch and
 * render at run time with no build step. The right half is JSX, which the compiler checks.
 * Both bind to the same document fields, so an edit in one shows in the other.
 */
export class PagesEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.PagesEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-pages-x",
      areaname: "showcase_pages",
      uiname  : "Pages",
      icon    : -1,
    };
  }

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("The same form from an xmlpage template and from JSX");

    const row = body.row();
    const left = row.col();
    const right = row.col();
    left.playwrightId("pages-xml");
    right.playwrightId("pages-jsx");

    initPage(this.ctx, XML_FORM, left);
    mount(this.ctx, right, JsxForm());
  }

  copy() {
    return UIBase.createElement(PagesEditor.define().tagname) as PagesEditor<CTX>;
  }
}
simple.Editor.register(PagesEditor);

registerSection({
  name   : "Pages",
  summary: "One form built from an xmlpage template and from JSX, bound to the same fields",
  doc    : "documentation/jsx.md",
});
