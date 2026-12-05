import { type Finding, type Frame, definitionPred, profileId, restsOn } from "./check_frame";
import { type Profile } from "./machine";
import { familyMember, nodeId, type Model, type Rule, type Snapshot } from "./model";
import { always, evalRecorded, not, predText, termsOf } from "./predicate";
import { implies, satisfiable, witnessText } from "./solve";
import { type TraceEvent } from "./trace";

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
