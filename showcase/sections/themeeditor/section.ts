import { simple, UIBase, type IContextBase, type Label, type ThemeEditor } from "path.ux";

import { registerSection } from "../registry";
import { sectionBody } from "../body";
import { theme, themeVars } from "../../core/theme";

/**
 * The theme editor, in variable mode over the app's own theme. Edits repaint the live app, and
 * Export hands the user a regenerated theme file, since the editor never writes one itself.
 */
export class ThemeEditorSection<
  CTX extends IContextBase = IContextBase,
> extends simple.Editor<CTX> {
  static STRUCT = `
showcase.ThemeEditorSection {
}
`;

  static define() {
    return {
      tagname : "showcase-themeeditor-x",
      areaname: "showcase_themeeditor",
      uiname  : "Theme Editor",
      icon    : -1,
    };
  }

  init() {
    super.init();

    const body = sectionBody(this, this.container);
    body.label("Theme editor");
    body.label(
      "Edit a variable and the whole app repaints. Export downloads the regenerated file."
    );

    const status = body.label("Not exported").playwrightId("theme-status") as Label;

    const editor = UIBase.constructElement<ThemeEditor<CTX>>("theme-editor-x", this.ctx);
    editor.setVarTheme(theme, themeVars);
    editor.playwrightId("theme-editor");

    body
      .button("Export Theme", () => {
        const source = editor.createFile({ importPath: "path.ux" });
        status.text = `Exported theme.ts, ${source.split("\n").length} lines`;

        const url = URL.createObjectURL(new Blob([source], { type: "text/plain" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "theme.ts";
        link.click();
        URL.revokeObjectURL(url);
      })
      .playwrightId("theme-export");

    body.add(editor);
  }

  copy() {
    return UIBase.createElement(ThemeEditorSection.define().tagname) as ThemeEditorSection<CTX>;
  }
}
simple.Editor.register(ThemeEditorSection);

registerSection({
  name   : "Theme Editor",
  summary: "The variable theme editor over the app's own theme, with an Export button",
  doc    : "documentation/theming.md",
});
