import { simple, UIBase, type IContextBase } from "path.ux";

import { SECTIONS } from "../registry";

/** The first section. It lists the other sections and where each is documented. */
export class AboutEditor<CTX extends IContextBase = IContextBase> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.AboutEditor {
}
`;

  static define() {
    return {
      tagname : "showcase-about-x",
      areaname: "showcase_about",
      uiname  : "About",
      icon    : -1,
    };
  }

  init() {
    super.init();

    this.container.label("Path.UX Showcase");
    this.container.label("Pick a section with the tab strip at the top of this area.");

    for (const section of SECTIONS) {
      const row = this.container.row();
      row.label(section.name);
      row.label(`${section.summary} (see ${section.doc})`);
    }
  }

  copy() {
    return UIBase.createElement(AboutEditor.define().tagname) as AboutEditor<CTX>;
  }
}
simple.Editor.register(AboutEditor);
