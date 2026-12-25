import "./path-controller/util/polyfill";

export * from "./xmlpage/xmlpage";

export * from "./jsx/jsx-runtime";
export { compile, mount } from "./jsx/mount";
// Side-effect import: pulls the global JSX namespace declaration into the program.
import "./jsx/intrinsics";

// The context type every widget's CTX parameter extends
export type { IContextBase } from "./core/context_base";
export * from "./core/datapath_registry";
export * from "./core/widget_registry";
export * from "./core/ui_base";
export * from "./core/base/ui_meta_tags";
export * from "./core/base/ui_meta_walk";
// The one name from ui_base_props on the public surface: a consumer composing a refusal
// above its own tooltip text must not re-derive the ordering tooltipText uses
export { composeTooltip } from "./core/base/ui_base_props";
export * from "./core/ui";
export * from "./core/ui_containers";
export * from "./core/ui_theme_utils";
export * from "./widgets/ui_widgets";
export * from "./widgets/ui_widgets2";
export * from "./core/cssfont";
export * from "./core/ui_theme";
export * from "./core/units";
export * from "./widgets/ui_button";
export * from "./widgets/ui_richedit";
export * from "./widgets/richtext/provider";
export * from "./widgets/richtext/context";
export * from "./widgets/richtext/widget";
export * from "./widgets/richtext/drafts";
export * from "./widgets/richtext/ops";
export * from "./widgets/richtext/editor";
export * from "./widgets/richtext/textarea";
export * from "./widgets/richtext/providers/plain";
export * from "./widgets/ui_curvewidget";
export * from "./widgets/curve1d/curve_editor";
export * from "./widgets/curve1d/bspline_editor";
export * from "./widgets/curve1d/param_editors";
export * from "./widgets/ui_panel";
export * from "./widgets/ui_colorpicker2";
export * from "./widgets/ui_tabs";
export * from "./widgets/ui_listbox";
export * from "./gallery/index";
export * from "./menu/menu_types";
export * from "./menu/menu";
export * from "./menu/dropbox";
export * from "./menu/wrangler";
export * from "./menu/menu_ops";
export { readTemplateRow } from "./menu/template_row";
export { CommandSheet } from "./menu/command_sheet";
export {
  MarkingMenu,
  MarkingMenuHandler,
  MarkingMenuOp,
  type MarkingSlot,
} from "./menu/marking_menu";
export * from "./widgets/ui_progress";
export { TableRow, TableFrame } from "./widgets/ui_table";
export * from "./widgets/ui_noteframe";
export * from "./widgets/ui_numsliders";
export * from "./widgets/ui_lasttool";
export * from "./widgets/ui_textbox";
export * from "./widgets/ui_panzoom";
export * from "./widgets/ui_pinch";
export * from "./editors/nodeeditor/delegate";
export * from "./editors/nodeeditor/nodeframe";
export * from "./editors/nodeeditor/linkcanvas";
export * from "./editors/nodeeditor/linkdrag";
export * from "./editors/nodeeditor/gesture_ops";
export * from "./editors/nodeeditor/addmenu";
export * from "./editors/nodeeditor/groupui";
export * from "./editors/nodeeditor/nodegraphview";
export * from "./editors/nodeeditor/nodeeditor";
export * from "./path-controller/util/graphpack";

export * from "./path-controller/util/html5_fileapi";
export * from "./path-controller/controller";

import * as controller from "./path-controller/controller";

export { controller };

// the tool-activity readers, for a recorder or a scripted test
export * as toolActivity from "./core/tool_activity";

import * as ui_noteframe from "./widgets/ui_noteframe";

controller.setNotifier(ui_noteframe);

export {
  PlatformAPI,
  getMime,
  isMimeText,
  mimeMap,
  textMimes,
  FileDialogArgs,
  FilePath,
} from "./platforms/platform_base";

import * as platform from "./platforms/platform";

export { platform };

import * as electron_api from "./platforms/electron/electron_api";

export { electron_api };

import * as nwjs_api from "./platforms/nwjs/nwjs_api";

export { nwjs_api };

export * from "./widgets/theme_editor";
export * from "./widgets/ui_treeview";

// Namespaced because a bare Node export would shadow the DOM's Node.
import * as nodegraph from "./graph/index";

export { nodegraph };

export * from "./screen/FrameManager";
export * from "./screen/FrameManager_popup";
export * from "./screen/ScreenArea";
export type { PopupAreaArgs } from "./widgets/ui_dialog";
export * from "./screen/dock_panels";
export { pushBackEntry } from "./screen/back_stack";
export { helpText, pickDescribed } from "./screen/tooltip_viewer";
export type { HelpPickerWatcher } from "./screen/tooltip_viewer";
export * from "./util/ScreenOverdraw";
export * from "./util/temp_geometry";

import cconst, { isMobileUI } from "./config/const";

export { cconst, isMobileUI };

import * as simple from "./simple/simple";

export { simple };

import "./global.d.ts";
