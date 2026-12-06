import { type Finding, type Frame, type Status } from "./check_frame";
import { familyMember, nodeId, type FamilyDef, type NodeDef, type Rule } from "./model";
import { and, contains, memberOf, nonEmpty, state, type Pred } from "./predicate";
import { satisfiable } from "./solve";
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
  const byScope = new Map<string, NodeDef[]>();
  for (const node of frame.model.nodes.values()) {
    if (node.roles.includes(rule.role)) {
      byScope.set(node.scope, [...(byScope.get(node.scope) ?? []), node]);
    }
  }
  return [...byScope].map(([scope, nodes]): Finding => {
    const count = nodes.length;
    const base = { rule: rule.id, tier: "static", subject: scope } as const;
    const holds = `holds ${count} control(s) with the role ${rule.role}`;
    const conditional = nodes.flatMap((node) => (node.present === undefined ? [] : [node.present]));
    const fixed = count - conditional.length;
    if (count <= rule.max || fixed > rule.max) {
      const ok = count <= rule.max;
      return {
        ...base,
        status : ok ? "proved" : "violated",
        message: `${holds}${ok ? "" : `, and ${rule.max} fit`}`,
      };
    }
    // only controls that can be present together count, so look for a valid state with too many
    const together = presentTogether(conditional, rule.max - fixed + 1, frame.assume);
    if (together === "yes") {
      return {
        ...base,
        status : "violated",
        message: `${holds}, more than ${rule.max} of them can be present together, and ${rule.max} fit`,
      };
    }
    return together === "no"
      ? {
          ...base,
          status : "proved",
          message: `${holds}, and no more than ${rule.max} of them can be present together`,
        }
      : {
          ...base,
          status : "unverified",
          message: `${holds}, and whether more than ${rule.max} of them can be present together could not be decided`,
        };
  });
}

// the most sets of conditions searched before the answer is left undecided
const MAX_SETS = 1000;

/** Whether `need` of the conditions can hold together in a valid state. */
function presentTogether(
  conditions: readonly Pred[],
  need: number,
  assume: readonly Pred[]
): "yes" | "no" | "unknown" {
  let unknown = false;
  let searched = 0;
  const pick = (from: number, chosen: readonly Pred[]): boolean => {
    if (chosen.length === need) {
      searched++;
      const status = satisfiable(and(...chosen), assume).status;
      unknown ||= status === "unknown";
      return status === "yes";
    }
    for (let i = from; i <= conditions.length - (need - chosen.length); i++) {
      if (searched >= MAX_SETS) {
        unknown = true;
        return false;
      }
      if (pick(i + 1, [...chosen, conditions[i]!])) {
        return true;
      }
    }
    return false;
  };
  if (pick(0, [])) {
    return "yes";
  }
  return unknown ? "unknown" : "no";
}

/** Splits a family's full id pattern at its `*`. */
function patternParts(family: FamilyDef): [string, string] {
  const [head, tail = ""] = nodeId({ scope: family.scope, key: family.pattern }).split("*");
  return [head, tail];
}

/** Answers whether two families can give a member of each one id, by the solver. */
function membersMeet(frame: Frame, a: FamilyDef, b: FamilyDef) {
  if (a.members === b.members) {
    return satisfiable(nonEmpty(a.members), frame.assume).status;
  }
  const type = a.members.type;
  const probe = state("unique-keys.member", optional(type.t === "set" ? type.of : type));
  return satisfiable(and(memberOf(probe, a.members), memberOf(probe, b.members)), frame.assume)
    .status;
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
  const record = (status: "yes" | "no" | "unknown", message: string) => {
    if (status === "yes") {
      violated.push(message);
    } else if (status === "unknown") {
      unverified.push(`${message}, which could not be decided`);
    }
  };
  for (const family of model.families) {
    const where = `the family ${nodeId({ scope: family.scope, key: family.pattern })}`;
    for (const id of model.nodes.keys()) {
      const member = familyMember(family, id);
      if (member !== undefined) {
        const status = satisfiable(contains(family.members, member), frame.assume).status;
        record(status, `the node ${id} has the id that the member ${member} of ${where} has`);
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
        record(membersMeet(frame, a, b), `${where} give their members the same ids`);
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
  if (violated.length === 0 && unverified.length === 0) {
    return [
      {
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: "nodes",
        message: `${model.nodes.size} node keys are unique within their scopes`,
      },
    ];
  }
  const finding = (status: Status) => (message: string) =>
    ({ rule: rule.id, status, tier: "static", subject: "nodes", message }) as const;
  return [...violated.map(finding("violated")), ...unverified.map(finding("unverified"))];
}
