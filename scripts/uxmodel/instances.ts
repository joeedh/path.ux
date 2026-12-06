import { type Finding } from "./check_frame";
import {
  type CommandState,
  type InstanceRecord,
  type Model,
  type NodeState,
  type Snapshot,
} from "./model";
import { always, termsOf, type Pred, type Term } from "./predicate";
import { familyOf } from "./presence";
import { type InstanceState, type TraceEvent, type TraceState } from "./trace";

/**
 * Instances of a scope that may be shown several times at once.
 *
 * A static result is about any one instance: the solver reads each term of an instanced scope as
 * the value of one instance, beside the shared terms. A `proved` therefore holds in every instance
 * taken alone, as long as each declaration is read against the instance it belongs to: a control
 * or keymap of an instanced scope reads its own instance, and a command, or a declaration of a
 * shared scope, reads the instance in use. A result that needs two instances at once is not
 * decided by such a search, and the checks that meet one say so.
 *
 * Evidence is read once for each recorded instance. A snapshot is split into one view for each
 * combination of one instance per instanced scope, and a trace's states are read as the instance
 * that took the input sees them: that instance's values under the model's own terms, and every
 * other instance's under a copy of the term named `<path>@<instance>`.
 *
 * Which instance each declaration reads, where it names a term of an instanced scope:
 *
 * - A definition defines a term of the scope it reads, so the term has a value for each instance,
 *   and is tested in each. A definition that reads two instanced scopes, or whose term is
 *   declared elsewhere, is a model problem, and is neither assumed nor tested.
 * - An invariant reads every instance, each alone.
 * - A command's `requires` and `reads` read the instance in use. An answer that reads one
 *   instanced scope is recorded with that scope's instances, and one that reads two is not
 *   compared.
 * - A `present` on a node or a family of a scope that is not instanced reads the instance in use,
 *   and is compared only in the view of that instance. So is a family whose set is an instance
 *   term.
 * - A keymap's `when` reads the instance of the input, which was in use when the key arrived.
 * - A protocol's slots bound to instance terms read as the rules they make do: an invariant reads
 *   every instance, and a trace rule reads each earlier state as the input it judges sees it.
 */

/** Whether the model declares a scope that may be shown several times at once. */
export function isInstanced(model: Model): boolean {
  return [...model.scopes.values()].some((def) => def.instanced === true);
}

/** The instanced scope a scope belongs to: itself, or its nearest instanced ancestor. */
export function instancedScope(model: Model, scopeId: string): string | undefined {
  return model.ancestry(scopeId).find((at) => at.instanced === true)?.id;
}

function readsInstance(pred: Pred | undefined): boolean {
  return pred !== undefined && termsOf(pred).some((term) => term.instanceOf !== undefined);
}

/** Whether a command's answer may differ between instances, by its precondition or its reads. */
export function commandReadsInstance(model: Model, id: string): boolean {
  const def = model.commands.get(id);
  return (
    def !== undefined &&
    (readsInstance(def.requires) || def.reads.some((term) => term.instanceOf !== undefined))
  );
}

/**
 * What is wrong with where each defined term belongs. A term has the instances of what its
 * definition reads, so a definition that reads one instanced scope defines a term of that scope,
 * and a definition may not read two.
 */
export function definitionScopeProblems(model: Model): Map<Term, string> {
  const out = new Map<Term, string>();
  for (const { term, is } of model.definitions) {
    const read = termsOf(is).filter((t) => t.instanceOf !== undefined);
    const scopes = [...new Set(read.map((t) => t.instanceOf!))].sort();
    const paths = (scope: string) =>
      read
        .filter((t) => t.instanceOf === scope)
        .map((t) => t.path)
        .join(", ");
    if (scopes.length > 1) {
      out.set(
        term,
        `the definition of ${term.path} reads the state of more than one instanced scope (${scopes.map((scope) => `${paths(scope)} of ${scope}`).join("; ")}), and a term belongs to at most one`
      );
    } else if (scopes.length === 1 && term.instanceOf !== scopes[0]) {
      const declared =
        term.instanceOf === undefined
          ? "is declared shared"
          : `belongs to the scope ${term.instanceOf}`;
      out.set(
        term,
        `the state ${term.path} ${declared}, but its definition reads ${paths(scopes[0]!)} of the instanced scope ${scopes[0]}, so it has one value for each instance of ${scopes[0]}`
      );
    }
  }
  return out;
}

/** The instanced scopes whose state a command's answer reads, by its precondition or its reads. */
export function scopesAnswerReads(model: Model, id: string): string[] {
  const def = model.commands.get(id);
  const terms = def === undefined ? [] : [...termsOf(def.requires ?? always), ...def.reads];
  return [
    ...new Set(terms.flatMap((term) => (term.instanceOf === undefined ? [] : [term.instanceOf]))),
  ].sort();
}

/**
 * Whether an answer recorded at the top level of a snapshot or a trace state counts in a view.
 * `inUse` is the scope of the instance in use where the view reads that instance.
 */
function sharedAnswerCounts(model: Model, id: string, inUse: string | undefined): boolean {
  const scopes = scopesAnswerReads(model, id);
  return scopes.length === 0 || (scopes.length === 1 && scopes[0] === inUse);
}

/** Whether a host records a command's answer in an instance of `scope`: it reads that scope alone. */
export function ownAnswerCounts(model: Model, id: string, scope: string): boolean {
  const scopes = scopesAnswerReads(model, id);
  return scopes.length === 1 && scopes[0] === scope;
}

/**
 * Reports each command whose answer reads two instanced scopes and that the evidence answers. Such
 * an answer was given for a pair of instances, and neither a snapshot nor a trace state says which.
 */
export function pairedAnswers(
  model: Model,
  snapshot: Snapshot | undefined,
  trace: readonly TraceEvent[] | undefined
): Finding[] {
  const answered = new Set<string>([
    ...(snapshot?.commands.keys() ?? []),
    ...(snapshot?.instances ?? []).flatMap((record) => [...(record.commands?.keys() ?? [])]),
    ...(trace ?? []).flatMap((event) =>
      [event.before, event.after].flatMap((state) => [
        ...state.enabled.keys(),
        ...(state.instances ?? []).flatMap((record) => [...(record.enabled?.keys() ?? [])]),
      ])
    ),
  ]);
  return [...answered].flatMap((id): Finding[] => {
    const scopes = scopesAnswerReads(model, id);
    return scopes.length < 2
      ? []
      : [
          {
            rule   : "conformance.requires",
            status : "unverified",
            tier   : snapshot === undefined ? "trace" : "snapshot",
            subject: id,
            message: `its answer reads the state of an instance of each of ${scopes.join(", ")}, and the evidence records an answer for one instance at a time, so which instances it was given for is not known and it was not compared`,
          },
        ];
  });
}

/** The instanced scope a node belongs to, through its own scope or its family's. */
export function nodeInstanceScope(model: Model, id: string): string | undefined {
  const scope = model.nodes.get(id)?.scope ?? familyOf(model, id)?.family.scope;
  return scope === undefined ? undefined : instancedScope(model, scope);
}

// a control outside every instance whose presence or command reads the instance in use
function sharedNodeReadsInstance(model: Model, id: string): boolean {
  const family = familyOf(model, id)?.family;
  const command = model.nodes.get(id)?.command ?? family?.command;
  return (
    readsInstance(model.presenceOf(id)) ||
    family?.members.instanceOf !== undefined ||
    (command !== undefined && commandReadsInstance(model, command))
  );
}

/** One way of reading a snapshot: what is shared, with at most one instance of each scope. */
export interface SnapshotView {
  /** Names the instances the view reads, as `instance <id> of <scope>`. */
  readonly label: string;
  readonly snapshot: Snapshot;
}

/**
 * Splits a snapshot by instance. `shared` holds only what is shared, and what the snapshot says
 * of the instance in use is left out of it. `instances` holds one view for each combination of
 * one recorded instance per instanced scope, and is empty where the snapshot names no instance.
 * Undefined where the model declares no instanced scope, so that the snapshot is read as it is.
 */
export function snapshotViews(
  model: Model,
  snapshot: Snapshot
): { readonly shared: Snapshot; readonly instances: readonly SnapshotView[] } | undefined {
  if (!isInstanced(model)) {
    return undefined;
  }
  const activeScope = snapshot.instances?.find((r) => r.id === snapshot.activeInstance)?.scope;
  const strip = (inUse: boolean): Snapshot => ({
    values    : new Map([...snapshot.values].filter(([term]) => term.instanceOf === undefined)),
    commands: new Map(
      [...snapshot.commands].filter(([id]) =>
        sharedAnswerCounts(model, id, inUse ? activeScope : undefined)
      )
    ),
    nodes: new Map(
      [...snapshot.nodes].filter(
        ([id]) =>
          nodeInstanceScope(model, id) === undefined &&
          (inUse || !sharedNodeReadsInstance(model, id))
      )
    ),
    openScopes: snapshot.openScopes.filter((id) => instancedScope(model, id) === undefined),
    ...(snapshot.activeScope === undefined ? {} : { activeScope: snapshot.activeScope }),
  });
  const groups = new Map<string, InstanceRecord[]>();
  for (const record of snapshot.instances ?? []) {
    groups.set(record.scope, [...(groups.get(record.scope) ?? []), record]);
  }
  let combos: InstanceRecord[][] = groups.size === 0 ? [] : [[]];
  for (const records of groups.values()) {
    combos = combos.flatMap((combo) => records.map((record) => [...combo, record]));
  }
  const instances = combos.map((combo): SnapshotView => {
    const base = strip(combo.some((record) => record.id === snapshot.activeInstance));
    const values = new Map(base.values);
    const nodes = new Map<string, NodeState>(base.nodes);
    const commands = new Map<string, CommandState>(base.commands);
    for (const record of combo) {
      for (const [term, value] of record.values) {
        if (term.instanceOf === record.scope) {
          values.set(term, value);
        }
      }
      for (const [id, state] of record.nodes ?? []) {
        if (nodeInstanceScope(model, id) === record.scope) {
          nodes.set(id, state);
        }
      }
      for (const [id, state] of record.commands ?? []) {
        if (ownAnswerCounts(model, id, record.scope)) {
          commands.set(id, state);
        }
      }
    }
    return {
      label   : combo.map((record) => `instance ${record.id} of ${record.scope}`).join(" with "),
      snapshot: {
        ...base,
        values,
        nodes,
        commands,
        openScopes: [
          ...base.openScopes,
          ...combo.flatMap((record) => record.openScopes ?? [record.scope]),
        ],
      },
    };
  });
  return { shared: strip(false), instances };
}

/**
 * Runs a check that reads a snapshot once for each way of reading it, and joins the results. A
 * finding every view gives alike, and the view of shared state gives too, did not read an
 * instance and is kept once. Every other finding names the view it came from.
 */
export function eachView(
  model: Model,
  snapshot: Snapshot | undefined,
  run: (snapshot: Snapshot | undefined) => readonly Finding[]
): Finding[] {
  const views = snapshot === undefined ? undefined : snapshotViews(model, snapshot);
  if (views === undefined) {
    return [...run(snapshot)];
  }
  if (views.instances.length === 0) {
    return [...run(views.shared)];
  }
  const key = (finding: Finding) => JSON.stringify(finding);
  const counts = (findings: readonly Finding[]) => {
    const out = new Map<string, number>();
    for (const finding of findings) {
      out.set(key(finding), (out.get(key(finding)) ?? 0) + 1);
    }
    return out;
  };
  const shared = counts(run(views.shared));
  const results = views.instances.map((view) => ({ view, found: run(view.snapshot) }));
  const each = results.map((result) => counts(result.found));
  // a finding kept once is taken out of every view's own list
  const common = new Map<string, number>();
  for (const [id, n] of each[0]) {
    common.set(id, Math.min(n, shared.get(id) ?? 0, ...each.map((other) => other.get(id) ?? 0)));
  }
  const out: Finding[] = [];
  const left = new Map(common);
  for (const finding of results[0].found) {
    const n = left.get(key(finding)) ?? 0;
    if (n > 0) {
      out.push(finding);
      left.set(key(finding), n - 1);
    }
  }
  for (const { view, found } of results) {
    const skip = new Map(common);
    for (const finding of found) {
      const n = skip.get(key(finding)) ?? 0;
      if (n > 0) {
        skip.set(key(finding), n - 1);
        continue;
      }
      out.push({ ...finding, instance: view.label, message: `${view.label}: ${finding.message}` });
    }
  }
  return out;
}

const copies = new WeakMap<Term, Map<string, Term>>();

/** The term that stands for one instance's value of a term, while another instance is read. */
export function instanceCopy(term: Term, instance: string): Term {
  const known = copies.get(term) ?? new Map<string, Term>();
  copies.set(term, known);
  const copy = known.get(instance) ?? { ...term, path: `${term.path}@${instance}` };
  known.set(instance, copy);
  return copy;
}

// each view of a trace state, with the state it reads and the instance it reads it as
const viewed = new WeakMap<
  TraceState,
  { readonly model: Model; readonly raw: TraceState; readonly alias?: string }
>();
// the caches are kept for each model, since a view depends on what the model declares
const madeFrom = new WeakMap<Model, WeakMap<TraceState, Map<string, TraceState>>>();
const projected = new WeakMap<Model, WeakMap<readonly TraceEvent[], readonly TraceEvent[]>>();

function cacheOf<K extends object, V>(caches: WeakMap<Model, WeakMap<K, V>>, model: Model) {
  const known = caches.get(model) ?? new WeakMap<K, V>();
  caches.set(model, known);
  return known;
}

/**
 * Reads a trace state as one instance sees it: that instance's values under the model's terms and
 * every other instance's under copies. Answers and presence that read the instance in use are kept
 * only where `alias` is that instance. With no `alias`, every instance's values are copies.
 */
export function stateView(model: Model, state: TraceState, alias?: string): TraceState {
  if (!isInstanced(model)) {
    return state;
  }
  const raw = viewed.get(state)?.raw ?? state;
  const states = cacheOf(madeFrom, model);
  const made = states.get(raw) ?? new Map<string, TraceState>();
  states.set(raw, made);
  const known = made.get(alias ?? "");
  if (known !== undefined) {
    return known;
  }
  const inUse = alias !== undefined && alias === raw.activeInstance;
  const own: InstanceState | undefined = raw.instances?.find((record) => record.id === alias);
  const ownScope = inUse ? own?.scope : undefined;
  const values = new Map([...raw.values].filter(([term]) => term.instanceOf === undefined));
  for (const record of raw.instances ?? []) {
    for (const [term, value] of record.values) {
      if (term.instanceOf === record.scope) {
        values.set(record.id === alias ? term : instanceCopy(term, record.id), value);
      }
    }
  }
  const enabled = new Map(
    [...raw.enabled].filter(([id]) => sharedAnswerCounts(model, id, ownScope))
  );
  for (const [id, answer] of own?.enabled ?? []) {
    if (ownAnswerCounts(model, id, own!.scope)) {
      enabled.set(id, answer);
    }
  }
  const present = new Map(
    [...(raw.present ?? [])].filter(
      ([id]) =>
        nodeInstanceScope(model, id) === undefined && (inUse || !sharedNodeReadsInstance(model, id))
    )
  );
  for (const [id, there] of own?.present ?? []) {
    if (nodeInstanceScope(model, id) === own?.scope) {
      present.set(id, there);
    }
  }
  const out: TraceState = {
    ...raw,
    values,
    enabled,
    ...(raw.present === undefined && own?.present === undefined ? {} : { present }),
  };
  made.set(alias ?? "", out);
  viewed.set(out, { model, raw, ...(alias === undefined ? {} : { alias }) });
  return out;
}

/** Reads a viewed trace state again as another view reads its own: the same instance in use. */
export function asSeenBy(state: TraceState, by: TraceState): TraceState {
  const from = viewed.get(state);
  const to = viewed.get(by);
  return from === undefined || to === undefined || from.alias === to.alias
    ? state
    : stateView(from.model, from.raw, to.alias);
}

/** Whether an input names an instance that neither of its states lists, which is a fault of the trace. */
export function unlistedInstance(event: TraceEvent): boolean {
  const listed = (state: TraceState) =>
    ((viewed.get(state)?.raw ?? state).instances ?? []).some((r) => r.id === event.instance);
  return event.instance !== undefined && !listed(event.before) && !listed(event.after);
}

/** Says why an input's instance is unknown, or undefined when the input names a listed one. */
export function unknownInstance(event: TraceEvent): string | undefined {
  return event.instance === undefined
    ? "the input names no instance"
    : unlistedInstance(event)
      ? `the input names the instance ${event.instance}, which neither of its states lists`
      : undefined;
}

/**
 * Reads every input of a trace as the instance that took it sees the state. A model with no
 * instanced scope reads the trace as it is.
 */
export function projectTrace(model: Model, trace: readonly TraceEvent[]): readonly TraceEvent[] {
  if (!isInstanced(model)) {
    return trace;
  }
  const traces = cacheOf(projected, model);
  const known = traces.get(trace);
  if (known !== undefined) {
    return known;
  }
  // an input whose instance its states do not list is read as one that names none
  const out = trace.map((event): TraceEvent => {
    const alias = unlistedInstance(event) ? undefined : event.instance;
    return {
      ...event,
      before: stateView(model, event.before, alias),
      after : stateView(model, event.after, alias),
    };
  });
  traces.set(trace, out);
  traces.set(out, out);
  return out;
}

/**
 * The paths of the copies of `terms` that an input naming no instance may have written in place
 * of the terms: one for each instance of each term's scope the input's states hold.
 */
export function unsureWrites(event: TraceEvent, terms: readonly Term[]): Set<string> {
  const out = new Set<string>();
  if (unknownInstance(event) === undefined) {
    return out;
  }
  const records = [...(event.before.instances ?? []), ...(event.after.instances ?? [])];
  for (const term of terms) {
    for (const record of records) {
      if (term.instanceOf !== undefined && record.scope === term.instanceOf) {
        out.add(instanceCopy(term, record.id).path);
      }
    }
  }
  return out;
}

/**
 * Reads a trace state once for each instance it records, each time as that instance sees the
 * state. A state that records no instance is read once as it is viewed already, and so is every
 * state of a model with no instanced scope.
 */
export function everyInstance(
  model: Model,
  state: TraceState
): { readonly label?: string; readonly state: TraceState }[] {
  const raw = viewed.get(state)?.raw ?? state;
  if (!isInstanced(model) || (raw.instances ?? []).length === 0) {
    return [{ state }];
  }
  return raw.instances!.map((record) => ({
    label: `instance ${record.id} of ${record.scope}`,
    state: stateView(model, raw, record.id),
  }));
}

/** Whether a predicate reads a term that has one value for each instance. */
export function predReadsInstance(pred: Pred): boolean {
  return readsInstance(pred);
}

/** The instanced scope a machine's surfaces lie in, or undefined for a machine of none. */
export function machineInstanceScope(model: Model, machine: string): string | undefined {
  for (const surface of model.surfaces.values()) {
    const scope = surface.machines.includes(machine)
      ? instancedScope(model, surface.scope)
      : undefined;
    if (scope !== undefined) {
      return scope;
    }
  }
  return undefined;
}

/**
 * The machine that holds an input, read from the state before it: a machine of no instanced
 * scope named on the state, or the owner on the record of the input's instance. A state that
 * names a machine of an instanced scope on itself, while it lists more than one instance, does
 * not say which instance's input it holds, and gives a doubt; so does an input that names no
 * listed instance while some instance has an owner.
 */
export function inputOwner(
  model: Model,
  event: TraceEvent
): { readonly owner?: string; readonly doubt?: string } {
  const state = viewed.get(event.before)?.raw ?? event.before;
  const records = state.instances ?? [];
  const top = state.owner;
  if (top !== undefined && machineInstanceScope(model, top) === undefined) {
    return { owner: top };
  }
  const own = unlistedInstance(event)
    ? undefined
    : records.find((record) => record.id === event.instance);
  if (own?.owner !== undefined) {
    return { owner: own.owner };
  }
  if (top !== undefined) {
    return records.length <= 1
      ? { owner: top }
      : {
          doubt: `the state names ${top} as the machine holding the input, which belongs to an instanced scope, and lists ${records.length} instances without saying whose input it holds`,
        };
  }
  const held = records.filter((record) => record.owner !== undefined);
  return own === undefined && held.length > 0
    ? {
        doubt: `${unknownInstance(event) ?? "the input names no instance"}, and ${held.map((r) => `${r.owner} holds the input of ${r.id}`).join(", ")}`,
      }
    : {};
}
