import { BoxBorder, CSSFont, getVars, instanceThemeVars } from "path.ux";

// The showcase's theme. The variables are the values worth editing; the theme record reads them
// through `getVars`, so the theme editor can change one and repaint every slot that reads it.

const FONT = 'system-ui, "Segoe UI", "Helvetica Neue", sans-serif';

export const themeVars = {
  // the fill behind panels and editor bodies
  chrome    : "rgba(232, 234, 238, 1)",
  // area headers and the tab bar
  chromeDark: "rgba(205, 209, 216, 1)",
  // a control under the pointer
  accent    : "rgba(160, 200, 240, 1)",
  // the edges of controls
  edge      : "rgba(140, 146, 156, 1)",
  // how round the corners of boxes are, in pixels
  radius    : 4,
  bodyFont  : new CSSFont({ font: FONT, size: 13, color: "rgba(28, 30, 36, 1)" }),
};

const vars = getVars(themeVars);

export const theme = {
  base: {
    AreaHeaderBG      : vars.chromeDark,
    BoxHighlight      : vars.accent,
    DefaultText       : vars.bodyFont,
    "background-color": vars.chrome,
    "border-color"    : vars.edge,
    "border-radius"   : vars.radius,
  },
  button: {
    border: BoxBorder.withVars({ color: vars.edge, radius: vars.radius, style: "solid", width: 1 }),
  },
};

export const instancedTheme = instanceThemeVars(theme, themeVars);
