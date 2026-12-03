import { implId, type ProtocolDef, type Rule } from "./model";
import { isEmpty, memberOf, or, within } from "./predicate";
import { optional, orderedSet, ref, setOf, type Kind } from "./types";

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
