import { parseNodeId, printNodeId, type NodeIdParts } from "./ids";
import { JSON_VERSION, type ReadSchema } from "./json";
import { traceProblems } from "./json_trace_check";
import { valuesFromJSON, valuesToJSON, type ValueJSON } from "./json_values";
import { type MachineStep } from "./machine";
import { type Term } from "./predicate";
import { type InstanceState, type TraceEvent, type TraceState } from "./trace";
import { type Waiting } from "./trace_settle";

export const TRACE_FORMAT = "uxmodel.trace";

type ValuesJSON = readonly (readonly [string, ValueJSON])[];

/** Whether each control with a presence condition exists, by its node id. */
type PresentJSON = readonly { readonly id: NodeIdParts; readonly present: boolean }[];

/** One instance of an instanced scope at one moment of a trace, in its JSON form. */
export interface InstanceStateJSON {
  readonly id: string;
  readonly scope: string;
  readonly values: ValuesJSON;
  readonly enabled?: readonly (readonly [string, boolean])[];
  readonly present?: PresentJSON;
  readonly owner?: string;
}

/** The state on one side of a traced input, in its JSON form. */
export interface TraceStateJSON {
  readonly values: ValuesJSON;
  readonly enabled: readonly (readonly [string, boolean])[];
  readonly pending?: readonly string[];
  readonly focus?: string;
  readonly owner?: string;
  readonly present?: PresentJSON;
  readonly instances?: readonly InstanceStateJSON[];
  readonly activeInstance?: string;
  readonly openScopes?: readonly string[];
}

/** One traced input in its JSON form. `settled` is stated on every input. */
export interface TraceEventJSON {
  readonly input: string;
  readonly scope?: string;
  readonly instance?: string;
  readonly takenBy: string;
  readonly command?: string;
  readonly ran: boolean;
  readonly refusal?: string;
  readonly step?: MachineStep;
  readonly facts?: ValuesJSON;
  /** The state, or its index in the trace's `states` table. */
  readonly before: TraceStateJSON | number;
  readonly after: TraceStateJSON | number;
  readonly notified: readonly string[];
  readonly settled: boolean;
  readonly waitingOn?: readonly Waiting[];
}

/**
 * A trace in its JSON form. Unlike a trace held in memory, every input states whether it had
 * settled, and a form that leaves it out of one is refused, so that no reader takes a state that
 * was still moving for one that had stopped.
 *
 * Each side of an input is either written in place or given as an index into `states`, which
 * holds each distinct state once. A long gesture repeats a few states many times, so the table
 * keeps the form small. A reader takes both, and two sides that give one index read as one state.
 */
export interface TraceJSON {
  readonly format: typeof TRACE_FORMAT;
  readonly version: typeof JSON_VERSION;
  readonly states?: readonly TraceStateJSON[];
  readonly events: readonly TraceEventJSON[];
}

const path = { term: (term: Term) => term.path };

function presentToJSON(present: ReadonlyMap<string, boolean>): PresentJSON {
  return [...present].map(([id, there]) => {
    const parts = parseNodeId(id);
    if (parts === undefined) {
      throw new Error(`the node id ${id} holds no /, so it names no node of a model`);
    }
    return { id: parts, present: there };
  });
}

function stateToJSON(state: TraceState): TraceStateJSON {
  const instance = (record: InstanceState): InstanceStateJSON => ({
    id    : record.id,
    scope : record.scope,
    values: valuesToJSON(record.values, path),
    ...(record.enabled === undefined ? {} : { enabled: [...record.enabled] }),
    ...(record.present === undefined ? {} : { present: presentToJSON(record.present) }),
    ...(record.owner === undefined ? {} : { owner: record.owner }),
  });
  return {
    values : valuesToJSON(state.values, path),
    enabled: [...state.enabled],
    ...(state.pending === undefined ? {} : { pending: [...state.pending] }),
    ...(state.focus === undefined ? {} : { focus: state.focus }),
    ...(state.owner === undefined ? {} : { owner: state.owner }),
    ...(state.present === undefined ? {} : { present: presentToJSON(state.present) }),
    ...(state.instances === undefined ? {} : { instances: state.instances.map(instance) }),
    ...(state.activeInstance === undefined ? {} : { activeInstance: state.activeInstance }),
    ...(state.openScopes === undefined ? {} : { openScopes: [...state.openScopes] }),
  };
}

/**
 * Writes a trace in its JSON form, each distinct state once in the `states` table and each side
 * of an input as its index there. With `inline`, every side is written in place instead. Throws
 * for a value the form cannot hold.
 */
export function traceToJSON(
  trace: readonly TraceEvent[],
  options: { readonly inline?: boolean } = {}
): TraceJSON {
  const states: TraceStateJSON[] = [];
  // one index for each state object, and one for each distinct content
  const byObject = new Map<TraceState, number>();
  const byText = new Map<string, number>();
  const side = (state: TraceState): TraceStateJSON | number => {
    if (options.inline === true) {
      return stateToJSON(state);
    }
    const known = byObject.get(state);
    if (known !== undefined) {
      return known;
    }
    const written = stateToJSON(state);
    const text = JSON.stringify(written);
    const index = byText.get(text) ?? states.push(written) - 1;
    byText.set(text, index);
    byObject.set(state, index);
    return index;
  };
  const events = trace.map((event): TraceEventJSON => ({
    input: event.input,
    ...(event.scope === undefined ? {} : { scope: event.scope }),
    ...(event.instance === undefined ? {} : { instance: event.instance }),
    takenBy: event.takenBy,
    ...(event.command === undefined ? {} : { command: event.command }),
    ran: event.ran,
    ...(event.refusal === undefined ? {} : { refusal: event.refusal }),
    ...(event.step === undefined ? {} : { step: { ...event.step } }),
    ...(event.facts === undefined ? {} : { facts: valuesToJSON(event.facts, path) }),
    before  : side(event.before),
    after   : side(event.after),
    notified: [...event.notified],
    settled : event.settled !== false,
    // what an unsettled input waited on is always listed, and empty where the host did not say
    ...(event.settled === false
      ? { waitingOn: (event.waitingOn ?? []).map((w) => ({ ...w })) }
      : {}),
  }));
  return {
    format : TRACE_FORMAT,
    version: JSON_VERSION,
    ...(options.inline === true ? {} : { states }),
    events,
  };
}

/**
 * Reads a trace from its JSON form against the model it was recorded from, as `schemaFromJSON`
 * read it, so that each term is the model's own. Throws one error listing every problem
 * `traceProblems` finds.
 */
export function traceFromJSON(json: TraceJSON, schema: ReadSchema): TraceEvent[] {
  const raw: unknown = json;
  if (
    typeof raw !== "object" ||
    raw === null ||
    json.format !== TRACE_FORMAT ||
    json.version !== JSON_VERSION
  ) {
    throw new Error(`expected ${TRACE_FORMAT} version ${JSON_VERSION}`);
  }
  const problems = traceProblems(json, schema);
  if (problems.length > 0) {
    const list = problems.map((problem) => `\n- ${problem}`).join("");
    throw new Error(`the trace's JSON form is malformed:${list}`);
  }
  const term = (at: string) => schema.terms.get(at)!;
  const present = (entries: PresentJSON) =>
    new Map(entries.map((entry) => [printNodeId(entry.id), entry.present]));
  const state = (side: TraceStateJSON): TraceState => ({
    values : valuesFromJSON(side.values, term),
    enabled: new Map(side.enabled),
    ...(side.pending === undefined ? {} : { pending: new Set(side.pending) }),
    ...(side.focus === undefined ? {} : { focus: side.focus }),
    ...(side.owner === undefined ? {} : { owner: side.owner }),
    ...(side.present === undefined ? {} : { present: present(side.present) }),
    ...(side.instances === undefined
      ? {}
      : {
          instances: side.instances.map((record): InstanceState => ({
            id    : record.id,
            scope : record.scope,
            values: valuesFromJSON(record.values, term),
            ...(record.enabled === undefined ? {} : { enabled: new Map(record.enabled) }),
            ...(record.present === undefined ? {} : { present: present(record.present) }),
            ...(record.owner === undefined ? {} : { owner: record.owner }),
          })),
        }),
    ...(side.activeInstance === undefined ? {} : { activeInstance: side.activeInstance }),
    ...(side.openScopes === undefined ? {} : { openScopes: [...side.openScopes] }),
  });
  // each table entry is read once, so the sides that share an index share the state
  const table = (json.states ?? []).map(state);
  const side = (given: TraceStateJSON | number) =>
    typeof given === "number" ? table[given] : state(given);
  return json.events.map((event): TraceEvent => ({
    input: event.input,
    ...(event.scope === undefined ? {} : { scope: event.scope }),
    ...(event.instance === undefined ? {} : { instance: event.instance }),
    takenBy: event.takenBy,
    ...(event.command === undefined ? {} : { command: event.command }),
    ran: event.ran,
    ...(event.refusal === undefined ? {} : { refusal: event.refusal }),
    ...(event.step === undefined ? {} : { step: { ...event.step } }),
    ...(event.facts === undefined ? {} : { facts: valuesFromJSON(event.facts, term) }),
    before  : side(event.before),
    after   : side(event.after),
    notified: [...event.notified],
    // an input that settled is held as a trace in memory holds it: with no mark
    ...(event.settled ? {} : { settled: false, waitingOn: event.waitingOn ?? [] }),
  }));
}
