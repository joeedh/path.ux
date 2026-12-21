import { type RuleSet } from "../../scripts/uxmodel/check";
import { modelTerms } from "../../scripts/uxmodel/check_terms";
import { TOUCH } from "../../scripts/uxmodel/library";
import { type Profile } from "../../scripts/uxmodel/machine";
import { type CustomResult, type Model, type Rule, type Waiver } from "../../scripts/uxmodel/model";
import { eq, type Term } from "../../scripts/uxmodel/predicate";
import { toTouch, type TouchOptions, type TransformEntry } from "../../scripts/uxmodel/transform";
import { paintDesktopRules } from "./uxmodel_rules";
import {
  canvasPickSlop,
  chromeFollowsOwner,
  helpEverywhere,
  namesNotClipped,
  panelMayJoinSteps,
  pressRestoresOnCancel,
  reachedAtCentre,
  selectAllSamePlace,
  targetSpacing,
  type TouchSide,
} from "./uxmodel_rules_touch_custom";
import { type ControlTexts } from "./uxmodel_rules_custom";

// The paint app's rule set for touch: the desktop set moved by `toTouch`, then settled by hand
// where the move hands a rule to a person. The decisions are O1 to O8 of
// documentation/plans/2026-12-20-paint-stage-7-mobile-rules.md

/** A fingertip's target in CSS pixels (O1), and the most tool buttons one bar may hold (O2). */
export const TOUCH_OPTIONS: TouchOptions = { minTarget: 44, maxToolButtons: 5 };

/** A fact that the machines' guards read, which the model does not list among its own terms. */
function guardFact(model: Model, path: string): Term {
  const term = modelTerms(model).find((each) => each.path === path);
  if (term === undefined) {
    throw new Error(`no part of the model reads ${path}`);
  }
  return term;
}

/**
 * Touch input for the paint model. The library's `TOUCH` assumes a left button and no modifiers
 * through facts of its own. Paint declares `pointer.button` with other values and reads the
 * modifiers as `pointer.shift` and `pointer.space`, so the same assumptions name paint's facts.
 */
function paintTouch(model: Model): Profile {
  return {
    ...TOUCH,
    assume: [
      eq(guardFact(model, "pointer.button"), "left"),
      eq(guardFact(model, "pointer.shift"), false),
      eq(guardFact(model, "pointer.space"), false),
    ],
  };
}

/** The desktop set as `toTouch` moves it, with nothing settled, and the log of the move. */
export function paintTouchMoved(
  model: Model,
  text: ControlTexts
): { rules: RuleSet; log: TransformEntry[] } {
  const moved = toTouch(paintDesktopRules(model, text), TOUCH_OPTIONS);
  return { ...moved, rules: { ...moved.rules, name: "paint touch", profile: paintTouch(model) } };
}

/**
 * What the touch shell does another way, so that a rule's finding stands with a reason. These are
 * put on the model of the touch shell alone.
 */
export const TOUCH_WAIVERS: readonly Waiver[] = ["canvas.paint", "canvas.shape"].flatMap(
  (machine) =>
    ["pan.move", "pan.restore"].map((handler) => ({
      rule    : "house.machines-sound",
      subject : `${machine}: ${handler}`,
      profiles: ["touch"],
      why: "a finger has no middle button and no Space, so on touch two fingers move the view (panzoom.pinch), which no row can state, since a row has one pointer (N1)",
    }))
);

/** Puts the touch shell's own waivers on its model. */
export function waiveTouch(model: Model): void {
  for (const waiver of TOUCH_WAIVERS) {
    model.waive(waiver);
  }
}

/** What was decided by hand about one rule or waiver, listed in the transform view. */
interface Settlement {
  readonly rule: string;
  readonly action: "kept" | "dropped" | "replaced" | "left out" | "renewed" | "lapsed";
  /** The owner's decision it follows, given on 2026-12-20, or the log entry that made it. */
  readonly decision: string;
  readonly why: string;
}

const KEYS_OVER =
  "it is about where the pointer rests while a key is pressed, and a finger rests nowhere; the route rules still ask for a route to each command";
const READS_NO_KEY = "its code reads no key event and no hover";

/** Each rule the move handed to a person, and what became of it. */
const SETTLEMENTS: readonly Settlement[] = [
  {
    rule    : "house.min-target",
    action  : "dropped",
    decision: "O1",
    why: "the move makes it ask for 44 px as paint.target-size does, and each control would be reported twice",
  },
  {
    rule    : "house.select-all-key",
    action  : "kept",
    decision: "O5",
    why: "as consistent-via; touch.select-all-same-place asks for the one place that a shared kind of route leaves open",
  },
  {
    rule    : "house.select-none-key",
    action  : "kept",
    decision: "O5",
    why     : "as house.select-all-key",
  },
  ...["tool-keys-over-properties", "tool-keys-over-menu-bar", "canvas-keys-over-layers"].map(
    (rule): Settlement => ({
      rule    : `paint.${rule}`,
      action  : "dropped",
      decision: "O4",
      why     : KEYS_OVER,
    })
  ),
  {
    rule    : "paint.distinct-names",
    action  : "kept",
    decision: "O6",
    why     : "it reads the texts of the touch shell's own controls",
  },
  {
    rule    : "paint.hotkey-text",
    action  : "dropped",
    decision: "O6",
    why     : "a command's row on touch need not show its key",
  },
  {
    rule    : "paint.tooltip-names-hotkey",
    action  : "dropped",
    decision: "O6",
    why     : "a tooltip needs hover; touch.help-everywhere asks the help picker for the text",
  },
  {
    rule    : "paint.bound-keys-held",
    action  : "dropped",
    decision: "O6",
    why     : "it is about keys alone",
  },
  {
    rule    : "paint.typed-value-steps",
    action  : "kept",
    decision: "O6",
    why: "a soft keyboard types into number fields; the touch sessions that type feed it, though a real one may send keys with no name",
  },
  {
    rule    : "paint.blur-hides-color",
    action  : "kept",
    decision: "O6",
    why: "the Properties sheet holds the same Color control, and a phone state shows it with a blur brush",
  },
  ...["refusal-text", "selection-steps", "removals-undoable", "new-brush-copies-the-active"].map(
    (rule): Settlement => ({
      rule    : `paint.${rule}`,
      action  : "kept",
      decision: "O6",
      why     : READS_NO_KEY,
    })
  ),
  {
    rule    : "paint.brush-settings-undo-alike",
    action  : "kept",
    decision: "log M42 and M56, not yet put to the owner",
    why: "a number typed into a slider's panel joins the step of the panel, so a change by a key that went to a text box outside the model is left open (panelMayJoinSteps)",
  },
  {
    rule    : "the route waivers of the gestures and of the bound values (12)",
    action  : "renewed",
    decision: "O7",
    why: "each is one waiver for both shells, whose reason names the control in each (ROUTE_WAIVERS)",
  },
  {
    rule    : "the route waivers of the nudges (4)",
    action  : "lapsed",
    decision: "O7",
    why     : "More gives each nudge a button on touch, and the desktop keeps its waivers",
  },
  {
    rule    : "touch.quiet-press",
    action  : "left out",
    decision: "O3",
    why: "a gesture starts its op on the press (D2 of stage 4), so the pair paint.quiet-press.start and .away stays, and touch.press-restores-on-cancel asks for the way back",
  },
  {
    rule    : "touch.toolbar-fits",
    action  : "replaced",
    decision: "O2",
    why: "the limit holds for the bars that are always drawn, each counted in each state, and not for popups and sheets",
  },
];

/** The settlements as text, for the transform view. */
export function settledText(): string {
  return [
    `settled by hand (${SETTLEMENTS.length})`,
    ...SETTLEMENTS.map(
      ({ rule, action, decision, why }) =>
        `  ${rule}: ${action} (${/^O\d/.test(decision) ? `${decision}, 2026-12-20` : decision}): ${why}`
    ),
  ].join("\n");
}

/**
 * O2: each bar that is always drawn shows no more tool buttons than fit in one row. The library's
 * `max-controls` names no scope, so the count is taken here, in each snapshot.
 */
function toolbarFits(max: number): Extract<Rule, { kind: "custom" }> {
  return {
    kind : "custom",
    id   : "touch.toolbar-fits",
    why: "Buttons large enough to press leave room for few of them in one row (O2, 2026-12-20: at most 5, in the bars that are always drawn).",
    text : `Each bar that is always drawn shows at most ${max} tool buttons in any state`,
    reads: {},
    check: (model, { snapshot }) =>
      [...model.scopes.values()]
        .filter(
          (scope) => scope.kind === "header" && snapshot?.openScopes.includes(scope.id) === true
        )
        .map((scope): CustomResult => {
          const shown = [...model.nodes].filter(
            ([id, node]) =>
              node.scope === scope.id &&
              node.roles.includes("tool-button") &&
              snapshot?.nodes.get(id)?.present === true
          );
          return {
            ok     : shown.length <= max,
            subject: scope.id,
            message: `shows ${shown.length} tool button(s), and ${max} fit`,
            tier   : "snapshot",
          };
        }),
  };
}

/** The rules only touch asks, the measured ones where a run measured the drawn controls. */
function touchOnly(side: TouchSide | undefined): Rule[] {
  const min = TOUCH_OPTIONS.minTarget;
  return [
    selectAllSamePlace,
    pressRestoresOnCancel,
    ...(side === undefined
      ? []
      : [
          targetSpacing(side, min),
          reachedAtCentre(side),
          namesNotClipped(side),
          helpEverywhere(side),
          chromeFollowsOwner(side),
          canvasPickSlop(side, min),
        ]),
  ];
}

/**
 * The paint app's rule set for touch: the moved set with every settlement applied, and the rules
 * only touch asks. `side` is what the page measured in the state the snapshot was taken in.
 */
export function paintTouchRules(model: Model, text: ControlTexts, side?: TouchSide): RuleSet {
  const { rules } = paintTouchMoved(model, text);
  const gone = new Set(SETTLEMENTS.filter((s) => s.action !== "kept").map((s) => s.rule));
  return {
    ...rules,
    rules: [
      ...rules.rules
        .filter((rule) => !gone.has(rule.id))
        .map((rule) =>
          rule.kind === "custom" && rule.id === "paint.brush-settings-undo-alike"
            ? panelMayJoinSteps(rule)
            : rule
        ),
      toolbarFits(TOUCH_OPTIONS.maxToolButtons),
      ...touchOnly(side),
    ],
  };
}
