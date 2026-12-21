import { type Declarations, type PathPreds, type PresenceDecl } from "path.ux/uxadapter";

import { ToolPaths } from "../core/toolpaths";
import { brushFieldWrites, paintDeclarations } from "./declarations";

// what the adapter cannot read from the touch shell. The app's terms, commands and machines are
// the desktop's, so only what the shell draws differs here

const TOP = "paint_phone_top_bar";
const MAIN = "paint_phone_main_bar";
const CONTEXT = "paint_phone_context_row";
const PICKER = "paint_phone_picker";
const MORE = "paint_phone_shape_more";
const COMMANDS = "paint_phone_commands";
const QUESTION = "paint_phone_question";
const ADD = "paint_phone_layer_add";
const LAYER = "paint_phone_layer_more";

/** The bars, which are always in reach, and the sheets and popups they open. */
const shell: Declarations["shell"] = {
  // a tile passes a press on its word or its padding to its button (tile.ts phoneTile), and a
  // choice of the picker does the same (tool_picker.ts)
  pressedThrough: "[data-tile], [data-tool-tile], [data-layer-tile], [data-choice]",
  areas: [
    {
      scope: TOP,
      kind : "header",
      why  : "the bar along the top edge is on screen in every state (phone_layout.ts)",
    },
    {
      scope: MAIN,
      kind : "header",
      why  : "the bar along the bottom edge is on screen in every state (phone_layout.ts)",
    },
    {
      scope : "paint_properties",
      kind  : "popup",
      parent: MAIN,
      frame : true,
      why: "the desktop's Properties editor in a sheet that its tile in the main bar opens (sheets.ts); the sheet's head is beside the editor",
    },
    {
      scope : "paint_layers",
      kind  : "popup",
      parent: MAIN,
      frame : true,
      why: "the desktop's Layers editor in a sheet that its tile in the main bar opens (sheets.ts); the sheet's head and the layer bar are beside the editor",
    },
  ],
  parts: [
    {
      scope   : CONTEXT,
      title   : "Context Row",
      kind    : "header",
      selector: "[data-context-row]",
      why: "the row over the main bar's tiles, which the active mode or the selected shapes fill (main_bar.ts); it is a scope of its own so that each row's controls are counted apart",
    },
    {
      scope   : PICKER,
      title   : "Tool Picker",
      kind    : "popup",
      selector: "[data-tool-picker]",
      parent  : MAIN,
      why     : "the popup the tool tile opens over the main bar (tool_picker.ts)",
    },
    {
      scope   : MORE,
      title   : "Shape Commands",
      kind    : "popup",
      selector: "[data-shape-more]",
      parent  : CONTEXT,
      why     : "the popup that More in the context row opens (shape_actions.ts openMore)",
    },
    {
      scope   : COMMANDS,
      title   : "Commands",
      kind    : "popup",
      selector: "[data-commands]",
      parent  : TOP,
      why: "every command of the desktop's menu bar, in one list (command_list.ts openCommands)",
    },
    {
      scope   : QUESTION,
      title   : "Unsaved Changes",
      kind    : "popup",
      selector: "[data-question]",
      parent  : COMMANDS,
      openedBy: [`${COMMANDS}/cmd:${ToolPaths.NEW}`, `${COMMANDS}/cmd:${ToolPaths.OPEN}`],
      why     : "New and Open ask before they discard unsaved changes (touch_question.ts)",
    },
    {
      scope   : ADD,
      title   : "Add Layer",
      kind    : "popup",
      selector: `[data-phone-menu=${ADD}]`,
      parent  : "paint_layers",
      why     : "the menu that Add in the Layers sheet's bar opens (sheets.ts _menuTile)",
    },
    {
      scope   : LAYER,
      title   : "Layer Commands",
      kind    : "popup",
      selector: `[data-phone-menu=${LAYER}]`,
      parent  : "paint_layers",
      why     : "the menu that More in the Layers sheet's bar opens (sheets.ts _menuTile)",
    },
  ],
};

/** The shape fields a new shape is drawn with, as the context row binds them. */
const NEW_SHAPE = ["useFill", "fill", "useStroke", "stroke", "strokeWidth"];

/** The controls that open a sheet or close it. */
const SHEET_CONTROLS = [
  `${MAIN}/opens:paint_properties`,
  `${MAIN}/opens:paint_layers`,
  `${MORE}/opens:paint_properties`,
  "paint_properties/closes:paint_properties",
  "paint_layers/closes:paint_layers",
];

/** When the controls of the bars and of the picker are present. */
function presenceConditions(p: PathPreds): PresenceDecl[] {
  // the header strips of the desktop's canvas are not built, as the picker holds what they do
  const shared = paintDeclarations.presenceConditions!(p)
    .map((entry) => ({
      ...entry,
      nodes: entry.nodes.filter(
        (node) => !node.startsWith("paint_canvas/") && !node.endsWith(".color")
      ),
    }))
    .filter((entry) => entry.nodes.length > 0);
  const selecting = p.and(p.eq("tools.mode", "SHAPE"), p.nonEmpty("doc.selection"));
  return [
    ...shared,
    {
      nodes: ["radius", "strength"].map((field) => `${CONTEXT}/prop:tools.brushes[n].${field}`),
      when : p.eq("tools.mode", "PAINT"),
      why  : "paint mode fills the context row with the active brush's fields (paint_mode.ts)",
    },
    {
      nodes: [CONTEXT, "paint_properties"].map((scope) => `${scope}/prop:tools.brushes[n].color`),
      when : p.and(p.eq("tools.mode", "PAINT"), p.not(p.eq("tools.brush.type", "BLUR"))),
      why  : "a blur brush uses no colour, so a phone shows it no Color (paint_mode.ts)",
    },
    {
      nodes: NEW_SHAPE.map((field) => `${CONTEXT}/prop:tools.${field}`),
      when : p.and(p.eq("tools.mode", "SHAPE"), p.isEmpty("doc.selection")),
      why: "shape mode fills the context row with the next shape's fields until a shape is selected (shape_mode.ts, main_bar.ts _showActions)",
    },
    {
      nodes: [
        ...[
          ToolPaths.SHAPE_DUPLICATE,
          ToolPaths.SHAPE_RAISE,
          ToolPaths.SHAPE_LOWER,
          ToolPaths.SHAPE_DELETE,
        ].map((path) => `${CONTEXT}/cmd:${path}`),
        `${CONTEXT}/opens:${MORE}`,
      ],
      when : selecting,
      why  : "the action bar takes the row's place while shapes are selected (shape_actions.ts)",
    },
    {
      nodes: [`${PICKER}/list:tools.brushes`],
      when : p.eq("tools.mode", "PAINT"),
      why  : "the picker's lower part lists the brushes in paint mode (tool_picker.ts buildBody)",
    },
    {
      nodes: [0, 1, 2, 3].map((tool) => `${PICKER}/prop:tools.shapeTool == ${tool}`),
      when : p.eq("tools.mode", "SHAPE"),
      why: "the picker's lower part holds the shape tools in shape mode (tool_picker.ts buildBody)",
    },
  ];
}

/** Everything the paint app's model needs written by hand while the touch shell runs. */
export const phoneDeclarations: Declarations = {
  ...paintDeclarations,
  shell,
  presenceConditions,
  conditionTerms: {
    ...paintDeclarations.conditionTerms!,
    presence: [...paintDeclarations.conditionTerms!.presence!, "doc.selection", "tools.brush.type"],
  },
  controlWrites: [
    ...paintDeclarations.controlWrites!,
    ...SHEET_CONTROLS.map((node) => ({
      node,
      writes      : [],
      consequences: ["phone.sheet"],
      note        : "opens or closes a sheet, whose name phone.sheet reads (sheets.ts)",
    })),
    ...brushFieldWrites(CONTEXT, ["radius", "strength", "color"]),
    {
      node  : `${PICKER}/list:tools.brushes`,
      writes: ["tools.activeBrush"],
      note: "the brush list box writes its active row through the list's setActive, which sets tools.activeBrush (toolsettings.ts:132-136)",
    },
  ],
};

/** The declarations for the shell that runs: the touch shell or the desktop's. */
export function paintDeclarationsFor(touch: boolean): Declarations {
  return touch ? phoneDeclarations : paintDeclarations;
}
