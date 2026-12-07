import { implId, type ProtocolArgs, type ProtocolDef, type Rule } from "./model";
import { type Profile } from "./machine";
import { eq, fact, is, isEmpty, memberOf, not, or, within, type Term } from "./predicate";
import { enumOf, optional, orderedSet, ref, setOf, type Kind, type StateType } from "./types";

/** The facts of a pointer event that every host computes the same way. */
export const Pointer = {
  button: fact("pointer.button", enumOf("Button", "left", "middle", "right")),
  mods  : fact("pointer.mods", setOf(enumOf("Mod", "shift", "ctrl", "alt"))),
};

/**
 * Touch input with no keyboard: no key events, no hover and no wheel, one button, and no
 * modifier keys. A long press arrives as the event `hold`, and the system taking the touch
 * away arrives as `cancel`.
 */
export const TOUCH: Profile = {
  name  : "touch",
  lacks : ["key:*", "hover", "wheel"],
  assume: [eq(Pointer.button, "left"), isEmpty(Pointer.mods)],
};

function kindOf(args: { kind?: Kind }): Kind {
  if (args.kind === undefined) {
    throw new Error("Selection needs a kind");
  }
  return args.kind;
}

/**
 * A selection over one kind of element. An editor that claims it binds the ordered set of
 * selected ids. It may also bind an active element, and the set of everything selectable. It
 * binds commands for selecting everything and for clearing the selection, and each must be
 * reachable without a gesture.
 */
export const Selection: ProtocolDef = {
  name   : "Selection",
  slots: {
    items : { type: (args) => orderedSet(ref(kindOf(args))), required: true },
    active: { type: (args) => optional(ref(kindOf(args))), required: false },
    all   : { type: (args) => setOf(ref(kindOf(args))), required: false },
  },
  actions: {
    selectAll: {
      anyOf   : ["hotkey", "menu", "button"],
      required: true,
      why     : "Selecting everything must not depend on a drag or a hidden gesture.",
    },
    selectNone: {
      anyOf   : ["hotkey", "menu", "button"],
      required: true,
      why     : "Clearing the selection must not depend on finding empty space to click.",
    },
  },
  rules(impl): Rule[] {
    const { items, active, all } = impl.state;
    const rules: Rule[] = [];
    if (items !== undefined && active !== undefined) {
      rules.push({
        kind : "invariant",
        id   : `Selection.active-is-selected@${implId(impl)}`,
        why  : "An active element that is not selected cannot be shown as part of the selection.",
        holds: or(isEmpty(active), memberOf(active, items)),
      });
    }
    if (items !== undefined && all !== undefined) {
      rules.push({
        kind : "invariant",
        id   : `Selection.items-exist@${implId(impl)}`,
        why  : "A selected id that names nothing makes every command on the selection unsafe.",
        holds: within(items, all),
      });
    }
    return rules;
  },
};

type TraceRule = Extract<Rule, { kind: "trace" }>;

/** A press alone changes nothing. This is the half of `quiet-press` that a trace decides. */
export const QuietPressTrace: TraceRule = {
  kind : "trace",
  id   : "trace.quiet-press",
  why  : "A press that changes something leaves nothing to call off.",
  at   : { step: { on: "press" } },
  keeps: { all: true },
};

/** A restoring row leaves all state as it was before its machine left the start state. */
export const RestoringRows: TraceRule = {
  kind : "trace",
  id   : "trace.restoring-rows",
  why  : "A cancel that leaves part of a gesture behind is a change the user did not make.",
  each : "machine",
  at   : { step: { restores: true } },
  keeps: { all: true },
  since: {
    event: { step: { from: "start", to: "away" } },
    state: "before",
    until: { step: { to: "start" } },
  },
};

/** A command changes only the state it declares, and the state derived from it. */
export const DeclaredWrites: TraceRule = {
  kind : "trace",
  id   : "trace.declared-writes",
  why  : "A proof about a command is only as good as the list of what the command may change.",
  each : "command",
  at   : {},
  keeps: { all: true, exceptWrites: true, exceptDerived: true },
};

/**
 * An input a command refused, whatever took it, or that nothing took, changes nothing. A refused
 * input may change the model's `refusalWrites`, and what is derived from them. What a control, a
 * field, a keymap's handler or a machine changes with no command is held by other checks.
 */
export const QuietRefusal: TraceRule = {
  kind : "trace",
  id   : "trace.quiet-refusal",
  why  : "A command that says it cannot run and still changes something has half run.",
  at   : { refusedOrUntaken: true },
  keeps: { all: true },
};

/** The values a mode state can take: the tags of a variant, or the values of an enum. */
function modeValues(type: StateType): readonly string[] {
  return type.t === "variant" ? Object.keys(type.tags) : type.t === "enum" ? type.values : [];
}

/**
 * Entering a mode again finds a slot as it was when the mode was left. The first time a mode is
 * entered there is nothing to compare with, and the rule says nothing.
 *
 * `own` claims that the slot belongs to this mode alone. A declared write of it outside the mode
 * (an undo, say) is then not the mode switch's doing, and ends the comparison. A slot that several
 * modes share must not set it, because a pick in another mode is the fault the rule is for.
 */
export function slotRestored(
  id: string,
  mode: Term,
  value: string,
  slot: Term,
  own = false
): TraceRule {
  const inMode = mode.type.t === "variant" ? is(mode, value) : eq(mode, value);
  return {
    kind: "trace",
    id,
    why  : "A tool chosen in a mode is expected to be there when the user comes back to the mode.",
    at   : { before: not(inMode), after: inMode },
    keeps: { terms: [slot] },
    since: {
      event: { before: inMode, after: not(inMode) },
      state: "before",
      ...(own ? { until: { writes: [slot], before: not(inMode), after: not(inMode) } } : {}),
    },
  };
}

function typeArg(args: ProtocolArgs, name: string): StateType {
  const type = args.types?.[name];
  if (type === undefined) {
    throw new Error(`Mode needs the type of ${name}`);
  }
  return type;
}

/**
 * A mode: one state that says which of several ways of working is live. An editor that claims it
 * binds that state, and may bind a slot that each mode remembers, such as the active tool. The
 * claim names both types.
 */
export const Mode: ProtocolDef = {
  name   : "Mode",
  slots: {
    mode: { type: (args) => typeArg(args, "mode"), required: true },
    slot: { type: (args) => typeArg(args, "slot"), required: false },
  },
  actions: {},
  rules(impl): Rule[] {
    const { mode, slot } = impl.state;
    if (mode === undefined || slot === undefined) {
      return [];
    }
    return modeValues(mode.type).map((value) =>
      slotRestored(`Mode.slot-restored.${value}@${implId(impl)}`, mode, value, slot)
    );
  },
};
