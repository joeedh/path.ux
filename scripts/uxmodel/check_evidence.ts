import {
  type Evidence,
  type Finding,
  type Frame,
  definitionPred,
  profileId,
  requiresId,
  restsOn,
} from "./check_frame";
import { concernsOf, familyToken } from "./check_touch";
import { existence, familyOf, isUnstated, presentId, readableIn } from "./presence";
import { everyInstance } from "./instances";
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
import { openAfter, openBefore } from "./trace_settle";
import { typeText } from "./types";

/**
 * Tests each definition against a snapshot, as an invariant is tested, leaving out the terms in
 * `skip`. A definition of a term of an instanced scope that the snapshot cannot evaluate tested
 * nothing, and says so.
 */
export function definitionsInSnapshot(
  model: Model,
  snapshot: Snapshot,
  skip: ReadonlyMap<Term, string> = new Map()
): Finding[] {
  return model.definitions.flatMap((definition): Finding[] => {
    const { term, is } = definition;
    if (skip.has(term)) {
      return [];
    }
    const ok = evalRecorded(definitionPred(definition), snapshot.values);
    if (ok === undefined) {
      return term.instanceOf === undefined
        ? []
        : [
            {
              rule   : `definition:${term.path}`,
              status : "unverified",
              tier   : "snapshot",
              subject: term.path,
              message: `tested nothing: the snapshot records no value of ${termsOf(
                definitionPred(definition)
              )
                .filter((t) => !snapshot.values.has(t))
                .map((t) => t.path)
                .join(", ")} for this instance`,
            },
          ];
    }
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
  if (state?.pending === true) {
    return {
      ...base,
      status : "unverified",
      tier   : "snapshot",
      message: `the app has asked whether ${rule.command} may run and has no answer yet, so nothing was compared`,
    };
  }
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
    if (
      !node.present ||
      !readableIn(model, snapshot, id) ||
      !owners.some((owner) => owner.command === rule.command)
    ) {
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
  // a state that had not settled still refutes a type, which only withdraws, and carries why
  const maps: (readonly [
    ReadonlyMap<Term, unknown>,
    "snapshot" | "trace",
    string,
    string | undefined,
  ])[] = [
    ...(evidence.snapshot === undefined
      ? []
      : [[evidence.snapshot.values, "snapshot", "the snapshot", undefined] as const]),
    ...(evidence.trace ?? []).flatMap((event, i) => {
      const at = `input ${i} (${event.input})`;
      return [
        [event.before.values, "trace", `the state before ${at}`, openBefore(event)] as const,
        [event.after.values, "trace", `the state after ${at}`, openAfter(event)] as const,
        ...(event.facts === undefined
          ? []
          : [[event.facts, "trace", `the facts of ${at}`, undefined] as const]),
      ];
    }),
  ];
  const terms = new Set<Term>();
  const findings: Finding[] = [];
  for (const [values, tier, where, open] of maps) {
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
          const said = `in ${where}, ${String(shared)} is held by ${a.path}: ${typeText(a.type)} and by ${b.path}: ${typeText(b.type)}, whose kinds exclude each other`;
          findings.push({
            rule  : "conformance.kinds",
            status: open === undefined ? "violated" : "unverified",
            tier,
            subject: `${a.path}, ${b.path}`,
            message: open === undefined ? said : `${said}, but ${open}`,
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
    (string | undefined)?,
  ])[] = [
    ...(evidence.snapshot === undefined
      ? []
      : [
          [
            evidence.snapshot.values,
            new Map(
              [...evidence.snapshot.commands]
                .filter(([, s]) => s.pending !== true)
                .map(([id, s]) => [id, s.enabled])
            ),
            "snapshot",
            "the snapshot",
          ] as const,
        ]),
    ...(evidence.trace ?? []).flatMap((event, i) => [
      [
        event.before.values,
        event.before.enabled,
        "trace",
        `the state before input ${i}`,
        openBefore(event),
      ] as const,
      [
        event.after.values,
        event.after.enabled,
        "trace",
        `the state after input ${i}`,
        openAfter(event),
      ] as const,
    ]),
  ];
  for (const [values, enabled, tier, where, open] of states) {
    for (const [id, on] of enabled) {
      const def = model.commands.get(id);
      const holds =
        def === undefined || def.opaque ? undefined : evalRecorded(def.requires ?? always, values);
      const said = `${id} is ${on ? "enabled" : "disabled"} in ${where}, and its requires ${predText(def?.requires ?? always)} ${holds ? "holds" : "fails"} there`;
      if (holds !== undefined && holds !== on && open !== undefined) {
        out.push({
          rule  : "conformance.requires",
          status: "unverified",
          tier,
          subject: id,
          message: `${said}, but ${open}`,
        });
      } else if (holds !== undefined && holds !== on) {
        out.push({
          rule  : "conformance.requires",
          status: "violated",
          tier,
          subject: id,
          breaks : [requiresId(id)],
          message: said,
        });
      }
    }
  }
  // a command whose answer is pending says nothing about its requires
  for (const [id, state] of evidence.snapshot?.commands ?? []) {
    if (state.pending === true && model.commands.get(id)?.opaque === false) {
      out.push({
        rule   : "conformance.requires",
        status : "unverified",
        tier   : "snapshot",
        subject: id,
        message: `the app has asked whether ${id} may run and has no answer yet, so its requires was not compared in the snapshot`,
      });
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

/**
 * Checks the declared presence of controls against the evidence: in a snapshot and in every
 * traced state, a control the evidence lists exists exactly where its condition holds, and a
 * family member exactly where the family's condition holds and the set holds the member. The
 * evidence lists a control only while its scope is shown, so one left out is not compared, and
 * neither is one a snapshot lists in a scope it does not name as open.
 */
export function presenceInEvidence(model: Model, evidence: Evidence): Finding[] {
  const rule = "conformance.presence";
  const states: (readonly [
    ReadonlyMap<Term, unknown>,
    ReadonlyMap<string, boolean>,
    string,
    (string | undefined)?,
  ])[] = [];
  const snapshot = evidence.snapshot;
  if (snapshot !== undefined) {
    const shown = [...snapshot.nodes].filter(([id]) => readableIn(model, snapshot, id));
    states.push([
      snapshot.values,
      new Map(shown.map(([id, s]) => [id, s.present])),
      "the snapshot",
    ]);
  }
  // each instance a traced state records is read as that instance sees it
  (evidence.trace ?? []).forEach((event, i) => {
    for (const [side, recorded] of [
      ["before", event.before],
      ["after", event.after],
    ] as const) {
      for (const { label, state } of everyInstance(model, recorded)) {
        const where = label === undefined ? "" : ` in ${label}`;
        states.push([
          state.values,
          state.present ?? new Map(),
          `the state ${side} input ${i}${where}`,
          side === "before" ? openBefore(event) : openAfter(event),
        ]);
      }
    }
  });
  const out: Finding[] = [];
  const decided = new Set<string>();
  // a control that differed from its condition in a state that had not settled, reported once
  const doubted = new Set<string>();
  let checked = 0;
  for (const [values, present, where, open] of states) {
    for (const [id, exists] of present) {
      const condition = existence(model, id, values);
      if (condition === undefined || decided.has(id)) {
        continue;
      }
      const tier = where === "the snapshot" ? "snapshot" : "trace";
      const said = `${id} is ${exists ? "present" : "absent"} in ${where}`;
      if (isUnstated(condition)) {
        decided.add(id);
        out.push({
          rule,
          status: "unverified",
          tier,
          subject: id,
          message: `${said}, and when it exists cannot be said: ${condition.unstated}`,
        });
        continue;
      }
      const holds = evalRecorded(condition, values);
      if (holds === undefined) {
        decided.add(id);
        out.push({
          rule,
          status: "unverified",
          tier,
          subject: id,
          message: `${said}, and its condition ${predText(condition)} reads state that was not recorded there`,
        });
      } else if (holds !== exists && open !== undefined) {
        if (!doubted.has(id)) {
          doubted.add(id);
          out.push({
            rule,
            status: "unverified",
            tier,
            subject: id,
            message: `${said}, and its condition ${predText(condition)} ${holds ? "holds" : "fails"} there, but ${open}`,
          });
        }
      } else if (holds !== exists) {
        decided.add(id);
        const found = model.nodes.has(id) ? undefined : familyOf(model, id);
        const pattern =
          found === undefined
            ? []
            : [presentId(nodeId({ scope: found.family.scope, key: found.family.pattern }))];
        const finding: Finding = {
          rule,
          status: "violated",
          tier,
          subject: id,
          message: `${said}, and its condition ${predText(condition)} ${holds ? "holds" : "fails"} there`,
          breaks : [presentId(id), ...pattern],
        };
        const families = model.families.filter((family) => familyMember(family, id) !== undefined);
        concernsOf.set(finding, [
          ...(model.nodes.has(id) ? [`node:${id}#present`] : []),
          ...families.map((family) => `${familyToken(family)}#present`),
        ]);
        out.push(finding);
      } else {
        checked++;
      }
    }
  }
  if (out.length === 0 && checked > 0) {
    out.push({
      rule,
      status : "observed",
      tier   : snapshot !== undefined && evidence.trace === undefined ? "snapshot" : "trace",
      subject: "presence",
      message: `each control's presence matched its condition, ${checked} time(s)`,
    });
  }
  return out;
}
