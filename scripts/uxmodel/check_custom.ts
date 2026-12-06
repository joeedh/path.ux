import { type Finding, type Frame } from "./check_frame";
import { evidenceTerms, modelTerms } from "./check_terms";
import { type Binding, type CustomResult, type Model, type Rule, type Snapshot } from "./model";
import { type Term } from "./predicate";
import { type TraceEvent, type TraceState } from "./trace";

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
 * model's bindings.
 */
function watched(
  model: Model,
  own: ReadonlyMap<string, ReadonlySet<Term>>,
  frame: Frame,
  foreign: Set<string>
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
  const watchedTrace = trace?.map((event): TraceEvent => ({
    ...event,
    before: state(event.before),
    after : state(event.after),
    ...(event.facts === undefined ? {} : { facts: recording(event.facts, own, foreign) }),
  }));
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
  const given = watched(model, own, frame, foreign);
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
  return results.map((result) => {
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
        absent || unread || stray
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
  });
}
