import { type Finding } from "./check";
import { commandWritesId, handlerWritesId } from "./check_frame";
import { keyCandidates, normalizeChord } from "./keys";
import { DeclaredWrites, RestoringRows } from "./library";
import { startCommand, stepCheck, type MachineStep } from "./machine";
import { type Model } from "./model";
import { always, evalRecorded, predText, termsOf, type Pred, type Term } from "./predicate";
import { exclusiveGestures } from "./trace_gestures";
import {
  copyOf,
  evalTraceRule,
  noRowMatched,
  rowHandler,
  straySurface,
  strayText,
  UNNAMED_ROW,
} from "./trace_rules";
import { compareStates } from "./trace_values";

/** Holds what a host could observe about itself at one moment. */
export interface TraceState {
  readonly values: ReadonlyMap<Term, unknown>;
  /** Whether each command would run. */
  readonly enabled: ReadonlyMap<string, boolean>;
  /** The node id of the text input that has focus. */
  readonly focus?: string;
  /** The id of the machine that holds the input. */
  readonly owner?: string;
}

/** What the host did with one input, with its state before and after. */
export interface TraceEvent {
  /** The input, as `key <chord>`, `click <node>` or `pointer <event> <node>`. */
  readonly input: string;
  /** The editor scope that was active. */
  readonly scope?: string;
  /** The part of the dispatch that took the input, or `nothing`. */
  readonly takenBy: string;
  readonly command?: string;
  readonly ran: boolean;
  readonly refusal?: string;
  /**
   * The machine row the input fired. Absent with `takenBy` naming a machine, `ran` false and no
   * command, it means no row matched: the machine held the input, stayed where it was, and ran
   * nothing. Absent while something ran, it means the trace does not name the row.
   */
  readonly step?: MachineStep;
  /** The facts the host computed for a pointer event. */
  readonly facts?: ReadonlyMap<Term, unknown>;
  readonly before: TraceState;
  readonly after: TraceState;
  /** The paths of the state whose watchers the host notified during the input. */
  readonly notified: readonly string[];
}

export { canonical, changedPaths, compareStates } from "./trace_values";

interface Tally {
  checked: number;
  readonly faults: string[];
  readonly doubts: string[];
  /** Names declarations the faults may have broken, besides the tally's own rule. */
  readonly breaks: string[];
  /** Names the declarations a fault rests on, keyed by its message. */
  readonly given: Map<string, readonly string[]>;
}

function summarize(
  rule: string,
  subject: string,
  tally: Tally,
  what: string,
  unit = "input(s)"
): Finding[] {
  const out: Finding[] = [];
  const breaks = tally.breaks.length > 0 ? { breaks: [...new Set(tally.breaks)] } : {};
  for (const message of tally.faults) {
    const given = tally.given.get(message);
    out.push({
      rule,
      status: "violated",
      tier  : "trace",
      subject,
      message,
      ...breaks,
      ...(given === undefined ? {} : { given }),
    });
  }
  for (const message of tally.doubts) {
    out.push({ rule, status: "unverified", tier: "trace", subject, message });
  }
  if (out.length === 0 && tally.checked > 0) {
    out.push({
      rule,
      status: "observed",
      tier  : "trace",
      subject,
      message: `${what} in each of ${tally.checked} recorded ${unit}`,
    });
  }
  return out;
}

const tally = (): Tally => ({ checked: 0, faults: [], doubts: [], breaks: [], given: new Map() });

/** Lists the state terms given, with the terms each derived term among them is derived from. */
function closure(model: Model, terms: readonly Term[]): Set<Term> {
  const out = new Set<Term>();
  const queue = [...terms];
  while (queue.length > 0) {
    const term = queue.pop()!;
    if (term.fact || out.has(term)) {
      continue;
    }
    out.add(term);
    const is = model.definitions.find((definition) => definition.term === term)?.is;
    if (is !== undefined) {
      queue.push(...termsOf(is));
    }
  }
  return out;
}

/** What the input tells about the handler of a fired `command:` row, which ran after its guard. */
interface StartHandler {
  /** The terms the handler declares it writes, or `none` when the row runs no handler. */
  readonly writes: readonly Term[] | "none" | undefined;
  /** True when the input changed, or may have changed, state outside both declarations. */
  readonly doubted: boolean;
  /** The terms the command declares it writes. */
  readonly command: readonly Term[] | undefined;
  readonly changed: readonly string[];
}

/**
 * Answers a guard of a `command:` row, which the host reads after the command ran and before the
 * fired row's handler ran, from the state the trace records after both. That state answers only
 * when the handler declares writes that leave what the guard reads alone, the input does not put
 * that declaration in doubt, and the command declares every change the input made to what the
 * guard reads. Otherwise the answer is `hidden`, with the reason.
 */
function startGuard(
  model: Model,
  handler: StartHandler,
  pred: Pred,
  after: ReadonlyMap<Term, unknown>
): boolean | { readonly hidden: string } | undefined {
  const reads = closure(model, termsOf(pred));
  const { writes } = handler;
  if (writes !== "none" && reads.size > 0) {
    const own = writes === undefined ? undefined : closure(model, writes);
    const declared = closure(model, handler.command ?? []);
    const unexplained = [...reads]
      .filter((term) => handler.changed.includes(term.path) && !declared.has(term))
      .map((term) => term.path);
    if (own === undefined) {
      return { hidden: "declares no writes" };
    }
    if ([...reads].some((term) => own.has(term))) {
      return { hidden: "may write what the guard reads" };
    }
    if (handler.doubted) {
      return { hidden: "declares writes that the same input puts in doubt" };
    }
    if (unexplained.length > 0) {
      return {
        hidden: `leaves the guard alone, while ${unexplained.join(", ")} changed and the command does not declare it`,
      };
    }
  }
  return evalRecorded(pred, undefined, after);
}

/** Names the terms a predicate reads that a recorded state lacks. */
function unrecorded(pred: Pred, ...sources: (ReadonlyMap<Term, unknown> | undefined)[]): string {
  return termsOf(pred)
    .filter((term) => !sources.some((source) => source?.has(term)))
    .map((term) => term.path)
    .join(", ");
}

/**
 * Answers which keymap takes a key in one recorded state. Returns `unread` with the missing terms
 * when a keymap condition that has to be read before the answer reads a term not recorded.
 */
function recordedKey(
  model: Model,
  scope: string,
  chord: string,
  values: ReadonlyMap<Term, unknown>
): { keymap?: string; unread?: string } {
  for (const candidate of keyCandidates(model, scope, chord)) {
    const applies = evalRecorded(candidate.when, values);
    if (applies === undefined) {
      return { unread: unrecorded(candidate.when, values) };
    }
    if (applies) {
      return { keymap: candidate.keymap };
    }
  }
  return {};
}

/**
 * Checks a recorded trace against what the model declares. These checks are not house rules:
 * each asks whether the running app did what its own registration said it would.
 */
export function traceFindings(
  model: Model,
  invariants: readonly { readonly id: string; readonly pred: Pred; readonly subject?: string }[],
  trace: readonly TraceEvent[]
): Finding[] {
  const keys = tally();
  const declared = tally();
  const writes = tally();
  const reads = tally();
  const watched = tally();
  const machines = tally();
  const held = new Map(invariants.map((invariant) => [invariant.id, tally()]));
  // one tally for each handler that declares its writes, keyed by the claim's id
  const handlers = new Map<string, { readonly subject: string; readonly tally: Tally }>();
  const derived = new Set(model.definitions.map((definition) => definition.term.path));
  // the state of each copy of a machine, and the machines whose copies could not be told apart
  const machineState = new Map<string, string>();
  const untold = new Set<string>();
  // the machines a step on a surface that does not list them has made unreadable from there
  const malformed = new Set<string>();
  // a command's declaration broken by a change no handler can explain
  const commandClaims: Finding[] = [];

  // two of the checks are trace rules from the library, reported here in this function's words
  const strayWrites = evalTraceRule(model, DeclaredWrites, trace);
  writes.checked = strayWrites.checked;
  for (const hit of strayWrites.hits) {
    const at = `input ${hit.index} (${hit.event.input})`;
    const own = rowHandler(model, hit.event);
    // the row's handler ran with the command, so either may have made the change
    if (own !== undefined) {
      writes.breaks.push(handlerWritesId(own.machine, own.name));
      writes.breaks.push(...(hit.subject === undefined ? [] : [commandWritesId(hit.subject)]));
      writes.faults.push(
        `${at}: ${hit.subject} or the handler ${own.name} of ${own.machine} changed ${hit.changed.join(", ")}, which neither declares`
      );
    } else {
      const message = `${at}: ${hit.subject} changed ${hit.changed.join(", ")}, which it does not declare`;
      writes.faults.push(message);
      if (hit.subject !== undefined) {
        const rule = commandWritesId(hit.subject);
        commandClaims.push({
          rule,
          status : "violated",
          tier   : "trace",
          subject: hit.subject,
          message,
        });
      }
    }
  }
  for (const entry of strayWrites.unattributed) {
    const why =
      entry.handler === UNNAMED_ROW
        ? `the trace does not name the row of ${entry.event.takenBy} that ran with ${entry.subject}`
        : `the handler ${entry.handler} that ran with ${entry.subject} declares no writes`;
    writes.doubts.push(
      `input ${entry.index} (${entry.event.input}): ${entry.changed.join(", ")} changed, and ${why}, so the change is not attributed to ${entry.subject}`
    );
  }
  // a command that declares no writes has nothing to be held to, so its inputs test nothing
  const undeclared = new Map<string, number>();
  for (const event of trace) {
    if (event.command !== undefined && model.commands.get(event.command)?.writes === undefined) {
      undeclared.set(event.command, (undeclared.get(event.command) ?? 0) + 1);
    }
  }
  const gestures = exclusiveGestures(model, trace);
  const unrestored = new Map(
    evalTraceRule(model, RestoringRows, trace).hits.map((hit) => [hit.index, hit])
  );

  trace.forEach((event, i) => {
    const at = `input ${i} (${event.input})`;
    const { changed, missing, compared } = compareStates(event.before, event.after);
    const notCompared = (paths: readonly string[]) =>
      `${paths.join(", ")} ${paths.length === 1 ? "was" : "were"} recorded on one side only and not compared`;

    // the model's own answer to who takes a key has to match what the host did
    if (event.input.startsWith("key ") && event.scope !== undefined) {
      const chord = normalizeChord(event.input.slice(4));
      const hit = recordedKey(model, event.scope, chord, event.before.values);
      const expected =
        event.before.focus !== undefined
          ? `field ${event.before.focus}`
          : event.before.owner !== undefined
            ? `machine ${event.before.owner}`
            : hit.unread !== undefined
              ? undefined
              : hit.keymap === undefined
                ? "nothing"
                : `keymap ${hit.keymap}`;
      if (expected === undefined) {
        keys.doubts.push(
          `${at}: a keymap condition reads ${hit.unread}, which was not recorded, so the model's answer is unknown`
        );
      } else {
        keys.checked++;
        if (expected !== event.takenBy) {
          keys.faults.push(`${at}: the model says ${expected} takes it, and ${event.takenBy} did`);
        }
      }
    }

    // an input counts as a test only where a state was compared: with the state after the
    // previous input, or across an input nothing declared took
    const undeclaredTaker = event.takenBy === "nothing" || event.takenBy.startsWith("raw ");
    let tested = undeclaredTaker && compared > 0;
    const previous = trace[i - 1];
    if (previous !== undefined) {
      const drift = compareStates(previous.after, event.before);
      tested ||= drift.compared > 0;
      if (drift.changed.length > 0) {
        declared.faults.push(`before ${at}: ${drift.changed.join(", ")} changed outside any input`);
      }
      if (drift.missing.length > 0) {
        declared.doubts.push(`before ${at}: ${notCompared(drift.missing)}`);
      }
    }
    if (changed.length > 0 && event.takenBy === "nothing") {
      declared.faults.push(`${at}: ${changed.join(", ")} changed though nothing declared took it`);
    } else if (changed.length > 0 && event.takenBy.startsWith("raw ")) {
      declared.doubts.push(`${at}: ${changed.join(", ")} changed in code the model cannot read`);
    }
    if (missing.length > 0 && undeclaredTaker) {
      declared.doubts.push(`${at}: ${notCompared(missing)}`);
    }
    declared.checked += tested ? 1 : 0;

    // an opaque check that flips while none of its declared reads moved has an undeclared read.
    // The recorded answer is the closed precondition and the code together, so only an input
    // with the precondition holding on both sides says anything about the code
    const opaques = [...model.commands.values()].filter(
      (entry) =>
        entry.opaque &&
        evalRecorded(entry.requires ?? always, event.before.values) === true &&
        evalRecorded(entry.requires ?? always, event.after.values) === true
    );
    // an answer recorded on one side only is no change, and one recorded on neither tests nothing
    let comparedAnswers = false;
    for (const opaque of opaques) {
      const was = event.before.enabled.get(opaque.id);
      const is = event.after.enabled.get(opaque.id);
      if (was === undefined && is === undefined) {
        continue;
      }
      if (was === undefined || is === undefined) {
        reads.doubts.push(
          `${at}: the answer of ${opaque.id} was recorded on one side only and not compared`
        );
        continue;
      }
      comparedAnswers = true;
      const flipped = was !== is;
      const moved = opaque.reads.some((term) => changed.includes(term.path));
      const unread = opaque.reads.filter((term) => missing.includes(term.path));
      if (flipped && !moved && unread.length > 0) {
        reads.doubts.push(
          `${at}: ${opaque.id} changed its answer, and ${notCompared(unread.map((term) => term.path))}`
        );
      } else if (flipped && !moved) {
        reads.faults.push(
          `${at}: ${opaque.id} changed its answer though none of its declared reads changed`
        );
      }
    }
    reads.checked += comparedAnswers ? 1 : 0;

    for (const binding of model.bindings.values()) {
      const path = binding.term.path;
      if (binding.watched && changed.includes(path)) {
        watched.checked++;
        if (!event.notified.includes(path)) {
          watched.faults.push(`${at}: ${path} changed and its watchers were not told`);
        }
      } else if (binding.watched && missing.includes(path) && !event.notified.includes(path)) {
        watched.doubts.push(`${at}: its watchers were not told, and ${notCompared([path])}`);
      }
    }

    // a handler that declares its writes is held to them where no command shares the input
    const own = rowHandler(model, event);
    // a handler's declaration that this input leaves in doubt answers nothing at this input
    let handlerDoubted = false;
    if (own?.writes !== undefined) {
      const id = handlerWritesId(own.machine, own.name);
      const entry = handlers.get(id) ?? {
        subject: `the handler ${own.name} of ${own.machine}`,
        tally  : tally(),
      };
      handlers.set(id, entry);
      const command = event.command === undefined ? undefined : model.commands.get(event.command);
      const allowed = new Set([...own.writes, ...(command?.writes ?? [])].map((term) => term.path));
      const outside = (paths: readonly string[]) =>
        paths.filter((path) => !allowed.has(path) && !derived.has(path));
      const stray = outside(changed);
      const unseen = outside(missing);
      handlerDoubted = stray.length + unseen.length > 0;
      if (stray.length > 0 && event.command !== undefined && command?.writes === undefined) {
        entry.tally.doubts.push(
          `${at}: ${stray.join(", ")} changed, and ${event.command} declares no writes, so the change is not attributed to the handler`
        );
      } else if (stray.length > 0 && event.command === undefined) {
        entry.tally.faults.push(
          `${at}: ${entry.subject} changed ${stray.join(", ")}, which it does not declare`
        );
      } else if (stray.length === 0 && unseen.length > 0) {
        entry.tally.doubts.push(`${at}: ${notCompared(unseen)}`);
      } else if (stray.length === 0) {
        entry.tally.checked++;
      }
    }

    // an input a machine held with no row matching leaves the machine, and state, as they were
    if (noRowMatched(event) && changed.length > 0) {
      const holder = event.takenBy.slice("machine ".length);
      const message = `${at}: ${event.takenBy} took the input with no row, and ${changed.join(", ")} changed`;
      if (malformed.has(holder)) {
        machines.doubts.push(`${message}, after a malformed step of ${holder}`);
      } else {
        machines.faults.push(message);
      }
    }
    if (event.step !== undefined) {
      machines.checked++;
      const def = model.machines.get(event.step.machine);
      const copy = copyOf(model, event.step.machine, event.step.surface);
      const stray = straySurface(model, event);
      if (def === undefined) {
        machines.faults.push(`${at}: the machine ${event.step.machine} is not declared`);
      } else if (stray !== undefined || malformed.has(def.id)) {
        machines.checked--;
        if (!malformed.has(def.id)) {
          malformed.add(def.id);
          machines.doubts.push(
            `${at}: ${strayText(def.id, stray!)}, and no later step of ${def.id} was checked`
          );
        }
      } else if (copy === undefined || untold.has(def.id)) {
        // each copy of a machine is walked apart, so a step that does not say which copy took it
        // leaves where the copies are unknown from there
        machines.checked--;
        if (!untold.has(def.id)) {
          untold.add(def.id);
          machines.doubts.push(
            `${at}: ${def.id} has more than one copy and the step does not say which took it, so where its copies were is not known and no later step of ${def.id} was checked`
          );
        }
      } else {
        // a command: row is taken after its command ran, so its guard reads the state after it,
        // which the trace holds only after the fired row's handler ran as well
        const started = startCommand(event.step.on);
        const does = def.transitions[event.step.row]?.does;
        const handler = does === undefined ? "none" : def.writes?.[does];
        const ran = event.command === undefined ? undefined : model.commands.get(event.command);
        const read: StartHandler = {
          writes : handler,
          doubted: handlerDoubted,
          command: ran?.writes,
          changed,
        };
        let hidden: string | undefined;
        const result = stepCheck(def, machineState.get(copy) ?? def.initial, event.step, (pred) => {
          if (started === undefined) {
            return evalRecorded(pred, event.facts, event.before.values);
          }
          const answer = startGuard(model, read, pred, event.after.values);
          hidden = typeof answer === "object" ? answer.hidden : undefined;
          return typeof answer === "object" ? undefined : answer;
        });
        if (started !== undefined && (started !== event.command || !event.ran)) {
          machines.faults.push(
            `${at}: ${def.id} took ${event.step.on}, and ${started} did not run at the input`
          );
        } else if (result.fault !== undefined) {
          const message = `${at}: ${def.id} ${result.fault}`;
          machines.faults.push(message);
          // a guard read across a handler rests on what the handler declares it writes
          if (started !== undefined && does !== undefined && handler !== undefined) {
            machines.given.set(message, [handlerWritesId(def.id, does)]);
          }
        } else if (result.unread !== undefined && hidden !== undefined) {
          machines.checked--;
          machines.doubts.push(
            `${at}: a guard of ${def.id} is read after ${started} ran and before the handler ${does} ran, which ${hidden}, and the trace records the state only after both, so the step was not checked`
          );
        } else if (result.unread !== undefined) {
          machines.checked--;
          machines.doubts.push(
            `${at}: a guard of ${def.id} reads ${unrecorded(result.unread, event.facts, event.before.values)}, which was not recorded, so the step was not checked`
          );
        }
        machineState.set(copy, event.step.to);
      }
      // a cancel answers only for its own copy, so a change another input made while the copy was
      // away leaves the comparison with the copy's start unattributed
      const left = def === undefined || malformed.has(def.id) ? undefined : unrestored.get(i);
      const other = gestures.interposed.get(i);
      if (def !== undefined && left !== undefined && other !== undefined) {
        machines.doubts.push(
          `${at}: ${def.id} cancelled, but ${other}, so whether the cancel restored what ${def.id} changed was not compared`
        );
      } else if (def !== undefined && left !== undefined) {
        machines.faults.push(
          `${at}: ${def.id} cancelled without restoring ${left.changed.join(", ")}`
        );
      }
    }

    // a before-state is tested unless it repeats the previous after-state, and a state missing a
    // term tests nothing
    const sides: [string, TraceState][] = [["after", event.after]];
    const repeat = previous === undefined ? undefined : compareStates(previous.after, event.before);
    if (repeat === undefined || repeat.changed.length > 0 || repeat.missing.length > 0) {
      sides.unshift(["before", event.before]);
    }
    for (const invariant of invariants) {
      const entry = held.get(invariant.id)!;
      for (const [side, values] of sides) {
        const ok = evalRecorded(invariant.pred, values.values);
        if (ok !== undefined) {
          entry.checked++;
        }
        if (ok === false) {
          entry.faults.push(`${side} ${at}: ${predText(invariant.pred)} does not hold`);
        }
      }
    }
  });

  return [
    ...summarize("conformance.keys", "key dispatch", keys, "the declared key order decided"),
    ...summarize("conformance.declared-change", "state", declared, "no state changed undeclared"),
    ...(trace.length > 0 && declared.checked + declared.faults.length + declared.doubts.length === 0
      ? [
          {
            rule   : "conformance.declared-change",
            status : "unverified",
            tier   : "trace",
            subject: "state",
            message:
              "no recorded input was compared: an input a keymap, a command or a machine took is not tested for change, and the first input has no earlier state to compare with",
          } as const,
        ]
      : []),
    ...summarize(
      "conformance.writes",
      "commands",
      writes,
      "commands changed only what they declare"
    ),
    ...commandClaims,
    ...[...undeclared].map(([command, inputs]): Finding => ({
      rule   : "conformance.writes",
      status : "unverified",
      tier   : "trace",
      subject: command,
      message: `declares no writes, so what it changed in ${inputs} recorded input(s) was not checked`,
    })),
    ...summarize(
      "conformance.opaque-reads",
      "commands",
      reads,
      "opaque checks followed their reads"
    ),
    ...summarize("conformance.watched", "state", watched, "watchers were told"),
    ...summarize("conformance.machines", "machines", machines, "a declared row fired"),
    ...[...handlers].flatMap(([id, entry]) =>
      summarize(id, entry.subject, entry.tally, "the handler changed only what it declares")
    ),
    ...invariants.flatMap((invariant) =>
      summarize(
        invariant.id,
        invariant.subject ?? predText(invariant.pred),
        held.get(invariant.id)!,
        "held",
        "state(s)"
      )
    ),
    ...gestures.findings,
  ];
}
