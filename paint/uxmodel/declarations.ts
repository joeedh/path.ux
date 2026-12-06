import {
  and,
  eq,
  isEmpty,
  memberOf,
  nonEmpty,
  or,
  within,
  type Declarations,
  type InvariantDecl,
  type Pred,
  type PresenceDecl,
  type Term,
} from "path.ux/uxadapter";

// what the adapter cannot read from the app at step 4.2, written by hand and checked against
// every driven state

/** Layers, shapes and brushes, with the lists whose members they are. */
const kinds: Declarations["kinds"] = [
  { name: "Layer", lists: ["doc.layers"], struct: "paint.Layer" },
  { name: "RasterLayer", parent: "Layer", struct: "paint.RasterLayer" },
  { name: "VectorLayer", parent: "Layer", struct: "paint.VectorLayer" },
  { name: "Shape", lists: ["doc.shapes"], struct: "paint.Shape" },
  { name: "RectShape", parent: "Shape", struct: "paint.RectShape" },
  { name: "EllipseShape", parent: "Shape", struct: "paint.EllipseShape" },
  { name: "LineShape", parent: "Shape", struct: "paint.LineShape" },
  { name: "Brush", lists: ["tools.brushes"], struct: "paint.Brush" },
];

/** Ids the data API holds as plain integers or id lists, and values it holds for none. */
const terms: Declarations["terms"] = [
  {
    path : "doc.activeLayer",
    kind : "Layer",
    shape: "ref",
    none : -1,
    why  : "the id of the active layer, or -1 when the document has none",
  },
  {
    path : "doc.activeShape",
    kind : "Shape",
    shape: "ref",
    none : -1,
    why  : "the id of the active shape, or -1 when no shape is active",
  },
  {
    path : "doc.selection",
    kind : "Shape",
    shape: "ordered-set",
    why: "a list of SelectedShape entries, each holding one selected shape's id (document.ts:208-229)",
  },
  {
    path : "tools.activeBrush",
    kind : "Brush",
    shape: "ref",
    none : -1,
    why  : "the id of the active brush, or -1 before the first brush exists",
  },
  {
    path: "toolstack.cur",
    none: -1,
    why : "the index of the last step done, and -1 when there is none (context.ts:54)",
  },
  {
    path : "layersEditors[n].renaming",
    kind : "Layer",
    shape: "ref",
    none : -1,
    why  : "the id of the layer whose name is being edited, or -1 (layers_editor.ts:60-65)",
  },
];

/** The rows of the Layers list, which `LayerList` builds with raw listeners of its own. */
const families: Declarations["families"] = [
  {
    scope        : "paint_layers",
    pattern      : "item:Layer/*",
    roles        : ["list-row"],
    members      : "doc.layers",
    command      : "layer.set_active",
    memberArg    : "id",
    selector     : "[data-layer-id]",
    note: "a click on the row of a layer that is not active runs layer.set_active(id=<the row's layer>) (layer_list.ts:240, 359)",
    requiresLater:
      "a click on the row of the layer already active runs nothing (layer_list.ts:355), so with one layer no row press runs it",
  },
  {
    scope   : "paint_layers",
    pattern : "visible:Layer/*",
    roles   : ["toggle"],
    members : "doc.layers",
    selector: "[data-toggle=visible]",
    note: "a click sets doc.layers[id].visible through app.prop_set, since LayerList sets useDataPathUndo (layer_list.ts:68, 211)",
  },
  {
    scope   : "paint_layers",
    pattern : "locked:Layer/*",
    roles   : ["toggle"],
    members : "doc.layers",
    selector: "[data-toggle=locked]",
    note: "a click sets doc.layers[id].locked through app.prop_set, since LayerList sets useDataPathUndo (layer_list.ts:68, 221)",
  },
  {
    scope   : "paint_layers",
    pattern : "name:Layer/*",
    roles   : ["rename"],
    members : "doc.layers",
    selector: "[data-name]",
    note: "a double-click opens a text input over the name, which writes doc.layers[id].name (layer_list.ts:280-300)",
  },
];

/** Controls of the Layers list the language cannot describe. */
const undescribed: Declarations["undescribed"] = [
  {
    scope   : "paint_layers",
    name    : "disclosure:Layer/*",
    selector: "[data-toggle=open]",
    why: "only a vector layer with shapes has one (layer_list.ts:236), and a family cannot narrow its members to those",
  },
  {
    scope   : "paint_layers",
    name    : "item:Shape/*",
    selector: "[data-shape-id]",
    why: "only a shape of a vector layer whose rows are open has a row (layer_list.ts:114), and a family cannot narrow its members to those; a click runs shape.select built as an object, SET or with Shift TOGGLE (layer_list.ts:154-156)",
  },
];

/** The keys the canvas's own `on_keydown` takes. */
const handlers: Declarations["handlers"] = [
  {
    scope: "paint_canvas",
    keys : ["Space"],
    note: "canvas_editor.ts on_keydown: Space held turns a left press into a pan; a window keyup listener hears its release",
  },
];

/** A control whose datapath does not name what it writes. */
const controlWrites: Declarations["controlWrites"] = [
  {
    node  : "paint_properties/list:tools.brushes",
    writes: ["tools.activeBrush"],
    note: "the brush list box writes its active row through the list's setActive, which sets tools.activeBrush (toolsettings.ts:132-136)",
  },
];

/** Terms read through a selecting term. */
const views: Declarations["views"] = [
  {
    through: "tools.activeBrush",
    views  : ["tools.brush."],
    note: "tools.brush is the brush tools.activeBrush names (toolsettings.ts:84-86, 116-117); when tools.activeBrush is unset or names a missing brush it falls back to the first brush, which only a loaded file reaches",
  },
];

/** Data API paths the model leaves out, since another term or no single instance decides them. */
const notModelled: Declarations["notModelled"] = [
  {
    path: "doc.selectionCount",
    why : "derived, not modelled: the size of doc.selection (document.ts:202-205)",
  },
  {
    path: "tools.brush.id",
    why: "derived, not modelled: the id of the brush tools.activeBrush names, or of the first brush (toolsettings.ts:84-86)",
  },
  {
    path: "canvas.",
    why: "the active canvas editor's own view state (context.ts canvas). It has one value per canvas, and the model has no instances yet; with two canvases it changes when the pointer moves to the other, with no write. With the only canvas closed, canvases is empty and canvas still reads the closed editor, a fault in the app. Each canvas's values are in stateExtras",
  },
];

/** Ties between terms the predicate language cannot write. */
const untoldTies: Declarations["untoldTies"] = [
  {
    terms: ["toolstack.cur", "toolstack.length"],
    why  : "toolstack.cur < toolstack.length, which needs an ordering the language does not have",
  },
  {
    terms: ["tools.activeBrush", "tools.brushes", "tools.brush.name"],
    why: "each field of tools.brush equals that field of the brush tools.activeBrush names (toolsettings.ts:84-86), which is keyed state",
  },
  {
    terms: ["doc.shapes", "doc.layers"],
    why  : "doc.shapes holds the shapes of the vector layers in doc.layers, which is keyed state",
  },
  {
    terms: ["doc.selection", "doc.activeLayer"],
    why: "the selected shapes are all on the active layer (document.ts:170-186 repairs a file that breaks it), which is keyed state",
  },
];

/** Tools whose exec starts work it does not await. */
const finishesLater: Declarations["finishesLater"] = [
  {
    tool: "app.undo",
    why: "queues toolstack.undo() behind the toolstack's lock and does not await it (app_ops.ts:345-346, toolstack.ts:190)",
  },
  {
    tool: "app.redo",
    why: "queues toolstack.redo() behind the toolstack's lock and does not await it (app_ops.ts:372, toolstack.ts:190)",
  },
  {
    tool: "app.save",
    why : "starts saveAppFile and does not await it (app_ops.ts:246-249)",
  },
  {
    tool: "app.save_as",
    why : "starts saveAppFile and does not await it (app_ops.ts:271-273)",
  },
  {
    tool: "app.open",
    why : "starts openAppFile and does not await it (app_ops.ts:292)",
  },
];

/** The facts that tie the id terms to their lists, checked in every driven state. */
function invariants(model: ReadonlyMap<string, Term>): InvariantDecl[] {
  const term = (path: string) => model.get(path)!;
  return [
    {
      id   : "active-layer-is-a-layer",
      holds: or(
        and(isEmpty(term("doc.activeLayer")), isEmpty(term("doc.layers"))),
        memberOf(term("doc.activeLayer"), term("doc.layers"))
      ),
      why: "the active layer is a layer of the document, and none only when it has no layers: the last layer cannot be deleted (layer_ops.ts:95) and a loaded file is repaired (document.ts:178-180)",
    },
    {
      id   : "active-shape-is-selected",
      holds: or(
        isEmpty(term("doc.activeShape")),
        memberOf(term("doc.activeShape"), term("doc.selection"))
      ),
      why  : "setSelection takes the active shape with the selection (document.ts:186)",
    },
    {
      id   : "selection-is-of-shapes",
      holds: within(term("doc.selection"), term("doc.shapes")),
      why  : "only shapes of the document are selected",
    },
    {
      id   : "active-brush-is-a-brush",
      holds: memberOf(term("tools.activeBrush"), term("tools.brushes")),
      why: "every brush op sets it to a brush (brush_ops.ts:82, 116); a loaded file is not repaired, so a file naming a missing brush breaks it (toolsettings.ts:84-86 falls back), a fault in the app",
    },
  ];
}

/** When the controls that some states do not build are present. */
function presenceConditions(model: ReadonlyMap<string, Term>): PresenceDecl[] {
  const mode = model.get("tools.mode")!;
  const shape = model.get("doc.activeShape")!;
  return [
    {
      nodes: [
        "paint_properties/list:tools.brushes",
        "paint_properties/cmd:brush.add()",
        "paint_properties/cmd:brush.delete()",
        ...["name", "type", "radius", "spacing", "strength", "color", "falloff"].map(
          (field) => `paint_properties/prop:tools.brush.${field}`
        ),
      ],
      when : eq(mode, "PAINT"),
      why: "the Tool tab is built by the active mode, and rebuilt when it changes (properties_editor.ts:65-68)",
    },
    {
      nodes: [
        ...["SELECT", "RECT", "ELLIPSE", "LINE"].map(
          (tool) => `paint_canvas/prop:tools.shapeTool[${tool}]`
        ),
        ...["useFill", "fill", "useStroke", "stroke", "strokeWidth"].map(
          (field) => `paint_properties/prop:tools.${field}`
        ),
      ],
      when : eq(mode, "SHAPE"),
      why: "the shape mode builds the shape tools in the canvas header and the New Shape panel (shape_mode.ts:136-142)",
    },
    {
      nodes: [
        ...["x1", "y1", "x2", "y2", "useFill", "fill", "useStroke", "stroke", "strokeWidth"].map(
          (field) => `paint_properties/prop:doc.shapes[n].${field}`
        ),
        "paint_properties/cmd:shape.order(dir=1)",
        "paint_properties/cmd:shape.order(dir=-1)",
      ],
      when : and(eq(mode, "SHAPE"), nonEmpty(shape)),
      why: "the Shape panel shows while a shape is active, and is hidden while none is (shape_mode.ts:164-172)",
    },
  ];
}

/** Why each registered tool that no route the adapter reads names is there. */
const toolSorts: Declarations["toolSorts"] = [
  ...["paint.stroke", "view.pan", "shape.create", "shape.pick_drag", "shape.box_select"].map(
    (tool) => ({
      tool,
      sort: "gesture" as const,
      why : "a press on the canvas starts it (canvas_editor.ts onViewPointerDown, runTool)",
    })
  ),
  {
    tool: "shape.add",
    sort: "gesture",
    why : "shape.create commits its shape by running it (shape_gestures.ts:91, shape_ops.ts:107)",
  },
  {
    tool: "layer.set_active",
    sort: "raw handler",
    why: "a click on the row of a layer that is not active runs it (layer_list.ts:355-359); the row family has no command in the model, since a click on the active row runs nothing",
  },
  {
    tool: "shape.select",
    sort: "raw handler",
    why: "a click on a shape row of the Layers list runs it (layer_list.ts:156), and a click on the canvas commits one (shape_gestures.ts:241)",
  },
  {
    tool: "app.prop_set",
    sort: "run by bound widgets",
    why: "every widget on an undoable property writes through it, and so do the Layers list's toggles and rename",
  },
  ...[
    "curve1d.bspline_add_point",
    "curve1d.bspline_delete_point",
    "curve1d.bspline_load_template",
    "curve1d.bspline_select_point",
    "curve1d.reset_bspline",
    "curve1d.transform_bspline",
  ].map((tool) => ({
    tool,
    sort: "run by bound widgets" as const,
    why : "the curve widget bound to tools.brush.falloff runs it (curve1d_bspline.ts:1789-1980)",
  })),
  ...[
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
    "nodeview.box_select",
    "nodeview.link_drag",
    "nodeview.translate_node",
    "panzoom.pan",
    "richtext.edit",
    "listbox.set_active",
  ].map((tool) => ({
    tool,
    sort: "library only" as const,
    why : "path.ux registers it, and no editor of the paint app runs it",
  })),
];

/** The mode keymaps are returned only while their mode is on (canvas_editor.ts:225-235, layers_editor.ts:73-79). */
function keymapConditions(model: ReadonlyMap<string, Term>): Record<string, Pred> {
  const mode = model.get("tools.mode");
  return mode === undefined
    ? {}
    : { "toolmode.paint": eq(mode, "PAINT"), "toolmode.shape": eq(mode, "SHAPE") };
}

/** Everything the paint app's model needs written by hand at step 4.2. */
export const paintDeclarations: Declarations = {
  kinds,
  terms,
  families,
  undescribed,
  handlers,
  controlWrites,
  views,
  toolSorts,
  keymapConditions,
  presenceConditions,
  conditionTerms: { keymap: ["tools.mode"], presence: ["tools.mode", "doc.activeShape"] },
  invariants,
  notModelled,
  untoldTies,
  finishesLater,
};
