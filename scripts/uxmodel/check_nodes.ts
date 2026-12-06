import { type Finding, type Frame, type Status } from "./check_frame";
import { familyMember, nodeId, type FamilyDef, type NodeDef, type Rule } from "./model";
import {
  and,
  atLeast,
  memberOf,
  nonEmpty,
  state,
  termsOf,
  type Pred,
  type Term,
} from "./predicate";
import { both, familyExistence, isUnstated, presentId, type Existence } from "./presence";
import {
  atLeastTogether,
  kindsExclude,
  relevantTo,
  satisfiable,
  witnessText,
  type Assignment,
} from "./solve";
import { optional } from "./types";

export function checkMinTarget(
  frame: Frame,
  rule: Extract<Rule, { kind: "min-target" }>
): Finding[] {
  // what is pressed inside a pointer surface is not a node, so a surface is left out
  const controls = [
    ...[...frame.model.nodes.values()]
      .filter((node) => !node.roles.includes("pointer-surface"))
      .map((node) => ({ id: `${node.scope}/${node.key}`, size: node.size })),
    ...frame.model.families.map((family) => ({
      id  : `${family.scope}/${family.pattern}`,
      size: family.size,
    })),
  ];

  const out = controls.flatMap((entry): Finding[] => {
    const base = { rule: rule.id, tier: "static", subject: entry.id } as const;
    if (entry.size === undefined) {
      return [{ ...base, status: "unverified", message: "declares no size" }];
    }
    return entry.size < rule.min
      ? [
          {
            ...base,
            status : "violated",
            message: `is ${entry.size} pixels on its shorter side, and needs ${rule.min}`,
          },
        ]
      : [];
  });
  if (out.length > 0) {
    return out;
  }
  return [
    {
      rule   : rule.id,
      status : "proved",
      tier   : "static",
      subject: "nodes",
      message: `each of ${controls.length} control(s) declares at least ${rule.min} pixels`,
    },
  ];
}

export function checkMaxControls(
  frame: Frame,
  rule: Extract<Rule, { kind: "max-controls" }>
): Finding[] {
  const byScope = new Map<string, [string, NodeDef][]>();
  const familiesIn = new Map<string, FamilyDef[]>();
  for (const [id, node] of frame.model.nodes) {
    if (node.roles.includes(rule.role)) {
      byScope.set(node.scope, [...(byScope.get(node.scope) ?? []), [id, node]]);
    }
  }
  for (const family of frame.model.families) {
    if (family.roles.includes(rule.role)) {
      familiesIn.set(family.scope, [...(familiesIn.get(family.scope) ?? []), family]);
      byScope.set(family.scope, byScope.get(family.scope) ?? []);
    }
  }
  return [...byScope].map(([scope, nodes]): Finding => {
    const families = familiesIn.get(scope) ?? [];
    const count = nodes.length;
    const base = { rule: rule.id, tier: "static", subject: scope } as const;
    const holds = `holds ${count} control(s)${
      families.length === 0 ? "" : ` and ${families.length} family(ies) of controls`
    } with the role ${rule.role}`;
    const conditional = nodes.filter(([, node]) => node.present !== undefined);
    const fixed = count - conditional.length;
    if ((count <= rule.max && families.length === 0) || fixed > rule.max) {
      const ok = fixed <= rule.max;
      return {
        ...base,
        status : ok ? "proved" : "violated",
        message: `${holds}${ok ? "" : `, and ${rule.max} fit`}`,
      };
    }
    // only controls that can be present together count, so look for a valid state with too many
    const need = rule.max - fixed + 1;
    // a family adds one control per member, counted by how many members its set holds
    const counted = families.map((family) => familyExistence(family));
    const sized = families.filter((_, i) => !isUnstated(counted[i]));
    const given = {
      given: [
        ...conditional.map(([id]) => presentId(id)),
        ...sized
          .filter((family) => family.present !== undefined)
          .map((family) => presentId(nodeId({ scope: family.scope, key: family.pattern }))),
      ],
    };
    // a family counts one condition per member, up to the number asked for
    const atLeastPresent = (count: number) =>
      presentTogether(
        [
          ...conditional.map(([, node]) => node.present!),
          ...sized.flatMap((family) =>
            Array.from(
              { length: count },
              (_, i) => both(family.present, atLeast(family.members, i + 1)) as Pred
            )
          ),
        ],
        count,
        frame.assume
      );
    const together = atLeastPresent(need);
    const unsized = families.length > sized.length;
    if (together.status === "yes") {
      const facts = witnessText(together.witness);
      return {
        ...base,
        ...given,
        status : "violated",
        message: `${holds}, more than ${rule.max} of them can be present together${facts ? `, as with ${facts}` : ""}, and ${rule.max} fit`,
      };
    }
    if (together.status === "no" && !unsized) {
      return {
        ...base,
        ...given,
        status : "proved",
        message: `${holds}, and no more than ${rule.max} of them can be present together`,
      };
    }
    const undecided = `whether more than ${rule.max} of them can be present together could not be decided`;
    if (unsized) {
      const patterns = families.filter((f) => !sized.includes(f)).map((f) => f.pattern);
      return {
        ...base,
        status : "unverified",
        message: `${holds}, and ${undecided}; how many members ${patterns.join(" and ")} can have is not stated`,
      };
    }
    // the most present together that the solver could build a state for, short of the limit
    let found = 0;
    while (found + 1 < need && atLeastPresent(found + 1).status === "yes") {
      found++;
    }
    return {
      ...base,
      status : "unverified",
      message:
        found === 0
          ? `${holds}, and ${undecided}`
          : `${holds}; a state with ${fixed + found} of them present was found, and ${undecided}`,
    };
  });
}

// the most sets of conditions searched before the answer is left undecided
const MAX_SETS = 1000;

type Together =
  { readonly status: "yes"; readonly witness: Assignment } | { readonly status: "no" | "unknown" };

/**
 * Whether `need` of the conditions can hold together in a valid state. The solver is asked once
 * for a state where that many hold; where it cannot say, sets of conditions are tried, each
 * grown only while it can still hold, up to a bound.
 */
function presentTogether(
  conditions: readonly Pred[],
  need: number,
  assume: readonly Pred[]
): Together {
  const direct = atLeastTogether(conditions, need, assume);
  if (direct.status !== "unknown") {
    return direct;
  }
  const split = apart(conditions, need, assume);
  if (split.status !== "unknown") {
    return split;
  }
  let unknown = false;
  let searched = 0;
  const grow = (from: number, chosen: readonly Pred[]): Together | undefined => {
    for (let i = from; i <= conditions.length - (need - chosen.length); i++) {
      if (searched >= MAX_SETS) {
        unknown = true;
        return undefined;
      }
      searched++;
      const next = [...chosen, conditions[i]!];
      const result = satisfiable(and(...next), assume);
      if (result.status === "unknown") {
        unknown = true;
        continue;
      }
      if (result.status === "no") {
        continue;
      }
      if (next.length === need) {
        return result;
      }
      const found = grow(i + 1, next);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  return grow(0, []) ?? { status: unknown ? "unknown" : "no" };
}

/**
 * Counts the conditions in groups that share no state, directly or through an assumption, so
 * that each group is searched on its own. The most of a group that can hold together add up.
 */
function apart(conditions: readonly Pred[], need: number, assume: readonly Pred[]): Together {
  const groups: { terms: Set<Term>; conditions: Pred[] }[] = [];
  for (const condition of conditions) {
    const terms = new Set(
      [condition, ...relevantTo([condition], assume)].flatMap((p) => termsOf(p))
    );
    const meets = (other: Set<Term>) =>
      [...terms].some((a) => other.has(a) || [...other].some((b) => kindsExclude(a, b)));
    const joined = groups.filter((group) => meets(group.terms));
    const merged = {
      terms     : new Set([...terms, ...joined.flatMap((group) => [...group.terms])]),
      conditions: [...joined.flatMap((group) => group.conditions), condition],
    };
    groups.splice(0, groups.length, ...groups.filter((group) => !joined.includes(group)), merged);
  }
  if (groups.length < 2) {
    return { status: "unknown" };
  }
  let reached = 0;
  let exact = true;
  const witness = new Map<Term, unknown>();
  for (const group of groups) {
    let most = 0;
    for (let k = 1; k <= Math.min(group.conditions.length, need); k++) {
      const result = atLeastTogether(group.conditions, k, assume);
      if (result.status !== "yes") {
        exact &&= result.status === "no";
        break;
      }
      most = k;
      result.witness.forEach((value, term) => witness.set(term, value));
    }
    reached += most;
    if (reached >= need) {
      return { status: "yes", witness };
    }
  }
  return { status: exact ? "no" : "unknown" };
}

/** Splits a family's full id pattern at its `*`. */
function patternParts(family: FamilyDef): [string, string] {
  const [head, tail = ""] = nodeId({ scope: family.scope, key: family.pattern }).split("*");
  return [head, tail];
}

/** Answers whether two families can give a member of each one id, by the solver. */
function membersMeet(frame: Frame, a: FamilyDef, b: FamilyDef) {
  const present = [a.present, b.present].flatMap((pred) => (pred === undefined ? [] : [pred]));
  if (a.members === b.members) {
    return satisfiable(and(nonEmpty(a.members), ...present), frame.assume).status;
  }
  const type = a.members.type;
  const probe = state("unique-keys.member", optional(type.t === "set" ? type.of : type));
  return satisfiable(
    and(memberOf(probe, a.members), memberOf(probe, b.members), ...present),
    frame.assume
  ).status;
}

/**
 * Checks that no two nodes can share an id. A family member's id is its family's pattern with
 * the member's id in place of `*`, so a plain node or another family's members can take the same
 * id. Where only the alphabet of member ids could decide it, the clash is unverified.
 */
export function checkUniqueKeys(
  frame: Frame,
  rule: Extract<Rule, { kind: "unique-keys" }>
): Finding[] {
  const { model } = frame;
  const violated = [
    ...model.problems.filter((problem) => problem.includes("appears twice")),
    ...model.repeatedKeys,
  ];
  const unverified: string[] = [];
  const given = new Set<string>();
  // two controls clash only where both can exist, so each clash carries their conditions
  const record = (status: "yes" | "no" | "unknown", message: string, claims: string[] = []) => {
    if (status === "yes") {
      violated.push(message);
      claims.forEach((claim) => given.add(claim));
    } else if (status === "unknown") {
      unverified.push(`${message}, which could not be decided`);
    } else {
      claims.forEach((claim) => given.add(claim));
    }
  };
  const meet = (existence: Existence) =>
    isUnstated(existence)
      ? "unknown"
      : existence === undefined
        ? "yes"
        : satisfiable(existence, frame.assume).status;
  for (const family of model.families) {
    const pattern = nodeId({ scope: family.scope, key: family.pattern });
    const where = `the family ${pattern}`;
    for (const [id, node] of model.nodes) {
      const member = familyMember(family, id);
      if (member !== undefined) {
        const claims = [...(node.present === undefined ? [] : [presentId(id)]), presentId(pattern)];
        record(
          meet(both(node.present, familyExistence(family, member))),
          `the node ${id} has the id that the member ${member} of ${where} has`,
          claims
        );
      }
    }
  }
  model.families.forEach((a, i) => {
    for (const b of model.families.slice(i + 1)) {
      // one pattern in one scope is reported when the second family is added
      if (a.scope === b.scope && a.pattern === b.pattern) {
        continue;
      }
      const [headA, tailA] = patternParts(a);
      const [headB, tailB] = patternParts(b);
      const where = `the families ${a.pattern} in ${a.scope} and ${b.pattern} in ${b.scope}`;
      if (headA === headB && tailA === tailB) {
        const claims = [a, b].flatMap((family) =>
          family.present === undefined
            ? []
            : [presentId(nodeId({ scope: family.scope, key: family.pattern }))]
        );
        record(membersMeet(frame, a, b), `${where} give their members the same ids`, claims);
      } else if (
        (headA.startsWith(headB) || headB.startsWith(headA)) &&
        (tailA.endsWith(tailB) || tailB.endsWith(tailA))
      ) {
        unverified.push(
          `${where} can give two members one id only if a member id holds the text between them`
        );
      }
    }
  });
  const claims = given.size > 0 ? { given: [...given] } : {};
  if (violated.length === 0 && unverified.length === 0) {
    // a proof reads every node's id, so a fault in a node's declaration withdraws it
    const ids = [...model.nodes.keys()];
    return [
      {
        ...claims,
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: "nodes",
        message: `${ids.length} node keys are unique within their scopes`,
      },
    ];
  }
  const finding = (status: Status) => (message: string) =>
    ({
      ...(status === "violated" ? claims : {}),
      rule: rule.id,
      status,
      tier   : "static",
      subject: "nodes",
      message,
    }) as const;
  return [...violated.map(finding("violated")), ...unverified.map(finding("unverified"))];
}
