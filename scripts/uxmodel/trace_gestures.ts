import { type Finding } from "./check";
import { exclusiveGestureId } from "./check_frame";
import { type MachineDef } from "./machine";
import { type Model } from "./model";
import { instancedScope, unlistedInstance } from "./instances";
import { type TraceEvent } from "./trace";
import { copyOf, straySurface, strayText, surfacesOf } from "./trace_rules";
import { noRowMatched } from "./trace_writes";
import { outcomeUnread, takerPhrase, unknownTaker } from "./trace_forms";
import { markSettling, openAcross } from "./trace_settle";
import { compareStates } from "./trace_values";

/**
 * Tests the assumption `exclusive-gesture:<machine>` for each machine: between the input that
 * takes a copy of the machine away from its start state and the input that returns it, no input
 * taken by anything else changes declared state or moves another copy of the machine. Each copy
 * is walked apart, by the named rows of its own inputs; an input a copy held with no row matching
 * leaves it where it was. Two inputs leave the places of the copies unknown: one the machine took
 * that ran something with no row named, and a step that does not say which copy took it. The
 * machine is followed no further after either. A step on a surface that does not list its machine
 * is malformed: its machine is followed no further, and it breaks no other machine's assumption.
 *
 * `interposed` maps each input that moved a copy to a sentence naming the first input that was not
 * the copy's own and changed state (or may have) while the copy was away from its start state. A
 * comparison of the copy's state with its start is attributable to the copy only without one.
 */
export function exclusiveGestures(
  model: Model,
  given: readonly TraceEvent[]
): { readonly findings: Finding[]; readonly interposed: ReadonlyMap<number, string> } {
  const trace = markSettling(given);
  const walks = new Map(
    [...model.machines.values()].map((def) => [
      def.id,
      {
        def,
        // the state each copy's last step ended in, keyed as `copyOf` keys it
        copies  : new Map<string, string>(),
        // the input of each copy's last step
        last    : new Map<string, number>(),
        // the first input that changed state while a copy was away, keyed by the copy
        others  : new Map<string, string>(),
        lost    : undefined as string | undefined,
        gestures: 0,
        tally   : { checked: 0, faults: [] as string[], doubts: [] as string[] },
      },
    ])
  );
  const interposed = new Map<number, string>();
  const declared = [...model.terms.values()].filter((term) => !term.fact);
  const lastText = (
    walk: { readonly last: ReadonlyMap<string, number> },
    def: string,
    copy: string,
    state: string
  ) =>
    `the last step of ${copyText(model, def, copy)} before it (input ${walk.last.get(copy)}) ended in ${state}`;

  trace.forEach((event, i) => {
    const at = `input ${i} (${event.input})`;
    const command = event.command === undefined ? undefined : model.commands.get(event.command);
    const step = event.step;
    const taker =
      step?.machine ??
      (event.takenBy.startsWith("machine ") ? event.takenBy.slice("machine ".length) : undefined);
    const stepCopy =
      step === undefined ? undefined : copyOf(model, step.machine, step.surface, event.instance);
    // a step on a surface that does not list its machine is malformed, and tells nothing
    const stray = straySurface(model, event);
    // the copy that took the input: the one its step names, or else the machine's only copy away
    // from its start state. Undefined when that cannot be told
    const takerCopy = (() => {
      const walk = taker === undefined ? undefined : walks.get(taker);
      if (step !== undefined || walk === undefined) {
        return stepCopy;
      }
      const away = [...walk.copies].filter(([, state]) => state !== walk.def.initial);
      return away.length === 1 ? away[0][0] : copyOf(model, walk.def.id, undefined, event.instance);
    })();

    const previous = trace[i - 1] as TraceEvent | undefined;
    const between =
      previous === undefined ? [] : compareStates(previous.after, event.before).changed;
    for (const walk of walks.values()) {
      const { def } = walk;
      if (walk.lost !== undefined) {
        continue;
      }
      if (stray !== undefined && step!.machine === def.id) {
        walk.lost = at;
        walk.tally.doubts.push(`${at}: ${strayText(def.id, stray)}, and no later input was tested`);
        continue;
      }
      for (const [copy, state] of walk.copies) {
        // a change between two inputs while the copy is away has no input to charge it to
        const drift = previous === undefined || state === def.initial ? [] : between;
        const charged = chargeable(model, event, instanceOfCopy(model, def.id, copy));
        const drifted = drift.filter(charged);
        if (drifted.length > 0) {
          walk.tally.doubts.push(
            `${at}: ${drifted.join(", ")} changed after input ${i - 1} (${previous!.input}) and before this input, and ${lastText(walk, def.id, copy, state)}; the trace does not say what made the change`
          );
        }
        if (state === def.initial || copy === takerCopy) {
          continue;
        }
        // an input of another instance is held only to what the copy's instance can see
        const apart = apartFrom(model, event, instanceOfCopy(model, def.id, copy));
        const seen = (path: string) => apart === undefined || apart(path);
        const compared = compareStates(event.before, event.after);
        const changed = compared.changed.filter(seen);
        const missing = compared.missing.filter(seen);
        const unseen = declared
          .filter((term) => !event.before.values.has(term) && !event.after.values.has(term))
          .map((term) => term.path)
          .filter(seen);
        if (changed.length + missing.length + unseen.length > 0 && !walk.others.has(copy)) {
          const did =
            changed.length > 0
              ? `changed ${changed.join(", ")}`
              : `may have changed ${[...missing, ...unseen].join(", ")}, which were not recorded on both sides`;
          walk.others.set(copy, `${at} ${did}, and ${lastText(walk, def.id, copy, state)}`);
        }
        // a command that ran breaks the assumption by what it may write, whether or not it did
        const writes = command?.writes?.filter((term) => seen(term.path));
        // a tool still running when the input was recorded may write yet, whatever `ran` says
        const unread = outcomeUnread(event);
        const pending =
          unread === undefined || event.command === undefined || writes?.length === 0
            ? undefined
            : `${unread}, and ${event.command} ${writes === undefined ? "declares no writes" : `writes ${writes.map((term) => term.path).join(", ")}`}`;
        const wrote =
          !event.ran || event.command === undefined
            ? undefined
            : writes === undefined
              ? `it ran ${event.command}, which declares no writes`
              : writes.length > 0
                ? `it ran ${event.command}, which writes ${writes.map((term) => term.path).join(", ")}`
                : undefined;
        const moved =
          step !== undefined &&
          step.machine === def.id &&
          stepCopy !== undefined &&
          apart === undefined
            ? `${copyText(model, def.id, stepCopy)} went from ${step.from} to ${step.to}`
            : undefined;
        const during = `${takerPhrase(event.takenBy)} took it, and ${lastText(walk, def.id, copy, state)}`;
        // the input may have been this copy's own, when the machine took it and its copy is unknown
        const maybeOwn = taker === def.id && takerCopy === undefined;
        // a change across an input whose states had not settled is not the input's own
        const open = openAcross(event);
        const what = [
          ...(wrote === undefined ? [] : [wrote]),
          ...(changed.length === 0 || open !== undefined ? [] : [`${changed.join(", ")} changed`]),
          ...(moved === undefined ? [] : [moved]),
        ];
        if (what.length === 0 && pending !== undefined) {
          walk.tally.doubts.push(`${at}: ${during}; ${pending}, so what it writes is not known`);
        } else if (what.length === 0 && changed.length > 0 && open !== undefined) {
          walk.tally.doubts.push(
            `${at}: ${during}; ${changed.join(", ")} changed, but ${open}, so the change is not attributed to the input`
          );
        } else if (what.length > 0 && maybeOwn) {
          walk.tally.doubts.push(
            `${at}: ${def.id} took it, ${lastText(walk, def.id, copy, state)}, and which copy took it is not known; ${what.join(", and ")}`
          );
        } else if (what.length > 0 && stray !== undefined) {
          walk.tally.doubts.push(
            `${at}: ${during}; ${what.join(", and ")}; but ${strayText(step!.machine, stray)}`
          );
        } else if (
          what.length > 0 &&
          unknownTaker(event) !== undefined &&
          mayHaveTaken(model, def, state, event.command, open === undefined ? changed : [])
        ) {
          // what the trace does not know may have been the gesture itself
          walk.tally.doubts.push(
            `${at}: ${during}; ${what.join(", and ")}; whether ${copyText(model, def.id, copy)} itself took it is not known`
          );
        } else if (what.length > 0) {
          walk.tally.faults.push(`${at}: ${during}; ${what.join(", and ")}`);
        } else if (missing.length + unseen.length > 0) {
          const paths = [...missing, ...unseen];
          walk.tally.doubts.push(
            `${at}: ${during}; ${paths.join(", ")} ${paths.length === 1 ? "was" : "were"} not recorded on both sides, so a change could not be ruled out`
          );
        } else if (open !== undefined) {
          walk.tally.doubts.push(`${at}: ${during}; not compared, because ${open}`);
        } else {
          walk.tally.checked++;
        }
      }
    }

    const walk = taker === undefined ? undefined : walks.get(taker);
    if (walk !== undefined && walk.lost !== undefined && step !== undefined) {
      interposed.set(i, `where the copies of ${walk.def.id} were after ${walk.lost} is not known`);
    }
    if (walk === undefined || walk.lost !== undefined || noRowMatched(event)) {
      return;
    }
    if (step === undefined || stepCopy === undefined) {
      walk.lost = at;
      // what broke the assumption before stands, and nothing after it is tested
      if (walk.tally.faults.length === 0) {
        walk.tally.doubts.push(
          step === undefined
            ? `${at}: ${walk.def.id} took it and the trace names no row, so where ${walk.def.id} was after it is not known and no later input was tested`
            : `${at}: ${walk.def.id} has more than one copy and the step does not say which took it, so where its copies were is not known and no later input was tested`
        );
      }
      return;
    }
    const from = walk.copies.get(stepCopy) ?? walk.def.initial;
    const other = walk.others.get(stepCopy);
    if (other !== undefined) {
      interposed.set(i, other);
    }
    if (from === walk.def.initial || step.to === walk.def.initial) {
      walk.others.delete(stepCopy);
    }
    if (from === walk.def.initial && step.to !== walk.def.initial) {
      walk.gestures++;
    }
    walk.copies.set(stepCopy, step.to);
    walk.last.set(stepCopy, i);
  });

  const findings = [...walks.values()].flatMap(
    ({ def, gestures, tally: { checked, faults, doubts } }): Finding[] => {
      const base = { rule: exclusiveGestureId(def.id), tier: "trace", subject: def.id } as const;
      const out: Finding[] = [
        ...faults.map((message): Finding => ({ ...base, status: "violated", message })),
        ...doubts.map((message): Finding => ({ ...base, status: "unverified", message })),
      ];
      if (out.length > 0 || gestures === 0) {
        return out;
      }
      return [
        {
          ...base,
          status : "observed",
          message:
            checked === 0
              ? `${gestures} recorded gesture(s), and no input taken by anything else came during them`
              : `${gestures} recorded gesture(s), and none of the ${checked} input(s) taken by anything else during them changed declared state`,
        },
      ];
    }
  );
  return { findings, interposed };
}

/** Names a copy of a machine by its surface, where the machine has more than one, and its instance. */
export function copyText(model: Model, machine: string, copy: string): string {
  const instance = instanceOfCopy(model, machine, copy);
  const surface = copy.slice(
    machine.length + 1,
    instance === undefined ? undefined : -instance.length - 1
  );
  const on = surfacesOf(model, machine).length > 1 ? `${machine} on ${surface}` : machine;
  return instance === undefined ? on : `${on} in ${instance}`;
}

/**
 * Whether a row of `def` leaving `state` could have taken an input that ran `command` and changed
 * `changed`: the row runs that command, where there is one, and the row's command or handler may
 * write every term that changed. A command or handler that declares no writes may write anything.
 */
function mayHaveTaken(
  model: Model,
  def: MachineDef,
  state: string,
  command: string | undefined,
  changed: readonly string[]
): boolean {
  const rows = def.transitions.filter(
    (row) => row.from === state && (command === undefined || row.command === command)
  );
  const may = new Set<string>();
  for (const row of rows) {
    const writes = row.command === undefined ? [] : model.commands.get(row.command)?.writes;
    const handler = row.does === undefined ? [] : def.writes?.[row.does];
    if (writes === undefined || handler === undefined) {
      return true;
    }
    [...writes, ...handler].forEach((term) => may.add(term.path));
  }
  return rows.length > 0 && changed.every((path) => may.has(path));
}

// the instance a copy belongs to, as `copyOf` keys it; an instance id may itself hold a `#`,
// so the copy is matched against the machine's surfaces and not searched for the mark
function instanceOfCopy(model: Model, machine: string, copy: string): string | undefined {
  const heads = surfacesOf(model, machine)
    .filter((node) => {
      const scope = model.surfaces.get(node)?.scope;
      return scope !== undefined && instancedScope(model, scope) !== undefined;
    })
    .map((node) => `${machine}@${node}#`)
    .filter((head) => copy.startsWith(head));
  const head = heads.sort((a, b) => b.length - a.length)[0];
  return head === undefined ? undefined : copy.slice(head.length);
}

/**
 * Which paths of a change between two inputs a copy of `instance` can be charged with: its own
 * instance's terms and those of no instance, whichever instance the next input names. The states
 * are read as the next input sees them, so a plain path of an instanced term is that input's own.
 */
function chargeable(
  model: Model,
  event: TraceEvent,
  instance: string | undefined
): (path: string) => boolean {
  const viewer = unlistedInstance(event) ? undefined : event.instance;
  return (path) =>
    instance === undefined ||
    (path.includes("@")
      ? path.endsWith(`@${instance}`)
      : model.terms.get(path)?.instanceOf === undefined || viewer === instance);
}

/**
 * For an input of an instance other than `instance`, which recorded paths that instance can see:
 * a shared term's, and the copy of a term named for `instance`. Undefined when the input belongs
 * to `instance`, or names no instance its states list.
 */
function apartFrom(
  model: Model,
  event: TraceEvent,
  instance: string | undefined
): ((path: string) => boolean) | undefined {
  if (
    instance === undefined ||
    event.instance === undefined ||
    event.instance === instance ||
    unlistedInstance(event)
  ) {
    return undefined;
  }
  return (path) =>
    path.endsWith(`@${instance}`) ||
    (!path.includes("@") && model.terms.get(path)?.instanceOf === undefined);
}
