import { type Finding, type Frame } from "./check_frame";
import { checkCustom } from "./check_custom";
import { checkEnabled } from "./check_evidence";
import { checkBorrowedKeys, checkConsistentChords, checkDeadBindings } from "./check_keys";
import { checkMachines, checkPressCovered, checkQuietPress, checkSurfaces } from "./check_machines";
import { checkControlsFollow } from "./check_follow";
import { checkMaxControls, checkMinTarget, checkUniqueKeys } from "./check_nodes";
import { checkConsistentVia, checkRoute } from "./check_routes";
import { implId, type Implementation, type Model, type Rule } from "./model";
import { evalRecorded, predText, termsOf, validateTerm } from "./predicate";
import { checkTraceRule } from "./trace_rules";
import { typeText, type StateType } from "./types";

/**
 * Tells whether a term of type `a` fills a slot that needs `b`. The types match exactly, except
 * that an ordered set fills a slot that needs a set, as an ordered set is a set; a plain set does
 * not fill a slot that needs an order.
 */
function sameType(a: StateType, b: StateType): boolean {
  if (a.t !== b.t) {
    return false;
  }
  switch (a.t) {
    case "enum":
    case "variant":
      return a.name === (b as typeof a).name;
    case "ref":
      return a.kind === (b as typeof a).kind;
    case "optional":
      return sameType(a.of, (b as typeof a).of);
    case "set":
      return (a.ordered || !(b as typeof a).ordered) && sameType(a.of, (b as typeof a).of);
    default:
      return true;
  }
}

/** Expands the obligations of one protocol claim into rules. */

export function checkImplementation(model: Model, impl: Implementation): Finding[] {
  const out: Finding[] = [];
  const rule = `protocol:${impl.protocol.name}@${implId(impl)}`;

  for (const [name, slot] of Object.entries(impl.protocol.slots)) {
    const term = impl.state[name];
    if (term === undefined) {
      if (slot.required) {
        out.push({
          rule,
          status : "violated",
          tier   : "static",
          subject: name,
          message: `the required state ${name} is not bound`,
        });
      }
      continue;
    }
    let expected: StateType;
    try {
      expected = slot.type(impl.args);
    } catch (error) {
      out.push({
        rule,
        status : "violated",
        tier   : "static",
        subject: name,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const ok = sameType(term.type, expected);
    out.push({
      rule,
      status : ok ? "proved" : "violated",
      tier   : "static",
      subject: term.path,
      message: ok
        ? `${name} is bound to ${term.path}: ${typeText(term.type)}`
        : `${name} needs ${typeText(expected)} but ${term.path} is ${typeText(term.type)}`,
    });
  }

  for (const [name, action] of Object.entries(impl.protocol.actions)) {
    const command = impl.actions[name];
    if (command === undefined) {
      if (action.required) {
        out.push({
          rule,
          status : "violated",
          tier   : "static",
          subject: name,
          message: `the required action ${name} is not bound to a command`,
        });
      }
    } else if (!model.commands.has(command)) {
      out.push({
        rule,
        status : "violated",
        tier   : "static",
        subject: name,
        message: `${name} is bound to the unknown command ${command}`,
      });
    }
  }
  return out;
}

export function checkRule(frame: Frame, rule: Rule): Finding[] {
  const { model, evidence } = frame;
  switch (rule.kind) {
    case "route":
      return checkRoute(frame, rule);

    case "enabled":
      return [checkEnabled(frame, rule)];

    case "invariant": {
      const snapshot = evidence.snapshot;
      if (snapshot === undefined) {
        return evidence.trace !== undefined
          ? []
          : [
              {
                rule   : rule.id,
                status : "unverified",
                tier   : "static",
                subject: predText(rule.holds),
                message: "an invariant is an assumption until a snapshot or a trace tests it",
              },
            ];
      }
      const ok = evalRecorded(rule.holds, snapshot.values);
      if (ok === undefined) {
        const missing = termsOf(rule.holds)
          .filter((term) => !snapshot.values.has(term))
          .map((term) => term.path);
        // a trace, when one is supplied, tests the invariant on its own states
        return evidence.trace !== undefined
          ? []
          : [
              {
                rule   : rule.id,
                status : "unverified",
                tier   : "snapshot",
                subject: predText(rule.holds),
                message: `reads ${missing.join(", ")}, which the snapshot does not record`,
              },
            ];
      }
      return [
        {
          rule   : rule.id,
          status : ok ? "observed" : "violated",
          tier   : "snapshot",
          subject: predText(rule.holds),
          message: ok ? "holds in this snapshot" : "does not hold in this snapshot",
        },
      ];
    }

    case "unique-keys":
      return checkUniqueKeys(frame, rule);

    case "no-dead-bindings":
      return checkDeadBindings(frame, rule);

    case "no-borrowed-keys":
      return checkBorrowedKeys(frame, rule);

    case "consistent-chords":
      return checkConsistentChords(frame, rule);

    case "machines-sound":
      return checkMachines(frame, rule);

    case "quiet-press":
      return checkQuietPress(frame, rule);

    case "surfaces-declared":
      return checkSurfaces(frame, rule);

    case "controls-follow-commands":
      return checkControlsFollow(frame, rule);

    case "press-covered":
      return checkPressCovered(frame, rule);

    case "consistent-via":
      return checkConsistentVia(frame, rule);

    case "min-target":
      return checkMinTarget(frame, rule);

    case "max-controls":
      return checkMaxControls(frame, rule);

    case "trace":
      return checkTraceRule(model, rule, evidence.trace);

    case "custom":
      return checkCustom(frame, rule);

    case "valid-state": {
      const snapshot = evidence.snapshot;
      if (snapshot === undefined) {
        return [
          {
            rule   : rule.id,
            status : "unverified",
            tier   : "static",
            subject: "state",
            message: "declared types are tested against values only when a snapshot is supplied",
          },
        ];
      }
      const out: Finding[] = [];
      for (const term of model.terms.values()) {
        if (term.fact) {
          continue;
        }
        if (!snapshot.values.has(term)) {
          // a state the snapshot leaves out is not tested; in a live model, one that no binding
          // reads is the likely reason, and a model read from JSON has no bindings to ask
          const unread =
            model.bindings.size > 0 && !model.bindings.has(term)
              ? ", and no binding in the model reads it"
              : "";
          out.push({
            rule   : rule.id,
            status : "unverified",
            tier   : "snapshot",
            subject: term.path,
            message: `the snapshot does not record this state${unread}`,
          });
          continue;
        }
        const problem = validateTerm(term, snapshot.values.get(term));
        out.push({
          rule   : rule.id,
          status : problem === undefined ? "observed" : "violated",
          tier   : "snapshot",
          subject: term.path,
          message: problem ?? `fits ${typeText(term.type)}`,
        });
      }
      return out;
    }

    default: {
      // a rule set read from data may hold a kind no case above names
      const { id, kind } = rule as { readonly id?: unknown; readonly kind?: unknown };
      return [
        unknownRule(
          String(id),
          `the rule ${String(id)} has the kind ${String(kind)}, which the checker does not know`
        ),
      ];
    }
  }
}

function unknownRule(subject: string, message: string): Finding {
  return { rule: "well-formed", status: "violated", tier: "static", subject, message };
}
