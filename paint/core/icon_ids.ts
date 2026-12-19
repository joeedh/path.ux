// the app's icon numbers, kept apart from the sheet so code with no DOM can name an icon

/** Tiles from 32 up of the composed sheet. Tiles 0 to 31 keep the library's drawings. */
export const PaintIcons = {
  PAINT_MODE    : 32,
  SHAPE_MODE    : 33,
  TOOL_SELECT   : 34,
  TOOL_RECT     : 35,
  TOOL_ELLIPSE  : 36,
  TOOL_LINE     : 37,
  LAYER_RASTER  : 38,
  LAYER_VECTOR  : 39,
  LAYER_VISIBLE : 40,
  LAYER_HIDDEN  : 41,
  LAYER_LOCKED  : 42,
  LAYER_UNLOCKED: 43,
  UNDO_NEUTRAL  : 44,
  REDO_NEUTRAL  : 45,
  CHECK_NEUTRAL : 46,
  HELP_NEUTRAL  : 47,
  // the phone shell's bars
  MENU          : 48,
  PROPERTIES    : 49,
  LAYERS        : 50,
  // the phone shell's sheets and layer bar
  ADD           : 51,
  DUPLICATE     : 52,
  ARROW_UP      : 53,
  ARROW_DOWN    : 54,
  MORE          : 55,
  CHEVRON_UP    : 56,
  CHEVRON_DOWN  : 57,
  CLOSE         : 58,
  // the commands of the phone's lists
  CUT           : 59,
  COPY          : 60,
  PASTE         : 61,
  DELETE        : 62,
  SELECT_ALL    : 63,
  SELECT_NONE   : 64,
  ARROW_LEFT    : 65,
  ARROW_RIGHT   : 66,
  FILE_NEW      : 67,
  FILE_OPEN     : 68,
  SAVE          : 69,
  EXPORT        : 70,
  CLEAR         : 71,
  ZOOM_IN       : 72,
  ZOOM_OUT      : 73,
  FIT           : 74,
  ACTUAL_SIZE   : 75,
} as const;

/**
 * Library icon names pointed at the app's own tiles, passed to the simple framework's
 * `icons` start argument. The library's undo, redo and help tiles are coloured, and the chrome
 * carries no hue; its check mark is light, and faded into the light box a check box draws.
 */
export const LibraryIconOverrides = {
  UNDO       : PaintIcons.UNDO_NEUTRAL,
  REDO       : PaintIcons.REDO_NEUTRAL,
  HELP       : PaintIcons.HELP_NEUTRAL,
  LARGE_CHECK: PaintIcons.CHECK_NEUTRAL,
};
