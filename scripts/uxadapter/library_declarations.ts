import type { Availability, FinishesLaterDecl, ToolSortDecl } from "./types";

// What every app on path.ux repeats about the library's own tools and the toolstack's terms, kept
// here so that an app declares only what is its own

/**
 * Top-level datapaths of the context the simple framework derives, which belong to the library and
 * have no meaning for an app's model. `readApp` leaves them out whatever the caller passes.
 */
export const LIBRARY_EXCLUDED_TERMS: readonly string[] = [
  "toolDefaults",
  "last_tool",
  "activeArea",
];

const NO_ROUTE = "path.ux registers it, and nothing in this app runs it";

/**
 * How each tool path.ux registers is sorted when an app has not sorted it. A sort applies only to
 * a registered tool that no route names, so an app that routes one, or sorts it itself, is not
 * affected. tests/uxadapter/libraryDeclarations.test.ts holds the list to the library's registry.
 */
export const libraryToolSorts: readonly ToolSortDecl[] = [
  {
    tool: "app.prop_set",
    sort: "run by bound widgets",
    why : "every widget on an undoable property writes through it",
  },
  ...[
    "curve1d.bspline_add_point",
    "curve1d.bspline_commit",
    "curve1d.bspline_delete_point",
    "curve1d.bspline_load_template",
    "curve1d.bspline_select_point",
    "curve1d.reset_bspline",
    "curve1d.transform_bspline",
    "graph.add_group_socket",
    "graph.add_node",
    "graph.connect",
    "graph.create_group",
    "graph.delete_node",
    "graph.disconnect",
    "graph.duplicate_node",
    "graph.expose_entry",
    "graph.move_node",
    "graph.remove_entry",
    "graph.remove_group_socket",
    "graph.rename_node",
    "graph.reorder_entry",
    "graph.replace_node",
    "graph.repoint_entry",
    "graph.set_node_prop",
    "graph.ungroup",
    "listbox.set_active",
    "nodeview.box_select",
    "nodeview.link_drag",
    "nodeview.translate_node",
    "numslider.ruler",
    "numslider.track",
    "panzoom.pan",
    "panzoom.pinch",
    "richtext.edit",
    "ui.marking_menu",
  ].map((tool) => ({ tool, sort: "library only" as const, why: NO_ROUTE })),
];

/**
 * When `app.undo()` and `app.redo()` may run, for an app that maps its toolstack with
 * `simple.mapToolstack`. An app spreads this into its `availability`.
 */
export const libraryAvailability: Readonly<Record<string, Availability>> = {
  "app.undo()": { requires: (p) => p.eq("toolstack.canUndo", true) },
  "app.redo()": { requires: (p) => p.eq("toolstack.canRedo", true) },
};

/** `app.undo` and `app.redo` queue the step behind the toolstack's lock and do not await it. */
export const libraryFinishesLater: readonly FinishesLaterDecl[] = [
  {
    tool: "app.undo",
    why : "queues toolstack.undo() behind the toolstack's lock and does not await it",
  },
  {
    tool: "app.redo",
    why : "queues toolstack.redo() behind the toolstack's lock and does not await it",
  },
];
