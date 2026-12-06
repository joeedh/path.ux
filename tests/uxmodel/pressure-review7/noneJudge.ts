// A judge for the none search written from the definition of unset, without the library's
// evaluator: a value is unset when it is undefined, null, or the term's value for none
import { type Pred, type Term } from "../../../scripts/uxmodel/predicate";
import { type Judge } from "../pressure-review6/searchNone";

const same = (a: unknown, b: unknown) => a === b || (Number.isNaN(a) && Number.isNaN(b));

function isUnset(term: Term, value: unknown): boolean {
  return (
    value === undefined || value === null || (term.none !== undefined && same(value, term.none))
  );
}

/** The members of a set value, none for an unset value, and the value itself for a scalar. */
function members(term: Term, value: unknown): unknown[] {
  if (isUnset(term, value)) {
    return [];
  }
  if (value instanceof Set) {
    return [...(value as Set<unknown>)];
  }
  return Array.isArray(value) ? value : [value];
}

/** Tells whether a term equals a constant. A constant that is the term's none value means unset. */
function equals(term: Term, value: unknown, constant: unknown): boolean {
  if (term.none !== undefined && same(constant, term.none)) {
    return isUnset(term, value);
  }
  return !isUnset(term, value) && same(value, constant);
}

export const independentJudge: Judge = (p: Pred, at: ReadonlyMap<Term, unknown>): boolean => {
  const truth = (q: Pred): boolean => {
    switch (q.op) {
      case "const":
        return q.value;
      case "and":
        return q.args.every(truth);
      case "or":
        return q.args.some(truth);
      case "not":
        return !truth(q.arg);
      case "eq":
        return equals(q.term, at.get(q.term), q.value);
      case "in":
        return q.values.some((c) => equals(q.term, at.get(q.term), c));
      case "is": {
        const v = at.get(q.term);
        return (
          !isUnset(q.term, v) && typeof v === "object" && (v as { tag?: unknown }).tag === q.tag
        );
      }
      case "empty":
        return members(q.term, at.get(q.term)).length === 0;
      case "atLeast":
        return members(q.term, at.get(q.term)).length >= q.n;
      case "contains":
        return members(q.term, at.get(q.term)).some((m) => same(m, q.value));
      case "within": {
        const of = members(q.of, at.get(q.of));
        return members(q.term, at.get(q.term)).every((m) => of.some((o) => same(o, m)));
      }
      case "member": {
        const v = at.get(q.term);
        return !isUnset(q.term, v) && members(q.of, at.get(q.of)).some((o) => same(o, v));
      }
    }
  };
  return truth(p);
};
