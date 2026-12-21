import {
  Selection,
  type Availability,
  type Declarations,
  type InvariantDecl,
  type PathPreds,
  type Pred,
  type PresenceDecl,
} from "path.ux/uxadapter";

import { paintOps } from "../ops/index";
import { UNDO_STACK, VIEW } from "../ops/written";
import { gestureAvailability, gestureDeclarations } from "./machines";

// what the adapter cannot read from the app, written by hand and checked against every driven
// state; each op's precondition is in its own file, beside its canRun

/** Layers, shapes and brushes, with the lists whose members they are. */
const kinds: Declarations["kinds"] = [
  { name: "Layer", lists: ["doc.layers"], struct: "paint.Layer" },
  { name: "RasterLayer", parent: "Layer", struct: "paint.RasterLayer" },
  { name: "VectorLayer", parent: "Layer", struct: "paint.VectorLayer" },
  { name: "Shape", lists: ["doc.shapes", "activeLayer.shapes"], struct: "paint.Shape" },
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
    shape: "optional",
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
    why : "the index of the last step done, and -1 when there is none (context.ts:147)",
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
    scope          : "paint_layers",
    pattern        : "item:Layer/*",
    roles          : ["list-row"],
    members        : "doc.layers",
    command        : "layer.set_active",
    memberArg      : "id",
    selector       : "[data-layer-id]",
    memberAttribute: "data-layer-id",
    note: "a click on the row of a layer that is not active runs layer.set_active(id=<the row's layer>) (layer_list.ts:240, 359)",
    requiresLater:
      "a click on the row of the layer already active runs nothing (layer_list.ts:355), so with one layer no row press runs it",
  },
  {
    scope          : "paint_layers",
    pattern        : "visible:Layer/*",
    roles          : ["toggle"],
    members        : "doc.layers",
    selector       : "[data-toggle=visible]",
    memberAttribute: "data-layer-id",
    note: "a click sets doc.layers[id].visible through app.prop_set, since LayerList sets useDataPathUndo (layer_list.ts:68, 211)",
  },
  {
    scope          : "paint_layers",
    pattern        : "locked:Layer/*",
    roles          : ["toggle"],
    members        : "doc.layers",
    selector       : "[data-toggle=locked]",
    memberAttribute: "data-layer-id",
    note: "a click sets doc.layers[id].locked through app.prop_set, since LayerList sets useDataPathUndo (layer_list.ts:68, 221)",
  },
  {
    scope          : "paint_layers",
    pattern        : "name:Layer/*",
    roles          : ["rename"],
    members        : "doc.layers",
    selector       : "[data-layer-id]",
    memberAttribute: "data-layer-id",
    note: "a double-click on the row, but for its buttons, opens a text input over the name, which writes doc.layers[id].name (layer_list.ts:243, 303-350)",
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
  ...brushFieldWrites(),
];

/**
 * The brush's fields, bound by id to the active brush (paint_mode.ts buildBrushFields). Each sets
 * its own field, and with "Undo brush changes" on the write is an undo step, so the undo stack
 * moves with it. The colour and the falloff have no term of their own, only their text. `scope`
 * is where the controls are, and `fields` the ones built there, or every one.
 */
export function brushFieldWrites(
  scope = "paint_properties",
  fields?: readonly string[]
): NonNullable<Declarations["controlWrites"]> {
  const node = (field: string) => `${scope}/prop:tools.brushes[n].${field}`;
  const own = (field: string, consequences: string[] = []) => ({
    node        : node(field),
    writes      : [`tools.brush.${field}`],
    consequences: [...consequences, ...UNDO_STACK],
    note: `the field writes tools.brushes[id].${field} of the active brush, which is tools.brush.${field}; the switch makes it a step`,
  });
  const text = (field: string, consequences: string[] = [], why = "") => ({
    node        : node(field),
    writes      : [],
    consequences: [`tools.brush.${field}Text`, ...consequences, ...UNDO_STACK],
    note: `the widget writes tools.brushes[id].${field}, which has no term; tools.brush.${field}Text shows it, and the switch makes the write a step${why}`,
  });
  const all = [
    own("name"),
    own("type"),
    own("radius", ["brushAtLargest", "brushAtSmallest"]),
    own("spacing"),
    own("strength"),
    text("color"),
    // the curve editor runs the library's curve tools within the press, and every attempt clears
    // the refusal the status line shows
    text("falloff", ["lastRefusal"], "; its press runs curve tools, which clear lastRefusal"),
  ];
  return fields === undefined
    ? all
    : all.filter((entry) => fields.some((field) => entry.node === node(field)));
}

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
    why: "the view state of the canvas in use (context.ts canvas: the canvas last pressed, wheeled or keyed over, while its area shows it), which each canvas instance holds as canvases[n]; with two canvases it changes at a press on the other, with no write. With the canvas in use closed or hidden it falls back to the editor the library counts as current, and with the only canvas closed it still reads the closed editor, a fault in the app",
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
    terms: ["activeLayer.shapes", "doc.activeLayer", "doc.layers"],
    why: "activeLayer.shapes holds the shapes of the layer doc.activeLayer names, which is keyed state; the invariant selection-on-active-layer reads it instead of doc.activeLayer",
  },
  {
    terms: [
      "activeLayer.isVector",
      "activeLayer.visible",
      "activeLayer.locked",
      "activeLayer.isTop",
      "activeLayer.isBottom",
      "doc.activeLayer",
      "doc.layers",
    ],
    why: "each is a field or the place of the layer doc.activeLayer names (context.ts ActiveLayerFacts), which is keyed state and an ordering",
  },
  {
    terms: ["activeLayer.selectionAtTop", "activeLayer.selectionAtBottom", "doc.selection"],
    why: "each says whether shape.order can move a selected shape past an unselected one in the active layer's order (shape_ops.ts steppedOrder), which needs an ordering",
  },
  {
    terms: ["brushAtLargest", "brushAtSmallest", "tools.brush.radius"],
    why: "brushAtLargest is tools.brush.radius >= 256 and brushAtSmallest is tools.brush.radius <= 1 (brush_ops.ts:16-17), which needs an ordering",
  },
  {
    terms: ["toolstack.canUndo", "toolstack.canRedo", "toolstack.cur", "toolstack.length"],
    why: "canRedo is toolstack.cur + 1 < toolstack.length, and canUndo also reads the undo flags of the step at toolstack.cur (app_ops.ts:318-329), which needs arithmetic and keyed state",
  },
];

/** Tools whose exec starts work it does not await. */
const finishesLater: Declarations["finishesLater"] = [
  {
    tool: "app.undo",
    why: "queues toolstack.undo() behind the toolstack's lock and does not await it (app_ops.ts:361-362, toolstack.ts:190)",
  },
  {
    tool: "app.redo",
    why: "queues toolstack.redo() behind the toolstack's lock and does not await it (app_ops.ts:388, toolstack.ts:190)",
  },
  {
    tool: "app.save",
    why: "starts saveAppFile and does not await it (app_ops.ts:262-265); its write clears doc.unsaved through fileSaved if nothing changed since it serialized (appstate.ts)",
  },
  {
    tool: "app.save_as",
    why: "starts saveAppFile and does not await it (app_ops.ts:287-289); its write clears doc.unsaved through fileSaved if nothing changed since it serialized (appstate.ts)",
  },
  {
    tool: "app.open",
    why: "starts openAppFile and does not await it (app_ops.ts:308); a press on a canvas is dropped while its file is read and loaded (fileLoading)",
  },
  ...["paint.new", "paint.open", "paint.discard_and_new", "paint.discard_and_open"].map((tool) => ({
    tool,
    why: "queues the library's New or Open behind the toolstack's lock and does not await it (unsaved_ops.ts queueLibrary)",
  })),
];

/**
 * The facts some code of the app reads with no test of its own, and breaks without. Each is
 * checked in every driven state; a fact that merely holds and that nothing relies on is left out.
 */
function invariants(p: PathPreds): InvariantDecl[] {
  return [
    {
      id   : "selection-on-active-layer",
      holds: p.within("doc.selection", "activeLayer.shapes"),
      why: "needsSelection tests only the active layer (shape_common.ts:57-64), and then DeleteShapesOp removes the selected ids from the active layer alone (shape_ops.ts:478-481), DuplicateShapesOp copies every selected shape into the active layer (shape_ops.ts:530-538), and CopyShapesOp copies selected shapes whatever their layer (clipboard_ops.ts:48)",
    },
    {
      id   : "has-a-brush",
      holds: p.nonEmpty("tools.brushes"),
      why: "tools.brush reads the first brush when the active one is missing (toolsettings.ts), and StrokeOp.fromBrush (stroke.ts:99) and the canvas's redraw check (canvas_editor.ts:357) read its fields with no test; a file with no brushes is given the default ones as it loads (ToolSettings.repairLoaded)",
    },
  ];
}

/**
 * When the library's own commands may run. Their `canRun` is in scripts/simple/app_ops.ts, which
 * knows nothing of the paint app's terms, so the preconditions are written here.
 */
const libraryAvailability: Record<string, Availability> = {
  "app.undo()"   : { requires: (p) => p.eq("toolstack.canUndo", true) },
  "app.redo()"   : { requires: (p) => p.eq("toolstack.canRedo", true) },
  "app.save()": {
    requires: (p) => p.eq("saveRunning", false),
    writes  : ["saveRunning"],
    outside : "the file the platform saves",
  },
  "app.save_as()": {
    requires: (p) => p.eq("saveRunning", false),
    writes  : ["saveRunning"],
    outside : "the file the platform saves",
  },
};

/** Each command's availability, from the op beside whose `canRun` it is written, and the library's. */
function availability(): Record<string, Availability> {
  const out: Record<string, Availability> = { ...libraryAvailability };
  for (const cls of paintOps) {
    // a subclass inherits its parent's table, which names the parent's commands
    if (!Object.hasOwn(cls, "availability")) {
      continue;
    }
    const own = (cls as unknown as { availability: Record<string, Availability> }).availability;
    for (const [id, entry] of Object.entries(own)) {
      if (id in out) {
        throw new Error(`two tables declare when ${id} may run`);
      }
      out[id] = entry;
    }
  }
  return out;
}

/**
 * Every command attempt clears the refusal the status line shows, so each entry that says what it
 * writes names `lastRefusal` too. Every tool that runs marks the document unsaved, except a view
 * command (`ViewOp.changesOnlyTheView`, PaintToolStack), so each entry that writes more than the
 * view names `doc.unsaved`. A view command leaves `doc.unsaved` alone by the owner's decision
 * (J70): pan, zoom and the layout are not unsaved work. An entry that does not say is left alone.
 */
function withAttemptWrites(table: Record<string, Availability>): Record<string, Availability> {
  return Object.fromEntries(
    Object.entries(table).map(([id, entry]) => {
      if (entry.writes === undefined) {
        return [id, entry];
      }
      const onlyView = entry.writes.length > 0 && entry.writes.every((w) => VIEW.includes(w));
      const added = onlyView ? ["lastRefusal"] : ["lastRefusal", "doc.unsaved"];
      return [id, { ...entry, writes: [...new Set([...entry.writes, ...added])] }];
    })
  );
}

/** The protocols the app's editors claim, written by hand. */
const claims: Declarations["claims"] = ["paint_canvas", "paint_layers"].map((scope) => ({
  protocol: Selection,
  scope,
  kind   : "Shape",
  state  : { items: "doc.selection", active: "doc.activeShape", all: "activeLayer.shapes" },
  actions: { selectAll: "shape.select_all()", selectNone: "shape.select_none()" },
  why: "the canvas and the Layers list select shapes into the one document selection (shape_gestures.ts:241, layer_list.ts:154-156); all is the active layer's shapes, which Select All selects when it may run (shape_ops.ts)",
}));

/** The protocols the app is not described as claiming, and why. */
const notClaimed: Declarations["notClaimed"] = [
  {
    protocol: "Clipboard",
    why: "its required slot holds cannot be bound: whether the clipboard has shapes is known only when PasteShapesOp.canRun's read of the system clipboard answers, later (clipboard_ops.ts, clipboard.ts readShapes), and no term holds it",
  },
  {
    protocol: "Mode",
    why: "each mode keeps its tool in a term of its own (tools.activeBrush for PAINT, tools.shapeTool for SHAPE), and the protocol has one slot for every mode; with no slot bound it brings no rule",
  },
];

/** When the controls that some states do not build are present. */
function presenceConditions(p: PathPreds): PresenceDecl[] {
  return [
    {
      nodes: [
        "paint_properties/list:tools.brushes",
        "paint_properties/cmd:brush.add()",
        "paint_properties/cmd:brush.delete()",
        ...["name", "type", "radius", "spacing", "strength", "falloff"].map(
          (field) => `paint_properties/prop:tools.brushes[n].${field}`
        ),
        "paint_properties/prop:settings.brushUndo",
      ],
      when : p.eq("tools.mode", "PAINT"),
      why: "the Tool tab is built by the active mode, and rebuilt when it changes (properties_editor.ts:65-68)",
    },
    {
      nodes: ["paint_properties/prop:tools.brushes[n].color"],
      when : p.and(p.eq("tools.mode", "PAINT"), p.not(p.eq("tools.brush.type", "BLUR"))),
      why  : "a blur brush uses no colour, so its settings show no Color (paint_mode.ts)",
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
      when : p.eq("tools.mode", "SHAPE"),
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
      when : p.and(p.eq("tools.mode", "SHAPE"), p.nonEmpty("doc.activeShape")),
      why: "the Shape panel shows while a shape is active, and is hidden while none is (shape_mode.ts:164-172)",
    },
  ];
}

/** Why each registered tool that no route the adapter reads names is there. */
// paint.stroke, shape.add, shape.select and shape.translate are routes of the canvas's machines
const toolSorts: Declarations["toolSorts"] = [
  ...["view.pan", "shape.create", "shape.pick_drag", "shape.corner_drag", "shape.box_select"].map(
    (tool) => ({
      tool,
      sort: "gesture" as const,
      why : "a press on the canvas starts it (canvas_editor.ts onViewPointerDown, runTool)",
    })
  ),
  {
    tool: "panzoom.pinch",
    sort: "gesture",
    why: "a second touch on the canvas starts it, during a gesture (ops/pinch.ts) or on its own (canvas_editor.ts onViewPointerDown); no row states it, since a row has no second pointer (D8)",
  },
  ...["numslider.ruler", "numslider.track"].map((tool) => ({
    tool,
    sort: "run by bound widgets" as const,
    why: "a drag in a number slider's floating panel on a phone runs it; its writes go through the slider",
  })),
  {
    tool: "ui.marking_menu",
    sort: "gesture",
    why: "a press on the touch shell's tool tile starts it (marking_menu.ts), and it runs a slot's command once it ends; the desktop shell, which the adapter reads, has no such tile",
  },
  {
    tool: "layer.set_active",
    sort: "raw handler",
    why: "a click on the row of a layer that is not active runs it (layer_list.ts:355-359); the row family has no command in the model, since a click on the active row runs nothing",
  },
  {
    tool: "app.prop_set",
    sort: "run by bound widgets",
    why: "every widget on an undoable property writes through it, and so do the Layers list's toggles and rename",
  },
  ...[
    "curve1d.bspline_add_point",
    "curve1d.bspline_commit",
    "curve1d.bspline_delete_point",
    "curve1d.bspline_load_template",
    "curve1d.reset_bspline",
  ].map((tool) => ({
    tool,
    sort: "run by bound widgets" as const,
    why: "the curve widget bound to the active brush's falloff runs it (curve1d_bspline.ts runTool), as an undo step only with Undo brush changes on",
  })),
  ...["curve1d.bspline_select_point", "curve1d.transform_bspline"].map((tool) => ({
    tool,
    sort: "run by bound widgets" as const,
    why: "the curve widget bound to the active brush's falloff runs it within a gesture, as no undo step; the gesture's change is one curve1d.bspline_commit (curve1d_bspline.ts)",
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
function keymapConditions(p: PathPreds): Record<string, Pred> {
  return {
    "toolmode.paint": p.eq("tools.mode", "PAINT"),
    "toolmode.shape": p.eq("tools.mode", "SHAPE"),
  };
}

/** The active mode's tool keys, which the screen keymap holds while the mode is on (screen_keys.ts). */
const screenKeysWhen = {
  "toolmode.paint": ["[", "]"],
  "toolmode.shape": ["S", "R", "E", "L"],
};

/** The keys the screen keymap takes and runs nothing for (screen_keys.ts inertKeys). */
const inertKeys = [
  {
    keymap: "screen.keymap",
    chords: [
      ...["=", "-", "Home", "Key1"],
      ...["[", "]", "S", "R", "E", "L"],
      ...["ctrl+A", "alt+A", "Delete", "ctrl+D", "ctrl+C", "ctrl+X", "ctrl+V"],
      ...["Left", "Right", "Up", "Down"],
    ],
    why: "A key the canvas, a mode or a mode's tool keys bind is taken wherever nothing else binds it, so that the browser never acts on it: Ctrl+D would add a bookmark (U10, F7).",
  },
];

/** Everything the paint app's model needs written by hand. */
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
  screenKeysWhen,
  inertKeys,
  presenceConditions,
  conditionTerms: {
    keymap  : ["tools.mode"],
    presence: ["tools.mode", "doc.activeShape", "tools.brush.type"],
  },
  invariants,
  availability: withAttemptWrites({ ...gestureAvailability(), ...availability() }),
  claims,
  notClaimed,
  notModelled,
  untoldTies,
  finishesLater,
  // the refusal reporter (paint/app.ts, setRefusalReporter) shows the reason in the status line
  refusalWrites    : ["lastRefusal"],
  controlSideWrites: {
    terms: ["doc.unsaved"],
    note: "every control that writes sets a tool setting or runs a tool, and doc.unsaved compares the settings with the file's and is set by every tool (F23)",
  },
  instances: [
    {
      scope : "paint_canvas",
      list  : "canvases",
      fields: ["zoom", "panX", "panY", "spaceDown"],
      why: "each canvas area keeps its own view and its own held Space (canvas_editor.ts defineAPI), over the one document",
    },
  ],
  ...gestureDeclarations,
};
