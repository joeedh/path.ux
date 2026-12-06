import {
  type Evidence,
  type Finding,
  type Frame,
  definitionPred,
  profileId,
  restsOn,
} from "./check_frame";
import { type Profile } from "./machine";
import { familyMember, nodeId, type Model, type Rule, type Snapshot } from "./model";
import {
  always,
  evalRecorded,
  isUnset,
  not,
  predText,
  termsOf,
  validateTerm,
  type Term,
} from "./predicate";
import { implies, kindsExclude, satisfiable, witnessText } from "./solve";
import { type TraceEvent } from "./trace";
import { typeText } from "./types";

/** Tests each definition against a snapshot, as an invariant is tested. */
export function definitionsInSnapshot(model: Model, snapshot: Snapshot): Finding[] {
  return model.definitions.flatMap((definition): Finding[] => {
    const ok = evalRecorded(definitionPred(definition), snapshot.values);
    if (ok === undefined) {
      return [];
    }
    const { term, is } = definition;
    return [
      {
        rule   : `definition:${term.path}`,
        status : ok ? "observed" : "violated",
        tier   : "snapshot",
        subject: term.path,
        message: ok
          ? `agrees with ${predText(is)} in this snapshot`
          : `is ${String(snapshot.values.get(term))} in this snapshot, and ${predText(is)} disagrees`,
      },
    ];
  });
}

/** Tests the profile's assumptions on the facts of every recorded input that has facts. */
export function profileInTrace(profile: Profile, trace: readonly TraceEvent[]): Finding[] {
  if (profile.assume.length === 0) {
    return [];
  }
  const rule = profileId(profile);
  const out: Finding[] = [];
  let checked = 0;
  trace.forEach((event, i) => {
    for (const pred of profile.assume) {
      const ok = evalRecorded(pred, event.facts);
      checked += ok === undefined ? 0 : 1;
      if (ok === false) {
        out.push({
          rule,
          status : "violated",
          tier   : "trace",
          subject: `input ${i} (${event.input})`,
          message: `${predText(pred)} does not hold of the input's facts`,
        });
      }
    }
  });
  if (out.length === 0 && checked > 0) {
    out.push({
      rule,
      status : "observed",
      tier   : "trace",
      subject: profile.name,
      message: `the ${profile.name} profile's assumptions held in each of ${checked} test(s)`,
    });
  }
  return out;
}

export function checkEnabled(frame: Frame, rule: Extract<Rule, { kind: "enabled" }>): Finding {
  const command = frame.model.commands.get(rule.command);
  const base = { rule: rule.id, subject: rule.command };
  const wanted = rule.expect ? "enabled" : "disabled";

  if (command === undefined) {
    return { ...base, status: "violated", tier: "static", message: "the command is not known" };
  }
  if (satisfiable(rule.when, frame.assume).status === "no") {
    return {
      ...base,
      status : "unverified",
      tier   : "static",
      message: `${predText(rule.when)} can never hold, so the rule says nothing`,
    };
  }

  if (!command.opaque) {
    const requires = command.requires ?? always;
    const goal = rule.expect ? requires : not(requires);
    const proved = { ...base, status: "proved", tier: "static" } as const;
    const message = `${wanted} whenever ${predText(rule.when)}`;
    if (implies(rule.when, goal).status === "holds") {
      return { ...proved, message };
    }
    const result = implies(rule.when, goal, frame.assume);
    if (result.status === "holds") {
      return { ...proved, message, given: restsOn(frame, [rule.when, goal]) };
    }
    if (result.status === "fails") {
      return {
        ...base,
        status : "violated",
        tier   : "static",
        message: `not ${wanted} when ${witnessText(result.witness)}`,
      };
    }
    return { ...base, status: "unverified", tier: "static", message: result.reason };
  }

  // an opaque availability check can only be compared with what a running app reports
  const snapshot = frame.evidence.snapshot;
  if (snapshot === undefined) {
    return {
      ...base,
      status : "unverified",
      tier   : "static",
      message: "availability is decided in opaque code, and no snapshot was supplied",
    };
  }
  const applies = evalRecorded(rule.when, snapshot.values);
  if (applies !== true) {
    const missing = termsOf(rule.when)
      .filter((term) => !snapshot.values.has(term))
      .map((term) => term.path);
    return {
      ...base,
      status : "unverified",
      tier   : "snapshot",
      message:
        applies === false
          ? "the snapshot is not in a state the rule speaks about"
          : `the snapshot does not record ${missing.join(", ")}, so whether the rule speaks about it is unknown`,
    };
  }
  // the command's own answer is read, and so is the flag of each drawn node that offers it,
  // family members included. A node more than one declaration can name is nobody's for certain
  const { model } = frame;
  const state = snapshot.commands.get(rule.command);
  const faults: string[] = [];
  if (state !== undefined && state.enabled !== rule.expect) {
    faults.push(`not ${wanted} in this snapshot${state.refusal ? `: ${state.refusal}` : ""}`);
  }
  const offered: string[] = [];
  const unclear: string[] = [];
  for (const [id, node] of snapshot.nodes) {
    const plain = model.nodes.get(id);
    const owners = [
      ...(plain === undefined ? [] : [{ name: `the node ${id}`, command: plain.command }]),
      ...model.families
        .filter((family) => familyMember(family, id) !== undefined)
        .map((family) => ({
          name   : `the family ${nodeId({ scope: family.scope, key: family.pattern })}`,
          command: family.command,
        })),
    ];
    if (!node.present || !owners.some((owner) => owner.command === rule.command)) {
      continue;
    }
    if (owners.length > 1) {
      unclear.push(
        `the node ${id} fits ${owners.map((owner) => owner.name).join(" and ")}, so whether it offers ${rule.command} cannot be said`
      );
      continue;
    }
    offered.push(id);
    if (node.enabled !== rule.expect) {
      faults.push(`the node ${id} is not ${wanted}${node.refusal ? `: ${node.refusal}` : ""}`);
    }
  }
  if (faults.length === 0 && unclear.length > 0) {
    return { ...base, status: "unverified", tier: "snapshot", message: unclear.join("; ") };
  }
  if (faults.length === 0 && state === undefined) {
    return {
      ...base,
      status : "unverified",
      tier   : "snapshot",
      message: `the snapshot records no answer for ${rule.command}`,
    };
  }
  return {
    ...base,
    status : faults.length === 0 ? "observed" : "violated",
    tier   : "snapshot",
    message:
      faults.length === 0
        ? `${wanted} in this snapshot, and on each of ${offered.length} node(s) that offer it`
        : faults.join("; "),
  };
}

// the ids a value of a term names, as a set or as one optional id
function idsOf(value: unknown): unknown[] {
  if (isUnset(value)) {
    return [];
  }
  return typeof value === "object" && value !== null && Symbol.iterator in value
    ? [...(value as Iterable<unknown>)]
    : [value];
}

/**
 * Lists the terms whose declared types the evidence refutes, in a snapshot or in the state or
 * facts of a traced input. A term refutes its type with a value outside it, and two terms refute
 * theirs by holding one id while their kinds exclude each other, which is also reported.
 */
export function refutedTypes(evidence: Evidence): { terms: Set<Term>; findings: Finding[] } {
  const maps: (readonly [ReadonlyMap<Term, unknown>, "snapshot" | "trace", string])[] = [
    ...(evidence.snapshot === undefined
      ? []
      : [[evidence.snapshot.values, "snapshot", "the snapshot"] as const]),
    ...(evidence.trace ?? []).flatMap((event, i) => {
      const at = `input ${i} (${event.input})`;
      return [
        [event.before.values, "trace", `the state before ${at}`] as const,
        [event.after.values, "trace", `the state after ${at}`] as const,
        ...(event.facts === undefined
          ? []
          : [[event.facts, "trace", `the facts of ${at}`] as const]),
      ];
    }),
  ];
  const terms = new Set<Term>();
  const findings: Finding[] = [];
  for (const [values, tier, where] of maps) {
    const held = [...values].filter(([term, value]) => {
      if (validateTerm(term, value) !== undefined) {
        terms.add(term);
        return false;
      }
      return true;
    });
    held.forEach(([a, va], i) => {
      for (const [b, vb] of held.slice(i + 1)) {
        const shared = kindsExclude(a, b)
          ? idsOf(va).find((id) => idsOf(vb).includes(id))
          : undefined;
        if (shared !== undefined) {
          terms.add(a).add(b);
          findings.push({
            rule  : "conformance.kinds",
            status: "violated",
            tier,
            subject: `${a.path}, ${b.path}`,
            message: `in ${where}, ${String(shared)} is held by ${a.path}: ${typeText(a.type)} and by ${b.path}: ${typeText(b.type)}, whose kinds exclude each other`,
          });
        }
      }
    });
  }
  return { terms, findings };
}

/**
 * Tests what the model declares about dispatch against the evidence. A command that is not
 * opaque is enabled exactly when its `requires` holds, in a snapshot and in every traced state,
 * and a press on a control runs the command the control declares.
 */
export function dispatchInEvidence(model: Model, evidence: Evidence): Finding[] {
  const out: Finding[] = [];
  const states: (readonly [
    ReadonlyMap<Term, unknown>,
    ReadonlyMap<string, boolean>,
    "snapshot" | "trace",
    string,
  ])[] = [
    ...(evidence.snapshot === undefined
      ? []
      : [
          [
            evidence.snapshot.values,
            new Map([...evidence.snapshot.commands].map(([id, s]) => [id, s.enabled])),
            "snapshot",
            "the snapshot",
          ] as const,
        ]),
    ...(evidence.trace ?? []).flatMap((event, i) => [
      [event.before.values, event.before.enabled, "trace", `the state before input ${i}`] as const,
      [event.after.values, event.after.enabled, "trace", `the state after input ${i}`] as const,
    ]),
  ];
  for (const [values, enabled, tier, where] of states) {
    for (const [id, on] of enabled) {
      const def = model.commands.get(id);
      const holds =
        def === undefined || def.opaque ? undefined : evalRecorded(def.requires ?? always, values);
      if (holds !== undefined && holds !== on) {
        out.push({
          rule  : "conformance.requires",
          status: "violated",
          tier,
          subject: id,
          message: `${id} is ${on ? "enabled" : "disabled"} in ${where}, and its requires ${predText(def?.requires ?? always)} ${holds ? "holds" : "fails"} there`,
        });
      }
    }
  }
  (evidence.trace ?? []).forEach((event, i) => {
    const node = event.input.startsWith("click ") ? event.input.slice(6) : undefined;
    const family =
      node === undefined
        ? undefined
        : model.families.find((f) => familyMember(f, node) !== undefined);
    const declared =
      node === undefined ? undefined : (model.nodes.get(node)?.command ?? family?.command);
    if (event.command !== undefined && declared !== undefined && declared !== event.command) {
      out.push({
        rule   : "conformance.controls",
        status : "violated",
        tier   : "trace",
        subject: node ?? event.input,
        message: `input ${i} (${event.input}) reached ${event.command}, and the control declares ${declared}`,
      });
    }
  });
  return out;
}
