import { type Finding, type Frame } from "./check_frame";
import { evidenceTerms, modelTerms } from "./check_terms";
import { type Binding, type CustomResult, type Model, type Rule, type Snapshot } from "./model";
import { type Term } from "./predicate";
import { type TraceEvent, type TraceState } from "./trace";
import { openAfter, openBefore } from "./trace_settle";

type CustomRule = Extract<Rule, { kind: "custom" }>;

/**
 * Wraps a map keyed by terms so that a lookup by a second object at a path `own` holds is
 * recorded. A path `own` does not hold names no object the lookup could be confused with. The
 * entries themselves are the map's own, so iterating needs no record.
 */
function recording<V>(
  map: ReadonlyMap<Term, V>,
  own: ReadonlyMap<string, ReadonlySet<Term>>,
  foreign: Set<string>
): ReadonlyMap<Term, V> {
  const note = (term: Term) => {
    const held = own.get(term.path);
    if (held !== undefined && !held.has(term)) {
      foreign.add(term.path);
    }
  };
  return {
    get: (term: Term) => {
      note(term);
      return map.get(term);
    },
    has: (term: Term) => {
      note(term);
      return map.has(term);
    },
    get size() {
      return map.size;
    },
    forEach        : (fn, self?: unknown) => map.forEach((v, k) => fn.call(self, v, k, map)),
    entries        : () => map.entries(),
    keys           : () => map.keys(),
    values         : () => map.values(),
    [Symbol.iterator]: () => map[Symbol.iterator](),
  };
}

/**
 * Hands a custom rule its model and evidence with every map keyed by terms recording lookups by
 * term objects the model does not own: snapshot values, a trace's values and facts, and the
 * model's bindings. A read of a traced state that had not settled is noted in `moving`.
 */
function watched(
  model: Model,
  own: ReadonlyMap<string, ReadonlySet<Term>>,
  frame: Frame,
  foreign: Set<string>,
  moving: Set<string>
) {
  const { snapshot, trace } = frame.evidence;
  const state = (s: TraceState): TraceState => ({
    ...s,
    values: recording(s.values, own, foreign),
  });
  const watchedSnapshot: Snapshot | undefined =
    snapshot === undefined
      ? undefined
      : { ...snapshot, values: recording(snapshot.values, own, foreign) };
  const watchedTrace = trace?.map((event, i): TraceEvent => {
    const before = state(event.before);
    const after = state(event.after);
    // a state is noted as it is read, so a rule that never reads it is not doubted for it
    const read = (side: TraceState, open: string | undefined, name: string) => () => {
      if (open !== undefined) {
        moving.add(`the state ${name} input ${i}`);
      }
      return side;
    };
    const out = {
      ...event,
      ...(event.facts === undefined ? {} : { facts: recording(event.facts, own, foreign) }),
    };
    Object.defineProperty(out, "before", {
      get       : read(before, openBefore(event), "before"),
      enumerable: true,
    });
    Object.defineProperty(out, "after", {
      get       : read(after, openAfter(event), "after"),
      enumerable: true,
    });
    return out;
  });
  const bindings = recording<Binding>(model.bindings, own, foreign);
  const watchedModel = new Proxy(model, {
    get: (target, key, receiver) =>
      key === "bindings" ? bindings : (Reflect.get(target, key, receiver) as unknown),
  });
  return { model: watchedModel, evidence: { snapshot: watchedSnapshot, trace: watchedTrace } };
}

/**
 * Runs a rule written as code. On a model read from JSON the rule decides nothing unless it
 * declares `reads`. On any model it decides nothing when it looks up evidence or a binding by a
 * second object at a path the model, the evidence or its `reads` already hold. A kind or a
 * term the rule compares with `===` itself is taken on faith.
 */
export function checkCustom(frame: Frame, rule: CustomRule): Finding[] {
  const { model, evidence } = frame;
  if (typeof rule.check !== "function") {
    return [
      {
        rule   : "well-formed",
        status : "violated",
        tier   : "static",
        subject: rule.id,
        message: `the custom rule ${rule.id} has no check function`,
      },
    ];
  }
  const foreign = new Set<string>();
  // the model's terms, the evidence's keys and the terms the rule declares, which the stray
  // guard has checked against each other
  const own = new Map<string, Set<Term>>();
  for (const term of [
    ...modelTerms(model),
    ...evidenceTerms(evidence),
    ...(rule.reads?.terms ?? []),
  ]) {
    own.set(term.path, (own.get(term.path) ?? new Set()).add(term));
  }
  const moving = new Set<string>();
  const given = watched(model, own, frame, foreign, moving);
  let results: readonly CustomResult[];
  try {
    results = [...rule.check(given.model, given.evidence)];
  } catch (error) {
    // a rule that throws decides nothing, and the rules after it still run
    const text = error instanceof Error ? error.message : String(error);
    return [
      {
        rule   : rule.id,
        status : "unverified",
        tier   : "static",
        subject: rule.id,
        message: `the custom rule ${rule.id} threw: ${text}`,
      },
    ];
  }
  const strays = [...foreign].join(", ");
  // a result of a call that read a state still moving decides nothing, except a proof or a
  // result read from the model alone, which did not rest on that state
  const read = [...moving].slice(0, 3).join(", ");
  return results.map((result): Finding => {
    const found = decide(result);
    return rule.accountsForUnsettled !== true &&
      moving.size > 0 &&
      found.status !== "proved" &&
      found.tier !== "static"
      ? {
          ...found,
          status : "unverified",
          message: `${found.message}; the rule read ${read}${moving.size > 3 ? ", and more" : ""}, which had not settled, and does not declare \`accountsForUnsettled\``,
        }
      : found;
  });
  function decide(result: CustomResult): Finding {
    const tier = result.tier ?? "static";
    // a result drawn from evidence that was not supplied decides nothing
    const absent =
      (tier === "trace" && evidence.trace === undefined) ||
      (tier === "snapshot" && evidence.snapshot === undefined);
    // a model read from JSON rebuilt its terms, and the rule may name code's own
    const unread = !absent && model.fromJSON && rule.reads === undefined;
    const stray = !absent && !unread && strays !== "";
    return {
      rule  : rule.id,
      status:
        absent || unread || stray || result.undecided === true
          ? "unverified"
          : !result.ok
            ? "violated"
            : tier === "static"
              ? "proved"
              : "observed",
      tier,
      subject: result.subject,
      message: absent
        ? `${result.message}; the rule reports ${tier} evidence, and none was supplied`
        : unread
          ? `${result.message}; the model was read from JSON, and the rule may name a term or kind the reader rebuilt: declare \`reads\` to have it checked`
          : stray
            ? `${result.message}; the rule looked up ${strays} by a term object that is not the model's own`
            : result.message,
    };
  }
}
