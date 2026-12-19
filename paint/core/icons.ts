import { simple } from "path.ux";

import { LibraryIconOverrides, PaintIcons } from "./icon_ids";
import { themeVars } from "./theme";

export { LibraryIconOverrides, PaintIcons };

const TILE = 32;
const TILES_PER_ROW = 16;

// icons are drawn in the theme's text colour
const INK = themeVars.ink;
const LINE = `fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round"`;
const STROKE = `${LINE} stroke-width="2"`;
const HEAVY = `${LINE} stroke-width="3"`;
const SOLID = `fill="${INK}" stroke="none"`;
// a ring filled with the bar's colour, so a line behind it stops at its edge
const KNOB = `fill="${themeVars.chromeDark}" stroke="${INK}" stroke-width="2"`;

/** Each icon's SVG body, drawn in a 32 × 32 tile. */
const ICON_SVG: Record<keyof typeof PaintIcons, string> = {
  PAINT_MODE: `
    <path ${HEAVY} d="M25 5 L16 16"/>
    <path ${SOLID} d="M15 15 C11 15 8.5 18 8.5 21.5 C8.5 24 7 25.5 5 27 C11 27.5 17 25 18 19.5 Z"/>`,
  SHAPE_MODE: `
    <rect ${STROKE} x="5" y="12" width="14" height="14" rx="1"/>
    <circle ${STROKE} cx="20" cy="12" r="7"/>`,
  TOOL_SELECT: `
    <path ${STROKE} d="M10 5 L10 25 L15 20.5 L18.5 27.5 L21.5 26 L18 19 L24.5 19 Z"/>`,
  TOOL_RECT: `
    <rect ${STROKE} x="6" y="8" width="20" height="16" rx="1"/>`,
  TOOL_ELLIPSE: `
    <ellipse ${STROKE} cx="16" cy="16" rx="11" ry="8"/>`,
  TOOL_LINE: `
    <path ${STROKE} d="M8 24 L24 8"/>
    <circle ${SOLID} cx="8" cy="24" r="2.5"/>
    <circle ${SOLID} cx="24" cy="8" r="2.5"/>`,
  LAYER_RASTER: `
    <rect ${STROKE} x="5" y="7" width="22" height="18" rx="1"/>
    <path ${STROKE} d="M5 22 L12 15 L17 20 L20 17 L27 23"/>
    <circle ${SOLID} cx="21" cy="12" r="2"/>`,
  LAYER_VECTOR: `
    <path ${STROKE} d="M7 24 C10 8 22 24 25 8"/>
    <rect ${SOLID} x="4.5" y="21.5" width="5" height="5"/>
    <rect ${SOLID} x="22.5" y="5.5" width="5" height="5"/>`,
  LAYER_VISIBLE: `
    <path ${STROKE} d="M4 16 C8 9.5 24 9.5 28 16 C24 22.5 8 22.5 4 16 Z"/>
    <circle ${SOLID} cx="16" cy="16" r="4"/>`,
  LAYER_HIDDEN: `
    <path ${STROKE} d="M4 15 C9 21 23 21 28 15"/>
    <path ${STROKE} d="M9 19 L7 22 M16 20.5 L16 24 M23 19 L25 22"/>`,
  LAYER_LOCKED: `
    <rect ${SOLID} x="9" y="15" width="14" height="11" rx="2"/>
    <path ${STROKE} d="M12 15 V11 A4 4 0 0 1 20 11 V15"/>`,
  LAYER_UNLOCKED: `
    <rect ${STROKE} x="9" y="15" width="14" height="11" rx="2"/>
    <path ${STROKE} d="M12 15 V10 A4 4 0 0 1 20 10"/>`,
  UNDO_NEUTRAL: `
    <path ${STROKE} d="M8 13 H19 A6.5 6.5 0 0 1 19 26 H12"/>
    <path ${STROKE} d="M13 8 L8 13 L13 18"/>`,
  REDO_NEUTRAL: `
    <path ${STROKE} d="M24 13 H13 A6.5 6.5 0 0 0 13 26 H20"/>
    <path ${STROKE} d="M19 8 L24 13 L19 18"/>`,
  CHECK_NEUTRAL: `
    <path ${HEAVY} d="M8 16.5 L13.5 22 L24 10"/>`,
  HELP_NEUTRAL: `
    <circle ${STROKE} cx="16" cy="16" r="11"/>
    <path ${STROKE} d="M12.5 13 A3.5 3.5 0 1 1 17.5 16.2 C16.5 16.8 16 17.6 16 19"/>
    <circle ${SOLID} cx="16" cy="22.5" r="1.6"/>`,
  MENU: `
    <path ${STROKE} d="M6 9 H26 M6 16 H26 M6 23 H26"/>`,
  PROPERTIES: `
    <path ${STROKE} d="M5 9 H27 M5 16 H27 M5 23 H27"/>
    <circle ${KNOB} cx="12" cy="9" r="2.5"/>
    <circle ${KNOB} cx="21" cy="16" r="2.5"/>
    <circle ${KNOB} cx="10" cy="23" r="2.5"/>`,
  LAYERS: `
    <path ${STROKE} d="M16 5 L28 11 L16 17 L4 11 Z"/>
    <path ${STROKE} d="M4 16 L16 22 L28 16"/>
    <path ${STROKE} d="M4 21 L16 27 L28 21"/>`,
  ADD: `
    <path ${STROKE} d="M16 6 V26 M6 16 H26"/>`,
  DUPLICATE: `
    <path ${STROKE} d="M8 22 H6.5 A1.5 1.5 0 0 1 5 20.5 V6.5 A1.5 1.5 0 0 1 6.5 5 H20.5 A1.5 1.5 0 0 1 22 6.5 V8"/>
    <rect ${STROKE} x="10" y="10" width="17" height="17" rx="1.5"/>
    <path ${STROKE} d="M18.5 14 V23 M14 18.5 H23"/>`,
  ARROW_UP: `
    <path ${STROKE} d="M16 27 V6 M8 14 L16 6 L24 14"/>`,
  ARROW_DOWN: `
    <path ${STROKE} d="M16 5 V26 M8 18 L16 26 L24 18"/>`,
  MORE: `
    <circle ${SOLID} cx="7" cy="16" r="2.25"/>
    <circle ${SOLID} cx="16" cy="16" r="2.25"/>
    <circle ${SOLID} cx="25" cy="16" r="2.25"/>`,
  CHEVRON_UP: `
    <path ${STROKE} d="M7 20 L16 11 L25 20"/>`,
  CHEVRON_DOWN: `
    <path ${STROKE} d="M7 12 L16 21 L25 12"/>`,
  CLOSE: `
    <path ${STROKE} d="M8 8 L24 24 M24 8 L8 24"/>`,
  CUT: `
    <circle ${STROKE} cx="9" cy="24" r="3.5"/>
    <circle ${STROKE} cx="23" cy="24" r="3.5"/>
    <path ${STROKE} d="M11 21 L22 5 M21 21 L10 5"/>`,
  COPY: `
    <path ${STROKE} d="M8 21 H6.5 A1.5 1.5 0 0 1 5 19.5 V6.5 A1.5 1.5 0 0 1 6.5 5 H20"/>
    <rect ${STROKE} x="11" y="10" width="16" height="17" rx="1.5"/>`,
  PASTE: `
    <path ${STROKE} d="M12 7 H8.5 A1.5 1.5 0 0 0 7 8.5 V25.5 A1.5 1.5 0 0 0 8.5 27 H23.5 A1.5 1.5 0 0 0 25 25.5 V8.5 A1.5 1.5 0 0 0 23.5 7 H20"/>
    <rect ${STROKE} x="12" y="4.5" width="8" height="5" rx="1"/>`,
  DELETE: `
    <path ${STROKE} d="M5 8 H27 M12 8 V5 H20 V8 M8 8 L9.5 27 H22.5 L24 8"/>`,
  SELECT_ALL: `
    <rect ${STROKE} x="5" y="5" width="22" height="22" rx="1.5" stroke-dasharray="4.5 4"/>
    <rect ${SOLID} x="11" y="11" width="10" height="10"/>`,
  SELECT_NONE: `
    <rect ${STROKE} x="5" y="5" width="22" height="22" rx="1.5" stroke-dasharray="4.5 4"/>`,
  ARROW_LEFT: `
    <path ${STROKE} d="M27 16 H6 M14 8 L6 16 L14 24"/>`,
  FILE_NEW: `
    <path ${STROKE} d="M19 5 H8 V27 H24 V10 Z M19 5 V10 H24"/>`,
  FILE_OPEN: `
    <path ${STROKE} d="M5 25 V7 H13 L16 10 H27 V25 Z"/>`,
  SAVE: `
    <path ${STROKE} d="M6 6 H22 L26 10 V26 H6 Z M11 6 V12 H20 V6 M10 26 V18 H22 V26"/>`,
  EXPORT: `
    <path ${STROKE} d="M6 18 V26 H26 V18 M16 20 V5 M10.5 10.5 L16 5 L21.5 10.5"/>`,
  CLEAR: `
    <path ${STROKE} d="M12 26 L5 19 L18 6 L27 15 L16 26 Z M11.5 12.5 L20.5 21.5 M12 26 H27"/>`,
  ZOOM_IN: `
    <circle ${STROKE} cx="14" cy="14" r="9"/>
    <path ${STROKE} d="M21 21 L27 27 M14 10 V18 M10 14 H18"/>`,
  ZOOM_OUT: `
    <circle ${STROKE} cx="14" cy="14" r="9"/>
    <path ${STROKE} d="M21 21 L27 27 M10 14 H18"/>`,
  FIT: `
    <path ${STROKE} d="M5 11 V6 H11 M21 6 H27 V11 M27 21 V26 H21 M11 26 H5 V21"/>`,
  ACTUAL_SIZE: `
    <path ${STROKE} d="M7 11 L10 9 V23 M22 11 L25 9 V23"/>
    <circle ${SOLID} cx="16" cy="13" r="1.6"/>
    <circle ${SOLID} cx="16" cy="20" r="1.6"/>`,
  ARROW_RIGHT: `
    <path ${STROKE} d="M5 16 H26 M18 8 L26 16 L18 24"/>`,
};

/** The app's tiles as one SVG group, each placed at its number's spot on the sheet. */
function appTiles() {
  const out: string[] = [];
  for (const key of Object.keys(PaintIcons) as (keyof typeof PaintIcons)[]) {
    const n = PaintIcons[key];
    const x = (n % TILES_PER_ROW) * TILE;
    const y = Math.floor(n / TILES_PER_ROW) * TILE;
    out.push(`<g transform="translate(${x} ${y})">${ICON_SVG[key]}</g>`);
  }
  return `<g id="paint-icons">${out.join("")}</g>`;
}

/** The library's default sheet with the app's tiles drawn into it, as SVG text. */
export function composeIconSheetSvg() {
  const prefix = "base64,";
  const base = simple.iconSvg;
  const text = atob(base.slice(base.indexOf(prefix) + prefix.length));

  const end = text.lastIndexOf("</svg>");
  return text.slice(0, end) + appTiles() + text.slice(end);
}

/** The composed sheet as an image, for the simple framework's `iconsheet` start argument. */
export function loadIconSheet() {
  const img = document.createElement("img");
  img.src = "data:image/svg+xml;base64," + btoa(composeIconSheetSvg());
  return img;
}
