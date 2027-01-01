import { type Finding } from "./check";
import { commandWritesId, handlerWritesId } from "./check_frame";
import { unknownInstance } from "./instances";
import { DeclaredWrites } from "./library";
import { type CommandDef, type Model } from "./model";
import { always, evalRecorded } from "./predicate";
import { type TraceEvent } from "./trace";
import { summarize, tally, type Tally } from "./trace_parts";
import {
  evalTraceRule,
  NO_INSTANCE,
  refusedInput,
  refusedText,
  type TraceHit,
} from "./trace_rules";
import { fault, inputText, notCompared, type TraceInput, type TraceRun } from "./trace_run";
import { rowHandler, UNNAMED_ROW } from "./trace_writes";

/**
 * Holds each command to the writes it declares, which the library's trace rule reads. Reported
 * here in the words of a trace, with the rule's hits by the index of their input.
 */
export function commandWrites(run: TraceRun): {
  readonly findings: readonly Finding[];
  readonly hits: ReadonlyMap<number, TraceHit>;
} {
  const { model, trace } = run;
  const writes = tally();
  const read = evalTraceRule(model, DeclaredWrites, trace);
  writes.checked = read.checked;
  // a command's declaration broken by a change no handler can explain
  const claims = read.hits.flatMap((hit) => strayWrite(model, hit, writes) ?? []);
  for (const entry of read.unsettled) {
    writes.doubts.push(
      `${inputText(entry.index, entry.event)}: what ${entry.subject ?? "it"} changed was not compared, because ${entry.why}`
    );
  }
  for (const entry of read.unattributed) {
    const why =
      entry.handler === NO_INSTANCE || entry.noInstance === true
        ? `${unknownInstance(entry.event)}, so which instance's state ${entry.subject ?? "the control"} writes is not known`
        : entry.handler === UNNAMED_ROW
          ? `the trace does not name the row of ${entry.event.takenBy} that ran with ${entry.subject}`
          : `the handler ${entry.handler} that ran with ${entry.subject} declares no writes`;
    writes.doubts.push(
      `${inputText(entry.index, entry.event)}: ${entry.changed.join(", ")} changed, and ${why}, so the change is not attributed to ${entry.subject}`
    );
  }
  return {
    findings: [
      ...summarize(
        "conformance.writes",
        "commands",
        writes,
        "commands changed only what they declare"
      ),
      ...claims,
      ...undeclaredCommands(model, trace),
    ],
    hits    : new Map(read.hits.map((hit) => [hit.index, hit])),
  };
}

/** Files one change outside a command's writes. Returns the command's own broken claim, if any. */
function strayWrite(model: Model, hit: TraceHit, writes: Tally): Finding | undefined {
  const at = inputText(hit.index, hit.event);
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
    return undefined;
  }
  const message = refused ?? `${at}: ${hit.subject} changed ${changed}, which it does not declare`;
  writes.faults.push(message);
  return hit.subject === undefined
    ? undefined
    : {
        rule   : commandWritesId(hit.subject),
        status : "violated",
        tier   : "trace",
        subject: hit.subject,
        message,
      };
}

/** A command that declares no writes has nothing to be held to, so its inputs test nothing. */
function undeclaredCommands(model: Model, trace: readonly TraceEvent[]): Finding[] {
  const inputs = new Map<string, number>();
  for (const { command } of trace) {
    if (command !== undefined && model.commands.get(command)?.writes === undefined) {
      inputs.set(command, (inputs.get(command) ?? 0) + 1);
    }
  }
  return [...inputs].map(([command, count]) => ({
    rule   : "conformance.writes",
    status : "unverified",
    tier   : "trace",
    subject: command,
    message: `declares no writes, so what it changed in ${count} recorded input(s) was not checked`,
  }));
}

/**
 * Holds each opaque check to the reads it declares. One that flips while none of them moved has
 * an undeclared read.
 */
export class OpaqueReads {
  private readonly _tally = tally();
  private readonly _opaques: readonly CommandDef[];

  constructor(run: TraceRun) {
    this._opaques = [...run.model.commands.values()].filter((entry) => entry.opaque);
  }

  read(input: TraceInput) {
    const { at, event, open } = input;
    // an answer recorded on one side only is no change, and one recorded on neither tests nothing
    let compared = false;
    let unsettled = false;
    for (const opaque of this._opaques) {
      // the recorded answer is the closed precondition and the code together, so only an input with
      // the precondition holding on both sides says anything about the code
      const required = opaque.requires ?? always;
      if (
        evalRecorded(required, event.before.values) !== true ||
        evalRecorded(required, event.after.values) !== true
      ) {
        continue;
      }
      const was = event.before.enabled.get(opaque.id);
      const is = event.after.enabled.get(opaque.id);
      if (was === undefined && is === undefined) {
        continue;
      }
      if (was === undefined || is === undefined) {
        const pending =
          event.before.pending?.has(opaque.id) === true ||
          event.after.pending?.has(opaque.id) === true;
        this._tally.doubts.push(
          `${at}: the answer of ${opaque.id} was ${pending ? "pending" : "recorded"} on one side only and not compared`
        );
        continue;
      }
      const unexplained =
        was !== is && !opaque.reads.some((term) => input.changed.includes(term.path));
      compared ||= open === undefined;
      unsettled ||= open !== undefined && !unexplained;
      if (unexplained) {
        this._flipped(input, opaque);
      }
    }
    this._tally.checked += compared ? 1 : 0;
    if (unsettled) {
      this._tally.doubts.push(`${at}: not compared, because ${open}`);
    }
  }

  private _flipped({ at, missing, open }: TraceInput, opaque: CommandDef) {
    const unread = opaque.reads.filter((term) => missing.includes(term.path));
    if (unread.length > 0) {
      this._tally.doubts.push(
        `${at}: ${opaque.id} changed its answer, and ${notCompared(unread.map((term) => term.path))}`
      );
      return;
    }
    fault(
      this._tally,
      `${at}: ${opaque.id} changed its answer though none of its declared reads changed`,
      open
    );
  }

  findings(): Finding[] {
    return summarize(
      "conformance.opaque-reads",
      "commands",
      this._tally,
      "opaque checks followed their reads"
    );
  }
}
