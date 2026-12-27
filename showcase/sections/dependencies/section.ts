import { simple, UIBase, type IContextBase } from "path.ux";

import { registerSection } from "../registry";
import { sectionBody } from "../body";

/**
/** Shows `dependsOn`: a property of one widget follows a property of another. The widgets bind to document fields, and the dependencies sit between the widgets. */
export class DependenciesEditor<
  CTX extends IContextBase = IContextBase,
> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.DependenciesEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-dependencies-x",
      areaname: "showcase_dependencies",
      uiname  : "Dependencies",
      icon    : -1,
    };
  }

  /** The checkbox, until the dependents have taken its first state. */
  private toggle: UIBase | undefined;

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("Widget dependencies");
    body.label(
      "Each line below is one dependsOn call. The widgets follow the checkbox with no handler. Click it to see them change."
    );

    body.label(
      "1. A checkbox hides the color field: color.dependsOn('hidden', toggle, 'value').invert()"
    );
    const toggle = body.prop("doc.depToggle").playwrightId("dep-toggle");
    const color = body.prop("doc.depColor").playwrightId("dep-color");
    color.dependsOn("hidden", toggle, "value").invert();

    body.label(
      "2. The same checkbox disables a slider while it is off: slider.dependsOn('disabled', toggle, 'value').invert()"
    );
    const target = body.prop("doc.depTarget").playwrightId("dep-target");
    target.dependsOn("disabled", toggle, "value").invert();

    body.label(
      "3. A note that shows only while the checkbox is off: note.dependsOn('hidden', toggle, 'value')"
    );
    const note = body.label("The details are off.").playwrightId("dep-note");
    note.dependsOn("hidden", toggle, "value");

    this.toggle = toggle;
  }

  /** dependsOn acts on a change, so the first state is pushed once the checkbox has read the document. */
  update() {
    super.update();

    const toggle = this.toggle;
    const doc = (this.ctx as unknown as { doc?: { depToggle: boolean } } | undefined)?.doc;
    if (toggle && doc && (toggle as { value?: unknown }).value === doc.depToggle) {
      this.toggle = undefined;
      toggle.flagPropSocketUpdate("value");
    }
  }

  copy() {
    return UIBase.createElement(DependenciesEditor.define().tagname) as DependenciesEditor<CTX>;
  }
}
simple.Editor.register(DependenciesEditor);

registerSection({
  name   : "Dependencies",
  summary: "dependsOn between widgets: hidden, inverted and disabled",
  doc    : "UIBase.dependsOn in scripts/core/ui_base.ts",
});
