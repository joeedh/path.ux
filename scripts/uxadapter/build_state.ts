import { JsonNames } from "../uxmodel/json_values";
import { type Model } from "../uxmodel/model";
import { evalPred, predText, termsOf, type Pred, type Term } from "../uxmodel/predicate";
import { stateEnv } from "./build_keys";
import { type DeclarationCheck } from "./declare";
import { type MergedControl } from "./merge";
import { type SideTables } from "./side";
import { type Declarations, type KindDecl, type StateRead, type TermRead } from "./types";

// the checks of what the caller declares about state against every driven state: conditions,
// invariants, and the values of id terms

/** Refuses a condition that reads a term outside the caller's list for its sort. */
export function checkConditionTerms(
  sort: "keymap" | "presence",
  owner: string,
  pred: Pred,
  decl: Declarations,
  model: Model,
  check: DeclarationCheck
) {
  const allowed = decl.conditionTerms?.[sort];
  for (const term of termsOf(pred)) {
    if (model.terms.get(term.path) !== term) {
      check.fail(
        `the ${sort} condition of ${owner} reads ${term.path}, which is no term of the model`
      );
    } else if (allowed === undefined) {
      check.fail(
        `the ${sort} condition of ${owner} reads ${term.path}, and no terms are allowed in ${sort} conditions`
      );
    } else if (!allowed.includes(term.path)) {
      check.fail(
        `the ${sort} condition of ${owner} reads ${term.path}, which is not among the terms allowed in ${sort} conditions (${allowed.join(", ")})`
      );
    }
  }
}

/** Fails a condition that reads a term a state did not record; answers whether it can be judged. */
function recorded(pred: Pred, s: StateRead, owner: string, check: DeclarationCheck): boolean {
  const missing = termsOf(pred).filter((term) => !(term.path in s.values));
  if (missing.length > 0) {
    check.fail(
      `the condition of ${owner} reads ${missing.map((t) => t.path).join(", ")}, which ${s.name} did not record`
    );
  }
  return missing.length === 0;
}

/**
 * Checks the presence of each control against the caller's conditions. A control present in
 * only some of the states its scope was open in needs a condition, and the condition must hold
 * exactly where it was present. A scope whose controls were never all present at once is an
 * issue, since the model lists them as if they were.
 */
export function addPresence(
  controls: readonly MergedControl[],
  states: readonly StateRead[],
  termReads: readonly TermRead[],
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  model: Model,
  check: DeclarationCheck,
  side: SideTables
) {
  const reads = new Map(termReads.map((t) => [t.path, t]));
  const conditions = new Map<string, { when: Pred; why: string }>();
  for (const group of decl.presenceConditions?.(terms) ?? []) {
    for (const node of group.nodes) {
      if (conditions.has(node)) {
        check.fail(`the control ${node} has two presence conditions`);
      }
      conditions.set(node, { when: group.when, why: group.why });
    }
  }
  const ids = new Set(controls.map((c) => `${c.scope}/${c.key}`));
  for (const node of conditions.keys()) {
    if (!ids.has(node)) {
      check.fail(`a presence condition names the control ${node}, which the app does not build`);
    }
  }

  const names = new JsonNames();
  const byScope = new Map<string, MergedControl[]>();
  for (const control of controls) {
    byScope.set(control.scope, [...(byScope.get(control.scope) ?? []), control]);
    const id = `${control.scope}/${control.key}`;
    const open = states.filter((s) => s.areas.some((area) => area.scope === control.scope));
    const condition = conditions.get(id);
    if (condition === undefined) {
      const absent = open.filter((s) => !control.presentIn.has(s.name));
      if (absent.length > 0) {
        check.fail(
          `the control ${id} is present only in ${[...control.presentIn].join(", ")}, and no condition says when`
        );
      }
      continue;
    }
    checkConditionTerms("presence", id, condition.when, decl, model, check);
    for (const s of open) {
      if (!recorded(condition.when, s, id, check)) {
        continue;
      }
      const holds = evalPred(condition.when, stateEnv(s, reads));
      if (holds !== control.presentIn.has(s.name)) {
        check.fail(
          `the control ${id} has the presence condition ${predText(condition.when)}, which is ${holds} in ${s.name}, where the control was ${holds ? "absent" : "present"}`
        );
      }
    }
    side.presenceConditions[id] = {
      when: names.pred(condition.when),
      text: predText(condition.when),
      why : condition.why,
    };
  }

  for (const [scope, members] of byScope) {
    const most = Math.max(
      ...states.map((s) => members.filter((c) => c.presentIn.has(s.name)).length)
    );
    if (most < members.length) {
      side.issues.push(
        `the scope ${scope} has ${members.length} controls and at most ${most} are present at once; presence is not in the model yet, so the model lists all ${members.length} as present together`
      );
    }
  }
}

/** Adds each invariant to the model as a guarantee, after checking it in every driven state. */
export function addInvariants(
  states: readonly StateRead[],
  termReads: readonly TermRead[],
  decl: Declarations,
  terms: ReadonlyMap<string, Term>,
  model: Model,
  check: DeclarationCheck,
  side: SideTables
) {
  const reads = new Map(termReads.map((t) => [t.path, t]));
  for (const inv of decl.invariants?.(terms) ?? []) {
    for (const term of termsOf(inv.holds)) {
      if (model.terms.get(term.path) !== term) {
        check.fail(`the invariant ${inv.id} reads ${term.path}, which is no term of the model`);
      }
    }
    for (const s of states) {
      if (recorded(inv.holds, s, `the invariant ${inv.id}`, check)) {
        if (!evalPred(inv.holds, stateEnv(s, reads))) {
          check.fail(`the invariant ${inv.id}, ${predText(inv.holds)}, is false in ${s.name}`);
        }
      }
    }
    model.guarantee({ kind: "invariant", id: inv.id, why: inv.why, holds: inv.holds });
    side.invariants.push({ id: inv.id, text: predText(inv.holds), why: inv.why });
  }
}

/** The lists whose members are of a kind: its own, and those of the kinds above and below it. */
function kindLists(name: string, kinds: readonly KindDecl[]): string[] {
  const related = new Set<string>([name]);
  for (let parent = kinds.find((k) => k.name === name)?.parent; parent !== undefined;) {
    related.add(parent);
    parent = kinds.find((k) => k.name === parent)?.parent;
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const k of kinds) {
      if (k.parent !== undefined && related.has(k.parent) && !related.has(k.name)) {
        related.add(k.name);
        grew = true;
      }
    }
  }
  return kinds.filter((k) => related.has(k.name)).flatMap((k) => k.lists ?? []);
}

/**
 * Checks each hand-typed id term against the driven states: its value is unset, or the key of
 * a member of a list of its kind. A set's members are checked one by one. A term under a list
 * member is not recorded, so it is not checked.
 */
export function checkIdValues(
  states: readonly StateRead[],
  termReads: readonly TermRead[],
  decl: Declarations,
  check: DeclarationCheck
) {
  for (const hand of decl.terms ?? []) {
    const read = termReads.find((t) => t.path === hand.path);
    if (hand.kind === undefined || read === undefined || read.keyed) {
      continue;
    }
    const lists = kindLists(hand.kind, decl.kinds ?? []);
    if (!(decl.kinds ?? []).some((k) => k.name === hand.kind)) {
      // a kind no declaration names is already refused
      continue;
    }
    if (lists.length === 0) {
      check.fail(
        `the term ${hand.path} is declared an id of ${hand.kind}, and no list holds that kind`
      );
      continue;
    }
    for (const s of states) {
      const keys = new Set(
        lists.flatMap((list) => (s.values[list] as unknown[] | undefined) ?? [])
      );
      const value = s.values[hand.path];
      const ids = Array.isArray(value) ? value : [value];
      for (const id of ids) {
        if (id === undefined || id === null || (hand.none !== undefined && id === hand.none)) {
          continue;
        }
        if (!keys.has(id)) {
          check.fail(
            `the term ${hand.path} is declared an id of ${hand.kind}, and in ${s.name} it holds ${JSON.stringify(id)}, which is no member of ${lists.join(", ")}`
          );
        }
      }
    }
  }
}
