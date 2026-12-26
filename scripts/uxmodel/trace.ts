import { type Finding } from "./check";
import { commandWritesId, handlerWritesId } from "./check_frame";
import { DeclaredWrites, RestoringRows } from "./library";
import { startCommand, stepCheck, type MachineStep } from "./machine";
import { type Model } from "./model";
import { always, evalRecorded, predText, termsOf, type Pred, type Term } from "./predicate";
import { otherInput, toolStillRunning, traceFormFindings, unknownTaker } from "./trace_forms";
import { copyText, exclusiveGestures } from "./trace_gestures";
import { bareKeysDoubt, keyDispatch, type BareKeys } from "./trace_keys";
import { watchedChange } from "./trace_watched";
import {
  copyOf,
  evalTraceRule,
  NO_INSTANCE,
  refusedInput,
  refusedText,
  straySurface,
  strayText,
} from "./trace_rules";
import { noRowMatched, rowHandler, UNNAMED_ROW } from "./trace_writes";
import { judgedElsewhere, takerChange } from "./trace_declared";
import {
  startGuard,
  summarize,
  tally,
  unrecorded,
  type StartHandler,
  type Tally,
} from "./trace_parts";
import { compareStates } from "./trace_values";
import {
  definitionScopeProblems,
  everyInstance,
  predReadsInstance,
  unknownInstance,
  unsureWrites,
} from "./instances";
import { markSettling, openAcross, openAfter, openBefore, type Waiting } from "./trace_settle";

/** Holds what a host could observe about itself at one moment. */
export interface TraceState {
  readonly values: ReadonlyMap<Term, unknown>;
  /** Whether each command would run. */
  readonly enabled: ReadonlyMap<string, boolean>;
  /** The node id of the text input that has focus. */
  readonly focus?: string;
  /**
   * The id of the machine that holds the input, where that machine is of no instanced scope. A
   * machine of an instanced scope holds the input of one instance, and is named on that
   * instance's record; see `inputOwner`.
   */
  readonly owner?: string;
  /**
   * Whether each control with a presence condition exists while its scope is shown, by node id,
   * family members included, as a snapshot's `present` says it. A control whose scope is not
   * shown is left out, and one left out is not compared.
   */
  readonly present?: ReadonlyMap<string, boolean>;
  /** Every instance of an instanced scope that exists, as a snapshot's `instances` says. */
  readonly instances?: readonly InstanceState[];
  /** The instance in use, in whose context the answers in `enabled` were given. */
  readonly activeInstance?: string;
  /**
   * The commands the host had asked whether they may run and had no answer from yet. Such a
   * command is not in `enabled`.
   */
  readonly pending?: ReadonlySet<string>;
  /** The scopes on screen, as a snapshot's `openScopes` says; absent where the host kept none. */
  readonly openScopes?: readonly string[];
}

/** One instance of an instanced scope at one moment of a trace. */
export interface InstanceState {
  readonly id: string;
  readonly scope: string;
  readonly values: ReadonlyMap<Term, unknown>;
  /** The answers a host records here, as `InstanceRecord.commands` says. */
  readonly enabled?: ReadonlyMap<string, boolean>;
  /** Whether each control of the instance with a presence condition exists, by node id. */
  readonly present?: ReadonlyMap<string, boolean>;
  /** The id of the machine that holds this instance's input, while a gesture in it is open. */
  readonly owner?: string;
}

/** What the host did with one input, with its state before and after. */
export interface TraceEvent {
  /**
   * The input, as `key <chord>`, `click <node>`, `edit <node>` or `pointer <event> <node>`, or as
   * `other <event> <detail>` for one the language has no word for, which `otherInput` describes.
   */
  readonly input: string;
  /** The editor scope that was active. */
  readonly scope?: string;
  /**
   * The instance the input belongs to. An input's instance is the one in use when the input
   * arrived. A command it ran that writes a term of an instanced scope writes this instance's
   * value.
   */
  readonly instance?: string;
  /**
   * The part of the dispatch that took the input, in a spelling `trace_forms.ts` lists:
   * `nothing`, `keymap <id>`, `unknown <reason>` where the trace does not know, and so on.
   */
  readonly takenBy: string;
  readonly command?: string;
  /**
   * Whether the command ran. A modal command that has finished starting and waits for its next
   * input has run, so `ran` is true though it has not ended. An input whose tool is still running
   * otherwise has `ran` false with no refusal, and no check reads that as an outcome; see
   * `toolStillRunning`.
   */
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
  /**
   * The paths of the state whose watchers the host notified during the input. A term with one
   * value for each instance is named as `path@<instance id>`; see `watchedChange`.
   */
  readonly notified: readonly string[];
  /**
   * Whether the input had settled. An input has settled when, at the end of this input, nothing
   * that any input started was still running. A modal tool that has finished starting and waits
   * for its next input is not running, so a state inside a gesture can have settled. Everything
   * else still counts: a pending canRun answer, a tool before its gesture has started or after
   * its handler gave the input back, the toolstack's lock, a notification flush, a debounce timer
   * and the screen's update passes. A check reads the state after an input that had not settled as
   * unverified, and does not attribute the change across the next input either. Absent means
   * settled, which only a trace held in memory may leave unsaid: the JSON form states it on every
   * input.
   */
  readonly settled?: boolean;
  /** What an input that had not settled was still waiting on. Empty where the host does not know. */
  readonly waitingOn?: readonly Waiting[];
}

export { canonical, changedPaths, compareStates } from "./trace_values";

/**
 * Checks a recorded trace against what the model declares. These checks are not house rules:
 * each asks whether the running app did what its own registration said it would.
 */
export function traceFindings(
  model: Model,
  invariants: readonly { readonly id: string; readonly pred: Pred; readonly subject?: string }[],
  given: readonly TraceEvent[]
): Finding[] {
  const trace = markSettling(given);
  const keys = tally();
  const bare: BareKeys = { count: 0 };
  const declared = tally();
  const writes = tally();
  const reads = tally();
  const watched = tally();
  const machines = tally();
  const held = new Map(invariants.map((invariant) => [invariant.id, tally()]));
  // one tally for each handler that declares its writes, keyed by the claim's id
  const handlers = new Map<string, { readonly subject: string; readonly tally: Tally }>();
  const derived = new Set(model.definitions.map((definition) => definition.term.path));
  const misplaced = new Map(
    [...definitionScopeProblems(model)].map(([term, problem]) => [term.path, problem])
  );
  // the state each copy's last step ended in, and the machines whose copies could not be told apart
  const machineState = new Map<string, string>();
  // the input of each copy's last step, keyed as `machineState` is
  const lastStep = new Map<string, number>();
  const untold = new Set<string>();
  // the machines a step on a surface that does not list them has made unreadable from there
  const malformed = new Set<string>();
  // a command's declaration broken by a change no handler can explain
  const commandClaims: Finding[] = [];

  // two of the checks are trace rules from the library, reported here in this function's words
  const strayWrites = evalTraceRule(model, DeclaredWrites, trace);
  writes.checked = strayWrites.checked;
  const strayHits = new Map(strayWrites.hits.map((hit) => [hit.index, hit]));
  for (const hit of strayWrites.hits) {
    const at = `input ${hit.index} (${hit.event.input})`;
    const own = rowHandler(model, hit.event);
    const changed = hit.changed.join(", ");
    // a refusal says nothing ran, so the change is stated beside it without naming who made it
    const refused = refusedInput(hit.event)
      ? `${at}: ${refusedText(hit.event)}, and ${changed} changed, which neither ${hit.subject}'s writes${own === undefined ? "" : `, the handler ${own.name} of ${own.machine}`} nor the model's refusal writes declare`
      : undefined;
    if (own !== undefined) {
      // the row's handler ran with the command, so either may have made the change
      writes.breaks.push(handlerWritesId(own.machine, own.name));
      writes.breaks.push(...(hit.subject === undefined ? [] : [commandWritesId(hit.subject)]));
      writes.faults.push(
        refused ??
          `${at}: ${hit.subject} or the handler ${own.name} of ${own.machine} changed ${changed}, which neither declares`
      );
    } else {
      const message =
        refused ?? `${at}: ${hit.subject} changed ${changed}, which it does not declare`;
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
  for (const entry of strayWrites.unsettled) {
    writes.doubts.push(
      `input ${entry.index} (${entry.event.input}): what ${entry.subject ?? "it"} changed was not compared, because ${entry.why}`
    );
  }
  for (const entry of strayWrites.unattributed) {
    const why =
      entry.handler === NO_INSTANCE || entry.noInstance === true
        ? `${unknownInstance(entry.event)}, so which instance's state ${entry.subject ?? "the control"} writes is not known`
        : entry.handler === UNNAMED_ROW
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
  const restoring = evalTraceRule(model, RestoringRows, trace);
  const unrestored = new Map(restoring.hits.map((hit) => [hit.index, hit]));
  const unsettledCancel = new Map(restoring.unsettled.map((entry) => [entry.index, entry.why]));
  // a fault read across a state that had not settled is only a doubt
  const fault = (into: Tally, message: string, open: string | undefined) => {
    if (open === undefined) {
      into.faults.push(message);
    } else {
      into.doubts.push(`${message}, but ${open}, so this is not taken as a fault`);
    }
  };

  trace.forEach((event, i) => {
    const at = `input ${i} (${event.input})`;
    const { changed, missing, compared } = compareStates(event.before, event.after);
    const notCompared = (paths: readonly string[]) =>
      `${paths.join(", ")} ${paths.length === 1 ? "was" : "were"} recorded on one side only and not compared`;
    // the change across an input is not attributed to it where a state on either side was moving
    const open = openAcross(event);
    const noInstance = (paths: readonly string[]) =>
      `${paths.join(", ")} changed, and ${unknownInstance(event)}, so whether it wrote its own instance's state is not known`;

    // the model's own answer to who takes a key has to match what the host did
    keyDispatch(model, event, at, keys, bare);

    // an input counts as a test only where a state was compared: with the state after the
    // previous input, or across an input nothing declared took
    // an input the language has no word for is held to no declaration of what takes it
    const other = otherInput(event);
    const undeclaredTaker =
      !other && (event.takenBy === "nothing" || event.takenBy.startsWith("raw "));
    let tested = undeclaredTaker && compared > 0 && open === undefined;
    const previous = trace[i - 1];
    if (previous !== undefined) {
      const drift = compareStates(previous.after, event.before);
      const gap = openBefore(event);
      tested ||= drift.compared > 0 && gap === undefined;
      // a defined term in the wrong place may change with the instance in use
      const moved = drift.changed.filter((path) => misplaced.has(path));
      const drifted = drift.changed.filter((path) => !misplaced.has(path));
      if (drifted.length > 0) {
        fault(declared, `before ${at}: ${drifted.join(", ")} changed outside any input`, gap);
      } else if (drift.compared > 0 && gap !== undefined) {
        declared.doubts.push(`before ${at}: not compared, because ${gap}`);
      }
      for (const path of moved) {
        declared.doubts.push(
          `before ${at}: ${path} changed outside any input, and ${misplaced.get(path)}, so a change of the instance in use may have changed it`
        );
      }
      if (drift.missing.length > 0) {
        declared.doubts.push(`before ${at}: ${notCompared(drift.missing)}`);
      }
    }
    // a spelling the language does not have is reported as a problem of the trace, and only an
    // explicit unknown leaves the change unattributed
    const untaken = unknownTaker(event);
    if (changed.length > 0 && other && event.command === undefined) {
      declared.doubts.push(
        `${at}: ${changed.join(", ")} changed in an input the language has no word for, so no declaration of the model could have covered it`
      );
    } else if (changed.length > 0 && undeclaredTaker && event.takenBy === "nothing") {
      fault(declared, `${at}: ${changed.join(", ")} changed though nothing declared took it`, open);
    } else if (changed.length > 0 && event.takenBy.startsWith("raw ")) {
      declared.doubts.push(`${at}: ${changed.join(", ")} changed in code the model cannot read`);
    } else if (changed.length > 0 && untaken !== undefined && event.command === undefined) {
      declared.doubts.push(`${at}: ${changed.join(", ")} changed, and ${untaken}`);
    } else if (changed.length === 0 && undeclaredTaker && compared > 0 && open !== undefined) {
      declared.doubts.push(`${at}: not compared, because ${open}`);
    }
    if (missing.length > 0 && undeclaredTaker) {
      declared.doubts.push(`${at}: ${notCompared(missing)}`);
    }
    // called whether or not the input was compared already, for the results it leaves
    const takerCompared = takerChange(
      model,
      declared,
      { at, event, changed, missing, compared, open },
      { derived, fault, notCompared, noInstance }
    );
    tested ||= takerCompared;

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
    let openAnswers = false;
    for (const opaque of opaques) {
      const was = event.before.enabled.get(opaque.id);
      const is = event.after.enabled.get(opaque.id);
      if (was === undefined && is === undefined) {
        continue;
      }
      if (was === undefined || is === undefined) {
        const pending =
          event.before.pending?.has(opaque.id) === true ||
          event.after.pending?.has(opaque.id) === true;
        reads.doubts.push(
          `${at}: the answer of ${opaque.id} was ${pending ? "pending" : "recorded"} on one side only and not compared`
        );
        continue;
      }
      comparedAnswers ||= open === undefined;
      const flipped = was !== is;
      const moved = opaque.reads.some((term) => changed.includes(term.path));
      openAnswers ||= open !== undefined && !(flipped && !moved);
      const unread = opaque.reads.filter((term) => missing.includes(term.path));
      if (flipped && !moved && unread.length > 0) {
        reads.doubts.push(
          `${at}: ${opaque.id} changed its answer, and ${notCompared(unread.map((term) => term.path))}`
        );
      } else if (flipped && !moved) {
        fault(
          reads,
          `${at}: ${opaque.id} changed its answer though none of its declared reads changed`,
          open
        );
      }
    }
    reads.checked += comparedAnswers ? 1 : 0;
    if (openAnswers) {
      reads.doubts.push(`${at}: not compared, because ${open}`);
    }

    for (const binding of model.bindings.values()) {
      if (binding.watched) {
        watchedChange(binding.term, event, at, { changed, missing }, watched, open);
      }
    }

    // a handler that declares its writes is held to them where no command shares the input
    const own = rowHandler(model, event);
    // a handler's declaration that this input leaves in doubt answers nothing at this input
    let handlerDoubted = false;
    // what the handler changed outside its writes, which its own check reports
    let handlerStray: readonly string[] = [];
    if (own?.writes !== undefined) {
      const id = handlerWritesId(own.machine, own.name);
      const entry = handlers.get(id) ?? {
        subject: `the handler ${own.name} of ${own.machine}`,
        tally  : tally(),
      };
      handlers.set(id, entry);
      const command = event.command === undefined ? undefined : model.commands.get(event.command);
      const allowed = new Set([...own.writes, ...(command?.writes ?? [])].map((term) => term.path));
      const unsure = unsureWrites(event, [...own.writes, ...(command?.writes ?? [])]);
      const outside = (paths: readonly string[]) =>
        paths.filter((path) => !allowed.has(path) && !derived.has(path));
      const stray = outside(changed).filter((path) => !unsure.has(path));
      const untold = outside(changed).filter((path) => unsure.has(path));
      const unseen = outside(missing);
      handlerDoubted = stray.length + unseen.length + untold.length > 0;
      if (stray.length > 0 && event.command !== undefined && command?.writes === undefined) {
        entry.tally.doubts.push(
          `${at}: ${stray.join(", ")} changed, and ${event.command} declares no writes, so the change is not attributed to the handler`
        );
      } else if (stray.length > 0 && event.command === undefined) {
        handlerStray = stray;
        fault(
          entry.tally,
          `${at}: ${entry.subject} changed ${stray.join(", ")}, which it does not declare`,
          open
        );
      } else if (stray.length > 0) {
        // the command's check carries the violation, which names this handler's declaration too
        entry.tally.doubts.push(
          `${at}: ${stray.join(", ")} changed, which is reported against ${event.command}, so the change is not attributed to the handler`
        );
      } else if (stray.length === 0 && unseen.length > 0) {
        entry.tally.doubts.push(`${at}: ${notCompared(unseen)}`);
      } else if (stray.length === 0 && untold.length > 0) {
        entry.tally.doubts.push(`${at}: ${noInstance(untold)}`);
      } else if (stray.length === 0 && open === undefined) {
        entry.tally.checked++;
      } else if (stray.length === 0) {
        entry.tally.doubts.push(`${at}: not compared, because ${open}`);
      }
    }

    // a change outside a command's or a handler's writes is judged by that one's check, so this
    // check does not count the input among those where nothing changed undeclared
    const judged = judgedElsewhere(strayHits.get(i), own, handlerStray);
    if (judged === undefined) {
      declared.checked += tested ? 1 : 0;
    } else {
      declared.doubts.push(
        `${at}: ${judged.paths.join(", ")} changed outside what ${judged.who} declares, which ${judged.by.join(" and ")} judge${judged.by.length === 1 ? "s" : ""}, so this check does not count the input`
      );
    }

    // an input a machine held with no row matching leaves the machine, and state, as they were
    if (noRowMatched(event) && changed.length > 0) {
      const holder = event.takenBy.slice("machine ".length);
      const message = `${at}: ${event.takenBy} took the input with no row, and ${changed.join(", ")} changed`;
      if (malformed.has(holder)) {
        machines.doubts.push(`${message}, after a malformed step of ${holder}`);
      } else {
        fault(machines, message, open);
      }
    }
    if (event.step !== undefined) {
      machines.checked++;
      const def = model.machines.get(event.step.machine);
      const copy = copyOf(model, event.step.machine, event.step.surface, event.instance);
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
        // a guard read after the command ran reads a state that may still have been moving
        const late = started === undefined ? undefined : openAfter(event);
        const last = lastStep.get(copy);
        const expected = machineState.get(copy) ?? def.initial;
        // what the trace shows of the copy, and nothing about where the app's copy was
        const whence =
          last === undefined
            ? `${def.id} starts in ${def.initial}, with no step of that copy before it in the trace`
            : `the step before it for that copy (input ${last}) ended in ${expected}`;
        const holds = (pred: Pred) => {
          if (started === undefined) {
            return evalRecorded(pred, event.facts, event.before.values);
          }
          if (late !== undefined) {
            return undefined;
          }
          const answer = startGuard(model, read, pred, event.after.values);
          hidden = typeof answer === "object" ? answer.hidden : undefined;
          return typeof answer === "object" ? undefined : answer;
        };
        const result = stepCheck(def, expected, event.step, holds, whence);
        // a tool still running when the input was recorded neither ran nor refused yet
        if (started !== undefined && toolStillRunning(event) === started) {
          machines.doubts.push(
            `${at}: ${def.id} took ${event.step.on}, and the input was recorded with ${started}, which was still running, so whether it ran is not read`
          );
        } else if (started !== undefined && (started !== event.command || !event.ran)) {
          machines.faults.push(
            `${at}: ${def.id} took ${event.step.on}, and ${started} did not run at the input`
          );
        } else if (result.fault !== undefined) {
          const message = result.startsAway
            ? `${at}: this step of ${copyText(model, def.id, copy)} ${result.fault}`
            : `${at}: ${def.id} ${result.fault}`;
          machines.faults.push(message);
          // a guard read across a handler rests on what the handler declares it writes
          if (started !== undefined && does !== undefined && handler !== undefined) {
            machines.given.set(message, [handlerWritesId(def.id, does)]);
          }
        } else if (result.unread !== undefined && late !== undefined) {
          machines.checked--;
          machines.doubts.push(
            `${at}: a guard of ${def.id} reads the state after ${started} ran, and ${late}, so the step was not checked`
          );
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
        lastStep.set(copy, i);
      }
      // a cancel answers only for its own copy, so a change another input made while the copy was
      // away leaves the comparison with the copy's start unattributed
      const left = def === undefined || malformed.has(def.id) ? undefined : unrestored.get(i);
      const other = gestures.interposed.get(i);
      const unsettled = unsettledCancel.get(i);
      if (def !== undefined && !malformed.has(def.id) && unsettled !== undefined) {
        machines.doubts.push(
          `${at}: ${def.id} cancelled, and whether the cancel restored what ${def.id} changed was not compared, because ${unsettled}`
        );
      } else if (def !== undefined && left !== undefined && other !== undefined) {
        machines.doubts.push(
          `${at}: ${def.id} cancelled, but ${other}, so whether the cancel restored what ${def.id} changed was not compared`
        );
      } else if (def !== undefined && left !== undefined) {
        // the comparison is with the state before the copy's last step from its start
        const since =
          left.since === undefined
            ? ""
            : ` as before input ${left.since} (${trace[left.since].input}), the last step of that copy from ${def.initial}`;
        machines.faults.push(
          `${at}: ${def.id} cancelled, and ${left.changed.join(", ")} ${left.changed.length === 1 ? "is" : "are"} not${since === "" ? " restored" : since}`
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
      // an invariant over the state of an instance holds in every instance the state records
      const each = predReadsInstance(invariant.pred);
      for (const [side, values] of sides) {
        const moving = side === "after" ? openAfter(event) : openBefore(event);
        if (moving !== undefined) {
          entry.doubts.push(`${side} ${at}: not tested, because ${moving}`);
          continue;
        }
        for (const { label, state } of each ? everyInstance(model, values) : [{ state: values }]) {
          const ok = evalRecorded(invariant.pred, state.values);
          if (ok !== undefined) {
            entry.checked++;
          } else if (each && invariant.id.startsWith("definition:")) {
            // a definition of an instance's state is never skipped without a word
            const unread = termsOf(invariant.pred).filter((term) => !state.values.has(term));
            entry.doubts.push(
              `${side} ${at}${label === undefined ? "" : ` in ${label}`}: tested nothing, as the state records no value of ${unread.map((term) => term.path).join(", ")}`
            );
          }
          if (ok === false) {
            const where = label === undefined ? "" : ` in ${label}`;
            entry.faults.push(`${side} ${at}${where}: ${predText(invariant.pred)} does not hold`);
          }
        }
      }
    }
  });

  keys.doubts.push(...bareKeysDoubt(bare));
  return [
    ...traceFormFindings(model, trace),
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
