import { type Finding, type Frame } from "./check_frame";
import { familyMember, nodeId, type Model, type Rule, type Snapshot } from "./model";
import { readableIn } from "./presence";

/** A control that names a command: a plain node, or one member of a family. */
interface Offer {
  readonly id: string;
  readonly command: string;
  readonly member: boolean;
}

/**
 * The command each recorded control offers, by node id. A control that fits more than one
 * declaration offers nothing for certain and is listed in `unclear` with the reason.
 */
function offersIn(
  model: Model,
  snapshot: Snapshot | undefined
): { readonly offers: Offer[]; readonly unclear: Map<string, string> } {
  const offers: Offer[] = [];
  const unclear = new Map<string, string>();
  for (const [id, node] of model.nodes) {
    if (node.command !== undefined) {
      offers.push({ id, command: node.command, member: false });
    }
  }
  for (const family of model.families) {
    if (family.command === undefined) {
      continue;
    }
    const pattern = nodeId({ scope: family.scope, key: family.pattern });
    const members = [...(snapshot?.nodes.keys() ?? [])].filter(
      (id) => familyMember(family, id) !== undefined
    );
    // a family with no recorded member is spoken about by its pattern
    for (const id of members.length === 0 ? [pattern] : members) {
      const owners = [
        ...(model.nodes.has(id) ? [`the node ${id}`] : []),
        ...model.families
          .filter((other) => other !== family && familyMember(other, id) !== undefined)
          .map((other) => `the family ${nodeId({ scope: other.scope, key: other.pattern })}`),
      ];
      if (owners.length > 0) {
        unclear.set(
          id,
          `${id} also fits ${owners.join(" and ")}, so which command it offers cannot be said`
        );
      } else {
        offers.push({ id, command: family.command, member: true });
      }
    }
  }
  return { offers: offers.filter((offer) => !unclear.has(offer.id)), unclear };
}

/**
 * Compares each drawn control that names a command with the command's own answer, in every
 * recorded state that records both: a control drawn present has to be enabled exactly while its
 * command may run. It reads evidence alone, never `requires`, so it has no static tier. A
 * trace's states record no control's flag, so a snapshot is the one state compared. A family
 * member is never compared, since the snapshot records one answer for the whole family.
 */
export function checkControlsFollow(
  frame: Frame,
  rule: Extract<Rule, { kind: "controls-follow-commands" }>
): Finding[] {
  const { model, evidence } = frame;
  const snapshot = evidence.snapshot;
  const { offers, unclear } = offersIn(model, snapshot);
  const pattern = new Set(
    model.families.map((family) => nodeId({ scope: family.scope, key: family.pattern }))
  );
  const base = (subject: string) => ({ rule: rule.id, subject }) as const;
  const out: Finding[] = [...unclear].map(([id, why]) => ({
    ...base(id),
    status : "unverified",
    tier   : "snapshot",
    message: why,
  }));
  // with no snapshot there is nothing to compare, which one finding says for every control
  if (snapshot === undefined) {
    return [
      {
        ...base("controls"),
        status : "unverified",
        tier   : "snapshot",
        message: `no snapshot was supplied, so none of ${offers.length} control(s) that name a command was compared with it`,
      },
    ];
  }
  for (const { id, command, member } of offers) {
    const drawn = snapshot.nodes.get(id);
    const answer = snapshot.commands.get(command);
    const never = (why: string): Finding => ({
      ...base(id),
      status : "unverified",
      tier   : "snapshot",
      message: `never compared with ${command}: ${why}`,
    });
    if (drawn === undefined && pattern.has(id)) {
      out.push(never("the snapshot records no member of the family"));
    } else if (drawn === undefined || !drawn.present) {
      out.push(never("the snapshot does not show the control"));
    } else if (!readableIn(model, snapshot, id)) {
      out.push(never("the snapshot lists it in a scope it does not name as open"));
    } else if (member) {
      out.push(
        never(`the snapshot records the answer of ${command} for the family, not for this member`)
      );
    } else if (answer === undefined) {
      out.push(never(`the snapshot records no answer for ${command}`));
    } else if (answer.pending === true) {
      out.push(never(`the app has asked whether ${command} may run and has no answer yet`));
    } else if (drawn.enabled === answer.enabled) {
      out.push({
        ...base(id),
        status : "observed",
        tier   : "snapshot",
        message: `drawn ${drawn.enabled ? "enabled" : "disabled"} as ${command} ${answer.enabled ? "may run" : "refuses"}, in 1 recorded state`,
      });
    } else {
      const refusal = answer.refusal === undefined ? "" : `: ${answer.refusal}`;
      out.push({
        ...base(id),
        status : "violated",
        tier   : "snapshot",
        message: drawn.enabled
          ? `in the snapshot, drawn enabled while ${command} refuses${refusal}`
          : `in the snapshot, drawn disabled while ${command} may run`,
      });
    }
  }
  return out;
}
