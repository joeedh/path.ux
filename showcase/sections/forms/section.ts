import { simple, UIBase, type IContextBase } from "path.ux";

import { registerSection } from "../registry";
import { sectionBody } from "../body";

/**
 * A form built by `container.prop`: each property's type and metadata pick the widget, so the
 * section names paths and nothing else.
 */
export class FormsEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.FormsEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-forms-x",
      areaname: "showcase_forms",
      uiname  : "Forms",
      icon    : -1,
    };
  }

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("Forms: container.prop(path) builds the widget the property asks for");

    const form = body.panel("Settings");
    form.prop("doc.formName").playwrightId("form-name");
    form.prop("doc.formCount").playwrightId("form-count");
    form.prop("doc.formStrength").playwrightId("form-strength");
    form.prop("doc.formMode").playwrightId("form-mode");
    form.prop("doc.formEnabled").playwrightId("form-enabled");
    form.prop("doc.formColor").playwrightId("form-color");

    body.label("The same paths read back, as labels:");
    const readback = body.panel("Values");
    readback.pathlabel("doc.formName").playwrightId("form-name-label");
    readback.pathlabel("doc.formCount").playwrightId("form-count-label");
    readback.pathlabel("doc.formMode").playwrightId("form-mode-label");
  }

  copy() {
    return UIBase.createElement(FormsEditor.define().tagname) as FormsEditor<CTX>;
  }
}
simple.Editor.register(FormsEditor);

registerSection({
  name   : "Forms",
  summary:
    "container.prop: a text box, sliders, an enum, a checkbox and a color from property metadata",
  doc    : "documentation/container.md",
});
