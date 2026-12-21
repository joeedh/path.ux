import { type Model } from "../uxmodel/model";
import { type Term } from "../uxmodel/predicate";
import { type InstanceState, type TraceState } from "../uxmodel/trace";
import { type LiveRead } from "./snapshot";

/** The controls whose presence the model conditions, as a trace state records them. */
function presentOf(
  model: Model,
  nodes: ReadonlyMap<string, { readonly present: boolean }> | undefined
): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const [id, state] of nodes ?? []) {
    if (model.presenceOf(id) !== undefined) {
      out.set(id, state.present);
    }
  }
  return out;
}

/**
 * Turns one read of the app into a trace state. An answer still pending goes in `pending`, and
 * an instance's pending answer, which its record has no place for, in `leftOut`. `owners` maps
 * an instance id to the machine holding its input, and "" to one of no instanced scope.
 */
export function traceStateOf(
  model: Model,
  read: LiveRead,
  owners: ReadonlyMap<string, string>,
  leftOut: string[]
): TraceState {
  const owner = owners.get("");
  const { snapshot } = read;
  const enabled = new Map<string, boolean>();
  const pending = new Set<string>();
  for (const [id, state] of snapshot.commands) {
    if (state.pending === true) {
      pending.add(id);
    } else {
      enabled.set(id, state.enabled);
    }
  }
  const present = presentOf(model, snapshot.nodes);
  const instances = snapshot.instances?.map((record): InstanceState => {
    const own = new Map<string, boolean>();
    for (const [id, state] of record.commands ?? []) {
      if (state.pending === true) {
        leftOut.push(`the answer of ${id} in ${record.id} was pending`);
      } else {
        own.set(id, state.enabled);
      }
    }
    const shows = presentOf(model, record.nodes);
    return {
      id    : record.id,
      scope : record.scope,
      values: record.values,
      ...(own.size > 0 ? { enabled: own } : {}),
      ...(shows.size > 0 ? { present: shows } : {}),
      ...(owners.has(record.id) ? { owner: owners.get(record.id) } : {}),
    };
  });
  return {
    values: snapshot.values,
    enabled,
    ...(read.focus === undefined ? {} : { focus: read.focus }),
    ...(owner === undefined ? {} : { owner }),
    ...(present.size > 0 ? { present } : {}),
    ...(instances === undefined ? {} : { instances }),
    ...(snapshot.activeInstance === undefined ? {} : { activeInstance: snapshot.activeInstance }),
    ...(pending.size > 0 ? { pending } : {}),
    openScopes: snapshot.openScopes,
  };
}

function valueKey(value: unknown): unknown {
  if (value instanceof Set) {
    return { set: [...value].map(valueKey) };
  }
  if (value instanceof Map) {
    return { map: [...value].map(([k, v]) => [valueKey(k), valueKey(v)]) };
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return { number: String(value) };
  }
  return value;
}

function mapKey(map: ReadonlyMap<string, unknown> | undefined): unknown {
  return map === undefined ? null : [...map].map(([k, v]) => [k, valueKey(v)]);
}

function termsKey(values: ReadonlyMap<Term, unknown>): unknown {
  return [...values].map(([term, value]) => [term.path, valueKey(value)]);
}

/** A text that two trace states share exactly when they hold the same facts. */
export function stateKey(state: TraceState): string {
  return JSON.stringify([
    termsKey(state.values),
    mapKey(state.enabled),
    state.focus ?? null,
    state.owner ?? null,
    mapKey(state.present),
    state.instances?.map((record) => [
      record.id,
      record.scope,
      termsKey(record.values),
      mapKey(record.enabled),
      mapKey(record.present),
      record.owner ?? null,
    ]) ?? null,
    state.activeInstance ?? null,
    state.pending === undefined ? null : [...state.pending],
    state.openScopes ?? null,
  ]);
}
