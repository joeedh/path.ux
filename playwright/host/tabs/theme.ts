import { BoxBorder, CSSFont, getVars } from "../../../scripts/pathux";
import type { ThemeEditor, ThemeRecordWithVar, UIBase, VarKeys } from "../../../scripts/pathux";

/** The variables the Theme tab's editor lists, in the order its Variables panel shows them. */
export const themeVars = {
  // the colour a widget takes on under the mouse
  accent      : "rgba(151,208,239, 1)",
  // what sits behind a widget that draws no background of its own
  background  : "rgba(207,207,207, 0.5)",
  // how round a box's corners are
  radius      : 5,
  // the font ordinary text is drawn in
  bodyFont: new CSSFont({
    font   : "sans-serif",
    weight : "normal",
    variant: "normal",
    style  : "normal",
    size   : 14,
    color  : "rgba(35, 35, 35, 1.0)",
  }),
  // a popup's border
  borderColor : "rgba(34,34,34, 1)",
  borderRadius: 5,
};

const vars = getVars(themeVars);

/**
 * The theme the editor edits. The host never loads it with `setTheme`, so the page draws with
 * path.ux's DefaultTheme; it exists to give each variable a slot that follows it.
 */
export const theme = {
  base: {
    BoxHighlight      : vars.accent,
    "background-color": vars.background,
    "border-radius"   : vars.radius,
    DefaultText       : vars.bodyFont,
  },
  popup: {
    border: BoxBorder.withVars({
      color : vars.borderColor,
      radius: vars.borderRadius,
      style : "solid",
      width : 1,
    }),
  },
} satisfies ThemeRecordWithVar<VarKeys<typeof themeVars>>;

/** Loads the host theme into the Theme tab's editor. */
export function buildThemeEditor(editor: UIBase) {
  (editor as ThemeEditor).setVarTheme(theme, themeVars);
}
