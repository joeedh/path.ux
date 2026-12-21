import { rulesFor, type RuleSet } from "../../scripts/uxmodel/check";
import {
  DeclaredWrites,
  QuietRefusal,
  RestoringRows,
  slotRestored,
} from "../../scripts/uxmodel/library";
import { DESKTOP } from "../../scripts/uxmodel/machine";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { type Model, type Rule, type Waiver } from "../../scripts/uxmodel/model";
import { eq } from "../../scripts/uxmodel/predicate";
import {
  blurHidesColor,
  boundKeysHeld,
  distinctNames,
  hotkeyText,
  missingState,
  newBrushCopiesActive,
  refusalText,
  removalsUndoable,
  selectionSteps,
  brushSettingsUndoAlike,
  typedValueSteps,
  termOf,
  tooltipNamesHotkey,
  type ControlTexts,
} from "./uxmodel_rules_custom";

// The paint app's desktop rule set: the rules of step 4.4 (the house rules and the rules of the
// Selection claims), the library's trace rules, and the rules written from the UX review. Every
// rule carries its reason; the review's custom rules are in uxmodel_rules_custom.ts

/** The finding of the UX review that each rule written from it states. */
export const FROM_REVIEW: Readonly<Record<string, readonly string[]>> = {
  "house.controls-follow-commands"    : ["U1", "U2"],
  "paint.shape-commands-in-menus"     : ["U6"],
  "paint.tool-keys-over-properties"   : ["U9"],
  "paint.tool-keys-over-menu-bar"     : ["U9"],
  "paint.canvas-keys-over-layers"     : ["U11"],
  "paint.refusal-clears"              : ["U12"],
  "paint.paint-mode-hides-shape-edits": ["U21"],
  "paint.new-keeps-unsaved-work"      : ["U38"],
  "paint.target-size"                 : ["U43"],
  "paint.new-brush-copies-the-active" : ["U46"],
  "paint.distinct-names"              : ["U3", "U4"],
  "paint.hotkey-text"                 : ["U4", "U5"],
  "paint.tooltip-names-hotkey"        : ["U7"],
  "paint.refusal-text"                : ["U14"],
  "paint.typed-value-steps"           : ["U25"],
  "paint.brush-settings-undo-alike"   : ["U27"],
  "paint.selection-steps"             : ["U24"],
  "paint.removals-undoable"           : ["U28"],
  "paint.bound-keys-held"             : ["U10"],
  "paint.blur-hides-color"            : ["U32"],
};

/** The commands a key over the canvas runs to choose a mode, a shape tool or the brush's size. */
const TOOL_KEYS = [
  "toolmode.set(mode='PAINT')",
  "toolmode.set(mode='SHAPE')",
  "toolmode.set_shape_tool(tool='SELECT')",
  "toolmode.set_shape_tool(tool='RECT')",
  "toolmode.set_shape_tool(tool='ELLIPSE')",
  "toolmode.set_shape_tool(tool='LINE')",
  "brush.step_radius(dir=-1)",
  "brush.step_radius(dir=1)",
];

/** The commands of the canvas's own keymap. */
const CANVAS_KEYS = [
  "view.zoom(dir=1)",
  "view.zoom(dir=-1)",
  "view.fit()",
  "view.actual_size()",
  "toolmode.set(mode='PAINT')",
  "toolmode.set(mode='SHAPE')",
];

/** The commands that act on the selected shapes as a whole. */
const SHAPE_EDITS = [
  "shape.cut()",
  "shape.copy()",
  "shape.paste()",
  "shape.duplicate()",
  "shape.delete()",
  "shape.select_all()",
  "shape.select_none()",
  "shape.order(dir=1)",
  "shape.order(dir=-1)",
];

/** The rules written from the review that the rule kinds state. */
function reviewRules(model: Model): Rule[] {
  const mode = termOf(model, "tools.mode");
  const unsaved = model.terms.get("doc.unsaved");
  const newKeeps = "File > New with unsaved work keeps the document until the user agrees";
  const newWhy =
    "New that throws away unsaved work at once loses work to one click. Keeping every term also fails an app that asks and is told yes, unless the reset the user agrees to is a command of its own.";
  return [
    {
      kind    : "route",
      id      : "paint.shape-commands-in-menus",
      why     : "A user who looks in the menus for what a panel button does should find it there.",
      commands: { ids: SHAPE_EDITS },
      anyOf   : ["menu"],
    },
    {
      kind    : "route",
      id      : "paint.tool-keys-over-properties",
      why: "The pointer rests on Properties after any change of a value there, and a tool key should still work.",
      commands: { ids: TOOL_KEYS },
      anyOf   : ["hotkey"],
      scope   : "paint_properties",
    },
    {
      kind    : "route",
      id      : "paint.tool-keys-over-menu-bar",
      why     : "A tool key should not stop working because the pointer passed over the menu bar.",
      commands: { ids: TOOL_KEYS },
      anyOf   : ["hotkey"],
      scope   : "menu",
    },
    {
      kind    : "route",
      id      : "paint.canvas-keys-over-layers",
      why: "Over Layers some canvas keys work and others do not, which is no rule a user can learn. The rule chose that the canvas keys work there; making R and S stop there too would be a learnable rule as well, and would still fail it.",
      commands: { ids: CANVAS_KEYS },
      anyOf   : ["hotkey"],
      scope   : "paint_layers",
    },
    {
      kind   : "trace",
      id     : "paint.refusal-clears",
      why: "A refusal left in the status line after a command runs describes a state that has gone. The rule chose that a command that runs clears it; a refusal tied to the moment it happened, which the review also allows, would still fail it.",
      at     : { ran: true },
      ensures: eq(termOf(model, "lastRefusal"), ""),
    },
    ...[
      "shape.cut()",
      "shape.copy()",
      "shape.duplicate()",
      "shape.delete()",
      "shape.select_all()",
      "shape.order(dir=1)",
      "shape.order(dir=-1)",
    ].map((command): Rule => ({
      kind: "enabled",
      id  : `paint.paint-mode-hides-shape-edits:${command}`,
      why: "In paint mode the canvas shows no selection, so a command on the selection acts on something unseen. The rule chose that the command is refused there; showing the selection in paint mode would still fail it. It is decided against the declared requires, so a fix changes canRun and the declaration together, and conformance reports either changed alone.",
      command,
      when  : eq(mode, "PAINT"),
      expect: false,
    })),
    unsaved === undefined
      ? missingState("paint.new-keeps-unsaved-work", newWhy, "doc.unsaved", newKeeps)
      : {
          kind : "trace",
          id   : "paint.new-keeps-unsaved-work",
          why  : newWhy,
          at   : { command: "paint.new()", before: eq(unsaved, true) },
          keeps: { all: true, except: [termOf(model, "lastRefusal")] },
        },
    {
      kind: "min-target",
      id  : "paint.target-size",
      why: "24 CSS pixels is the smallest target WCAG 2.2 accepts (2.5.8); the house rule's 20 lets a cramped button by.",
      min : 24,
    },
  ];
}

/**
 * D2: the library's `trace.quiet-press`, narrowed. A press that leaves its machine in the start
 * state, refused or done at once, changes nothing but the refusal it shows. A press that starts a
 * gesture may change what its command declares, since the machine's restoring row can call the
 * gesture off and `trace.restoring-rows` holds that row to putting everything back.
 */
export function quietPress(model: Model): Rule[] {
  return [
    {
      kind : "trace",
      id   : "paint.quiet-press.start",
      why: "A press that starts nothing has nothing to call off, so it may only show why it was refused.",
      at   : { step: { on: "press", to: "start" } },
      keeps: { all: true, except: [termOf(model, "lastRefusal")] },
    },
    {
      kind : "trace",
      id   : "paint.quiet-press.away",
      why: "A press that starts a gesture may change what its command declares, and Escape takes it back.",
      at   : { step: { on: "press", to: "away" } },
      keeps: { all: true, exceptWrites: true },
    },
  ];
}

/** The library's rules over a trace, with `quiet-press` narrowed (D2), and the slots each mode keeps. */
function traceRules(model: Model): Rule[] {
  const mode = termOf(model, "tools.mode");
  return [
    ...quietPress(model),
    RestoringRows,
    DeclaredWrites,
    QuietRefusal,
    {
      ...slotRestored(
        "paint.brush-kept-by-paint-mode",
        mode,
        "PAINT",
        termOf(model, "tools.activeBrush"),
        true
      ),
      why: "The review found the brush kept across a mode switch; this holds the app to it.",
    },
    {
      ...slotRestored(
        "paint.tool-kept-by-shape-mode",
        mode,
        "SHAPE",
        termOf(model, "tools.shapeTool"),
        true
      ),
      why: "The review found the shape tool kept across a mode switch; this holds the app to it.",
    },
  ];
}

const BOTH_SHELLS = ["desktop", "touch"];
const BY_SELECTOR =
  "The canvas header's mode and tool buttons on the desktop, and the tool picker on touch, write the term this command writes, so the effect has a button route. The hotkey and the tool tile's marking menu run the command for the same change.";
const BY_GESTURE =
  "A canvas gesture is this command's route in both shells: it acts where the mouse or the finger pressed, which no menu row or button can say.";

/**
 * The commands `house.every-command-is-visible` excuses, each with its reason. The checker reads
 * waivers off the model, so `waiveRoutes` puts them there as the schema is read (uxmodel_run.ts).
 * One judged for both shells names the control in each (O7 of stage 7). The nudges' four are the
 * desktop's alone, since More gives each nudge a button on touch.
 */
export const ROUTE_WAIVERS: readonly Waiver[] = [
  ...["toolmode.set(mode='PAINT')", "toolmode.set(mode='SHAPE')"].map((subject) => ({
    subject,
    why     : BY_SELECTOR,
    profiles: BOTH_SHELLS,
  })),
  ...["SELECT", "RECT", "ELLIPSE", "LINE"].map((tool) => ({
    subject : `toolmode.set_shape_tool(tool='${tool}')`,
    why     : BY_SELECTOR,
    profiles: BOTH_SHELLS,
  })),
  ...["brush.step_radius(dir=-1)", "brush.step_radius(dir=1)"].map((subject) => ({
    subject,
    why: "The brush's radius slider sets the same value, in Properties on the desktop and in the context row on touch. The bracket keys step it without looking away from the canvas.",
    profiles: BOTH_SHELLS,
  })),
  ...["dx=-1", "dx=1", "dy=-1", "dy=1"].map((step) => ({
    subject: `shape.translate(${step})`,
    why: "A drag on the canvas and the shape's position fields move a shape too; the arrow keys nudge it by one.",
  })),
  ...["paint.stroke", "shape.add", "shape.select", "shape.translate"].map((subject) => ({
    subject,
    why     : BY_GESTURE,
    profiles: BOTH_SHELLS,
  })),
].map((waiver) => ({ rule: "house.every-command-is-visible", ...waiver }));

/**
 * The screen keymap's inert entries for the canvas's own keys, which `house.no-dead-bindings`
 * finds hidden over the canvas and Layers. They are there for the other areas (F7).
 */
export const KEY_WAIVERS: readonly Waiver[] = ["paint_canvas", "paint_layers"].flatMap((scope) =>
  ["-", "=", "Home", "Key1"].map((chord) => ({
    rule   : "house.no-dead-bindings",
    subject: `${scope}: ${chord}`,
    why: "An inert entry on the screen keymap, so that the key never reaches the browser over Properties or the menu bar; over the canvas and Layers the canvas's keymap takes it first.",
  }))
);

/** Puts the rule set's waivers on a model read from the paint app. */
export function waiveRoutes(model: Model): void {
  for (const waiver of [...ROUTE_WAIVERS, ...KEY_WAIVERS]) {
    model.waive(waiver);
  }
}

/**
 * The paint app's desktop rule set over a model, read from JSON or not, and the text its controls
 * showed. The house rules, the claims' rules and the model's guarantees come from `rulesFor`.
 */
export function paintDesktopRules(model: Model, text: ControlTexts): RuleSet {
  const base = rulesFor(model, "paint desktop", houseRules);
  return {
    ...base,
    profile: DESKTOP,
    rules: [
      ...base.rules,
      ...traceRules(model),
      ...reviewRules(model),
      distinctNames(text),
      hotkeyText(text),
      tooltipNamesHotkey(text),
      refusalText(model),
      selectionSteps(model),
      typedValueSteps(model),
      brushSettingsUndoAlike(model),
      removalsUndoable,
      newBrushCopiesActive(model),
      boundKeysHeld(model),
      blurHidesColor(model),
    ],
  };
}
