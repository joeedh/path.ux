// toolpath strings a keymap and a menu both use, written once because a menu row finds
// its hotkey by comparing strings

export const ToolPaths = {
  NEW       : "paint.new()",
  OPEN      : "paint.open()",
  SAVE      : "app.save()",
  SAVE_AS   : "app.save_as()",
  EXPORT_PNG: "paint.export_png()",
  UNDO      : "app.undo()",
  REDO      : "app.redo()",

  HELP      : "help.pick()",
  HELP_GUIDE: "help.pick(guide=true)",

  BRUSH_LARGER : "brush.step_radius(dir=1)",
  BRUSH_SMALLER: "brush.step_radius(dir=-1)",

  LAYER_NEW_RASTER: "layer.add(type='RASTER')",
  LAYER_NEW_VECTOR: "layer.add(type='VECTOR')",
  LAYER_DUPLICATE : "layer.duplicate()",
  LAYER_DELETE    : "layer.delete()",
  LAYER_UP        : "layer.move(dir=1)",
  LAYER_DOWN      : "layer.move(dir=-1)",
  LAYER_CLEAR     : "layer.clear()",

  BRUSH_NEW   : "brush.add()",
  BRUSH_DELETE: "brush.delete()",

  ZOOM_IN    : "view.zoom(dir=1)",
  ZOOM_OUT   : "view.zoom(dir=-1)",
  FIT        : "view.fit()",
  ACTUAL_SIZE: "view.actual_size()",

  MODE_PAINT: "toolmode.set(mode='PAINT')",
  MODE_SHAPE: "toolmode.set(mode='SHAPE')",

  TOOL_SELECT : "toolmode.set_shape_tool(tool='SELECT')",
  TOOL_RECT   : "toolmode.set_shape_tool(tool='RECT')",
  TOOL_ELLIPSE: "toolmode.set_shape_tool(tool='ELLIPSE')",
  TOOL_LINE   : "toolmode.set_shape_tool(tool='LINE')",

  SHAPE_SELECT_ALL : "shape.select_all()",
  SHAPE_SELECT_NONE: "shape.select_none()",
  SHAPE_DELETE     : "shape.delete()",
  SHAPE_DUPLICATE  : "shape.duplicate()",
  SHAPE_COPY       : "shape.copy()",
  SHAPE_CUT        : "shape.cut()",
  SHAPE_PASTE      : "shape.paste()",
  SHAPE_RAISE      : "shape.order(dir=1)",
  SHAPE_LOWER      : "shape.order(dir=-1)",
  SHAPE_LEFT       : "shape.translate(dx=-1)",
  SHAPE_RIGHT      : "shape.translate(dx=1)",
  SHAPE_UP         : "shape.translate(dy=-1)",
  SHAPE_DOWN       : "shape.translate(dy=1)",
} as const;
