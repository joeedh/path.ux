import { type Finding, type Frame } from "./check_frame";
import { actionText, judgeBindings } from "./keys";
import { hasEvent } from "./machine";
import { implId, type Rule } from "./model";

export function checkDeadBindings(
  frame: Frame,
  rule: Extract<Rule, { kind: "no-dead-bindings" }>
): Finding[] {
  const out: Finding[] = [];
  for (const chain of frame.model.chains.values()) {
    // an inert binding reads as one that runs code of its own, in this rule as in every static one
    const verdicts = judgeBindings(frame.model, chain.scope, [
      ...frame.profile.assume,
      ...frame.assume,
    ]).filter((entry) => entry.candidate.borrowedFrom === undefined);
    for (const { candidate, verdict, hiddenBy, reason } of verdicts) {
      const subject = `${chain.scope}: ${candidate.chord}`;
      if (verdict === "dead") {
        const by =
          hiddenBy.length === 0
            ? "the keymap's condition can never hold"
            : `${hiddenBy
                .map(
                  (other) => `keymap ${other.keymap} binds ${other.chord} to ${actionText(other)}`
                )
                .join(", and ")} first`;
        out.push({
          rule  : rule.id,
          status: "violated",
          tier  : "static",
          subject,
          message: `${candidate.command ?? candidate.chord} in keymap ${candidate.keymap} can never run: ${by}`,
        });
      } else if (verdict === "unknown") {
        out.push({
          rule  : rule.id,
          status: "unverified",
          tier  : "static",
          subject,
          message: `could not decide whether ${candidate.command ?? candidate.chord} in keymap ${candidate.keymap} can run: ${reason}`,
        });
      }
    }
    if (verdicts.every((entry) => entry.verdict === "live")) {
      out.push({
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: chain.scope,
        message: `each of ${verdicts.length} binding(s) reachable from ${chain.scope} can run`,
      });
    }
  }
  return out;
}

export function checkBorrowedKeys(
  frame: Frame,
  rule: Extract<Rule, { kind: "no-borrowed-keys" }>
): Finding[] {
  const out: Finding[] = [];
  for (const chain of frame.model.chains.values()) {
    const assume = [...frame.profile.assume, ...frame.assume];
    const borrowed = judgeBindings(frame.model, chain.scope, assume).filter(
      (entry) => entry.candidate.borrowedFrom !== undefined && entry.verdict !== "dead"
    );
    for (const { candidate, verdict, reason } of borrowed) {
      const runs = `${candidate.chord} pressed in ${chain.scope} runs ${actionText(candidate)} from the keymap of ${candidate.borrowedFrom}`;
      out.push({
        rule   : rule.id,
        status : verdict === "live" ? "violated" : "unverified",
        tier   : "static",
        subject: `${chain.scope}: ${candidate.chord}`,
        message:
          verdict === "live"
            ? runs
            : `could not decide whether ${runs}${reason === undefined ? "" : `: ${reason}`}`,
      });
    }
    if (borrowed.length === 0) {
      out.push({
        rule   : rule.id,
        status : "proved",
        tier   : "static",
        subject: chain.scope,
        message: `no key pressed in ${chain.scope} reaches another editor's keymap`,
      });
    }
  }
  return out;
}

export function checkConsistentChords(
  frame: Frame,
  rule: Extract<Rule, { kind: "consistent-chords" }>
): Finding[] {
  const chordsByScope = new Map<string, string>();
  let undecided = false;
  for (const impl of frame.model.implementations) {
    const command = impl.actions[rule.action];
    if (impl.protocol.name !== rule.protocol || command === undefined) {
      continue;
    }
    // only a binding that can run from the editor counts as the editor's key for the action
    const entries = judgeBindings(frame.model, impl.scope, frame.assume)
      .filter((entry) => entry.verdict !== "dead" && entry.candidate.borrowedFrom === undefined)
      .filter((entry) => entry.candidate.command === command)
      .filter((entry) => hasEvent(frame.profile, `key:${entry.candidate.chord}`));
    undecided ||= entries.some((entry) => entry.verdict === "unknown");
    const chords = entries.map((entry) => entry.candidate.chord).sort();
    chordsByScope.set(implId(impl), [...new Set(chords)].join(", ") || "(no hotkey)");
  }

  const distinct = new Set(chordsByScope.values());
  const subject = `${rule.protocol}.${rule.action}`;
  if (undecided) {
    return [
      {
        rule  : rule.id,
        status: "unverified",
        tier  : "static",
        subject,
        message: "could not decide whether some of the editors' bindings can run",
      },
    ];
  }
  if (distinct.size <= 1) {
    return [
      {
        rule  : rule.id,
        status: "proved",
        tier  : "static",
        subject,
        message: `${chordsByScope.size} editor(s) agree on ${[...distinct][0] ?? "(none)"}`,
      },
    ];
  }
  const detail = [...chordsByScope].map(([scope, chords]) => `${scope}: ${chords}`).join("; ");
  return [
    {
      rule  : rule.id,
      status: "violated",
      tier  : "static",
      subject,
      message: `editors bind different keys: ${detail}`,
    },
  ];
}
