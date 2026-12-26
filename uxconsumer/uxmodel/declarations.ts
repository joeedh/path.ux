import type { Declarations } from "path.ux/uxadapter";

import { noteOps } from "../notes";

// what the adapter cannot read from the app, written by hand: the list's kind, the library's own
// commands, and every library tool this app never runs

/** The notes, and the list whose members they are. */
const kinds: Declarations["kinds"] = [
  { name: "Note", lists: ["doc.notes"], struct: "uxconsumer.Note" },
];

/** When each command may run and what it changes, from the ops' own tables. */
const availability = Object.assign({}, ...noteOps.map((op) => op.availability)) as NonNullable<
  Declarations["availability"]
>;

/** The library tools that no route of this app names. */
const toolSorts: Declarations["toolSorts"] = [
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
  ].map((tool) => ({
    tool,
    sort: "library only" as const,
    why : "path.ux registers it, and no editor of this app runs it",
  })),
];

/** Everything the notes app's model needs written by hand. */
export const noteDeclarations: Declarations = {
  kinds,
  toolSorts,
  availability: {
    ...availability,
    "app.undo()": { requires: (p) => p.eq("toolstack.canUndo", true) },
    "app.redo()": { requires: (p) => p.eq("toolstack.canRedo", true) },
  },
};
