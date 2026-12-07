import { nodeIdParts, nodeKeyOf, parseNodeId, printNodeId, type NodeIdParts } from "./ids";
import { schemaProblems } from "./json_check";
import { snapshotProblems } from "./json_snapshot_check";
import { type MachineDef, type TransitionDef } from "./machine";
import {
  Model,
  type CommandDef,
  type EventPattern,
  type KeyBinding,
  type KeyChainDef,
  type KeyFallbacks,
  type NodeDef,
  type NodeState,
  type ProtocolDef,
  type RouteDef,
  type Rule,
  type ScopeDef,
  type Snapshot,
  type SurfaceDef,
  type TermSelector,
  type TraceMark,
  type Waiver,
} from "./model";
import { type Term } from "./predicate";
import { type Kind } from "./types";
import {
  JsonLookup,
  JsonNames,
  liftNonFinite,
  restoreNonFinite,
  valuesFromJSON,
  valuesToJSON,
  type KindJSON,
  type NonFiniteJSON,
  type PredJSON,
  type TermJSON,
  type TypeJSON,
  type ValueJSON,
} from "./json_values";

export type {
  KindJSON,
  NonFiniteJSON,
  PredJSON,
  TermJSON,
  TypeJSON,
  ValueJSON,
} from "./json_values";

export const SCHEMA_FORMAT = "uxmodel.schema";
export const SNAPSHOT_FORMAT = "uxmodel.snapshot";
export const JSON_VERSION = 1;

export interface CommandJSON {
  readonly id: string;
  readonly name: string;
  readonly requires?: PredJSON;
  readonly opaque: boolean;
  readonly reads: readonly string[];
  readonly writes?: readonly string[];
  readonly undoable?: boolean;
  readonly asynchronous?: boolean;
  readonly note?: string;
}

/** A node in the JSON form, with its id as three fields (owner's decision O4). */
export type NodeJSON = Omit<NodeDef, "scope" | "key" | "writes" | "present"> & {
  readonly id: NodeIdParts;
  readonly writes?: readonly string[];
  readonly present?: PredJSON;
};

/** Splits a recorded node id into its fields, and throws for text that holds no `/`. */
function idToJSON(text: string): NodeIdParts {
  const parts = parseNodeId(text);
  if (parts === undefined) {
    throw new Error(`the node id ${text} holds no /, so it names no node of a model`);
  }
  return parts;
}

export type KeyBindingJSON = Omit<KeyBinding, "when"> & { readonly when?: PredJSON };

export interface KeymapJSON {
  readonly id: string;
  readonly when?: PredJSON;
  readonly bindings: readonly KeyBindingJSON[];
}

export type TransitionJSON = Omit<TransitionDef, "when"> & { readonly when?: PredJSON };

export interface MachineJSON {
  readonly id: string;
  readonly initial: string;
  readonly when?: PredJSON;
  readonly transitions: readonly TransitionJSON[];
  readonly writes?: Readonly<Record<string, readonly string[]>>;
}

export interface FamilyJSON {
  readonly scope: string;
  readonly pattern: string;
  readonly roles: readonly string[];
  readonly members: string;
  readonly command?: string;
  readonly size?: number;
  readonly present?: PredJSON;
}

/** A protocol claim in the JSON form. The protocol is named, and a reader is given its code. */
export interface ImplementationJSON {
  readonly protocol: string;
  readonly scope: string;
  readonly as?: string;
  readonly args: {
    readonly kind?: string;
    readonly types?: Readonly<Record<string, TypeJSON>>;
  };
  readonly state: Readonly<Record<string, string>>;
  readonly actions: Readonly<Record<string, string>>;
}

export type EventPatternJSON = Omit<EventPattern, "before" | "after" | "writes"> & {
  readonly writes?: readonly string[];
  readonly before?: PredJSON;
  readonly after?: PredJSON;
};

export type TermSelectorJSON =
  | { readonly terms: readonly string[] }
  | (Omit<Exclude<TermSelector, { readonly terms: readonly Term[] }>, "except"> & {
      readonly except?: readonly string[];
    });

export type TraceMarkJSON = Omit<TraceMark, "event" | "until"> & {
  readonly event: EventPatternJSON;
  readonly until?: EventPatternJSON;
};

type RuleOf<K extends Rule["kind"]> = Extract<Rule, { kind: K }>;

/** A rule in the JSON form. A `custom` rule is code and has none. */
export type RuleJSON =
  | Exclude<
      Rule,
      { kind: "route" | "enabled" | "invariant" | "press-covered" | "trace" | "custom" }
    >
  | (Omit<RuleOf<"route">, "when"> & { readonly when?: PredJSON })
  | (Omit<RuleOf<"enabled">, "when"> & { readonly when: PredJSON })
  | (Omit<RuleOf<"invariant">, "holds"> & { readonly holds: PredJSON })
  | (Omit<RuleOf<"press-covered">, "within"> & { readonly within: PredJSON })
  | (Omit<RuleOf<"trace">, "at" | "keeps" | "since" | "ensures"> & {
      readonly at: EventPatternJSON;
      readonly keeps?: TermSelectorJSON;
      readonly since?: TraceMarkJSON;
      readonly ensures?: PredJSON;
    });

/**
 * A model in the JSON form, which a host writes and the checker reads in another process. It
 * holds everything a `Model` holds except code, and leaves out three things:
 *
 * - The readers of bound state. A term records only whether it is bound and watched, and the
 *   values come in a snapshot or a trace.
 * - The code of a protocol. A claim names its protocol, and the reader is given the protocols.
 * - A guarantee written as a `custom` rule. `omitted` lists their ids. The reader takes each one
 *   from `SchemaCode.guarantees`, and the checker reports one that code does not supply as
 *   unverified.
 */
export interface SchemaJSON {
  readonly format: typeof SCHEMA_FORMAT;
  readonly version: typeof JSON_VERSION;
  /** Every kind the form names, each after its parent. */
  readonly kinds: readonly KindJSON[];
  /** The names of the kinds the model declares, in its order. */
  readonly declaredKinds: readonly string[];
  /** Every term the form names, facts and terms only a predicate reads included. */
  readonly terms: readonly TermJSON[];
  /** The paths of the terms the model declares, in its order. */
  readonly declaredTerms: readonly string[];
  /** The bound terms, in the order they were bound. */
  readonly bindings: readonly { readonly path: string; readonly watched: boolean }[];
  readonly scopes: readonly ScopeDef[];
  readonly commands: readonly CommandJSON[];
  readonly nodes: readonly NodeJSON[];
  readonly routes: readonly RouteDef[];
  readonly keymaps: readonly KeymapJSON[];
  readonly chains: readonly KeyChainDef[];
  readonly keyFallbacks: KeyFallbacks;
  readonly machines: readonly MachineJSON[];
  readonly surfaces: readonly SurfaceDef[];
  readonly families: readonly FamilyJSON[];
  readonly implementations: readonly ImplementationJSON[];
  readonly guarantees: readonly RuleJSON[];
  /** The ids of the guarantees written as code, which the form does not hold. */
  readonly omitted: readonly string[];
  readonly waivers: readonly Waiver[];
  readonly definitions: readonly { readonly term: string; readonly is: PredJSON }[];
  readonly hostNotes: readonly string[];
  /** The paths of the terms a refused input may change; a form written before them has none. */
  readonly refusalWrites?: readonly string[];
  /** The writer's problems. A reader derives its own, and keeps these for display only. */
  readonly problems: readonly string[];
  /** Keys placed again with an equal node or family, which only the unique-keys rule reports. */
  readonly repeatedKeys?: readonly string[];
  /**
   * The problems about a declaration the form could not hold, which the reader reports, each
   * with what it concerns where that can be said.
   */
  readonly dropped?: readonly { readonly problem: string; readonly concerns?: readonly string[] }[];
  /** Why no result read from this form can stand, such as two terms that share a path. */
  readonly withdrawn: readonly string[];
  /** The numbers JSON cannot write, each written as 0 at its place and held here. */
  readonly nonFinite: readonly NonFiniteJSON[];
}

/** One instance of an instanced scope in a snapshot's JSON form. */
export interface InstanceJSON {
  readonly id: string;
  readonly scope: string;
  readonly values: readonly (readonly [string, ValueJSON])[];
  readonly openScopes?: readonly string[];
}

/**
 * A snapshot in its JSON form. A node or a command answer that belongs to an instance names the
 * instance in its own field, beside its id.
 */
export interface SnapshotJSON {
  readonly format: typeof SNAPSHOT_FORMAT;
  readonly version: typeof JSON_VERSION;
  readonly values: readonly (readonly [string, ValueJSON])[];
  readonly commands: readonly {
    readonly id: string;
    readonly instance?: string;
    readonly enabled: boolean;
    readonly refusal?: string;
    readonly pending?: boolean;
  }[];
  readonly nodes: readonly (NodeState & {
    readonly id: NodeIdParts;
    readonly instance?: string;
  })[];
  readonly openScopes: readonly string[];
  readonly activeScope?: string;
  readonly instances?: readonly InstanceJSON[];
  readonly activeInstance?: string;
}

function eventToJSON(names: JsonNames, pattern: EventPattern): EventPatternJSON {
  const { before, after, writes, ...rest } = pattern;
  return {
    ...rest,
    ...(writes === undefined ? {} : { writes: writes.map((term) => names.term(term)) }),
    ...(before === undefined ? {} : { before: names.pred(before) }),
    ...(after === undefined ? {} : { after: names.pred(after) }),
  };
}

function eventFromJSON(lookup: JsonLookup, json: EventPatternJSON): EventPattern {
  const { before, after, writes, ...rest } = json;
  return {
    ...rest,
    ...(writes === undefined ? {} : { writes: writes.map((path) => lookup.term(path)) }),
    ...(before === undefined ? {} : { before: lookup.pred(before) }),
    ...(after === undefined ? {} : { after: lookup.pred(after) }),
  };
}

function ruleToJSON(names: JsonNames, rule: Exclude<Rule, { kind: "custom" }>): RuleJSON {
  switch (rule.kind) {
    case "route": {
      const { when, ...rest } = rule;
      return { ...rest, ...(when === undefined ? {} : { when: names.pred(when) }) };
    }
    case "enabled":
      return { ...rule, when: names.pred(rule.when) };
    case "invariant":
      return { ...rule, holds: names.pred(rule.holds) };
    case "press-covered":
      return { ...rule, within: names.pred(rule.within) };
    case "trace": {
      const { at, keeps, since, ensures, ...rest } = rule;
      return {
        ...rest,
        at: eventToJSON(names, at),
        ...(keeps === undefined
          ? {}
          : {
              keeps:
                "terms" in keeps
                  ? { terms: keeps.terms.map((term) => names.term(term)) }
                  : withExcept(
                      keeps,
                      keeps.except?.map((term) => names.term(term))
                    ),
            }),
        ...(since === undefined
          ? {}
          : {
              since: {
                state: since.state,
                event: eventToJSON(names, since.event),
                ...(since.until === undefined ? {} : { until: eventToJSON(names, since.until) }),
              },
            }),
        ...(ensures === undefined ? {} : { ensures: names.pred(ensures) }),
      };
    }
    default:
      return { ...rule };
  }
}

function ruleFromJSON(lookup: JsonLookup, json: RuleJSON): Rule {
  switch (json.kind) {
    case "route": {
      const { when, ...rest } = json;
      return { ...rest, ...(when === undefined ? {} : { when: lookup.pred(when) }) };
    }
    case "enabled":
      return { ...json, when: lookup.pred(json.when) };
    case "invariant":
      return { ...json, holds: lookup.pred(json.holds) };
    case "press-covered":
      return { ...json, within: lookup.pred(json.within) };
    case "trace": {
      const { at, keeps, since, ensures, ...rest } = json;
      return {
        ...rest,
        at: eventFromJSON(lookup, at),
        ...(keeps === undefined
          ? {}
          : {
              keeps:
                "terms" in keeps
                  ? { terms: keeps.terms.map((path) => lookup.term(path)) }
                  : withExcept(
                      keeps,
                      keeps.except?.map((path) => lookup.term(path))
                    ),
            }),
        ...(since === undefined
          ? {}
          : {
              since: {
                state: since.state,
                event: eventFromJSON(lookup, since.event),
                ...(since.until === undefined ? {} : { until: eventFromJSON(lookup, since.until) }),
              },
            }),
        ...(ensures === undefined ? {} : { ensures: lookup.pred(ensures) }),
      };
    }
    default:
      return { ...json };
  }
}

function commandToJSON(names: JsonNames, def: CommandDef): CommandJSON {
  const { requires, reads, writes, ...rest } = def;
  return {
    ...rest,
    ...(requires === undefined ? {} : { requires: names.pred(requires) }),
    reads: reads.map((term) => names.term(term)),
    ...(writes === undefined ? {} : { writes: writes.map((term) => names.term(term)) }),
  };
}

function commandFromJSON(lookup: JsonLookup, json: CommandJSON): CommandDef {
  const { requires, reads, writes, ...rest } = json;
  return {
    ...rest,
    ...(requires === undefined ? {} : { requires: lookup.pred(requires) }),
    reads: reads.map((path) => lookup.term(path)),
    ...(writes === undefined ? {} : { writes: writes.map((path) => lookup.term(path)) }),
  };
}

function machineToJSON(names: JsonNames, def: MachineDef): MachineJSON {
  return {
    id     : def.id,
    initial: def.initial,
    ...(def.when === undefined ? {} : { when: names.pred(def.when) }),
    transitions: def.transitions.map(({ when, ...rest }) => ({
      ...rest,
      ...(when === undefined ? {} : { when: names.pred(when) }),
    })),
    ...(def.writes === undefined
      ? {}
      : {
          writes: Object.fromEntries(
            Object.entries(def.writes).map(([handler, terms]) => [
              handler,
              terms.map((term) => names.term(term)),
            ])
          ),
        }),
  };
}

function machineFromJSON(lookup: JsonLookup, json: MachineJSON): MachineDef {
  return {
    id     : json.id,
    initial: json.initial,
    ...(json.when === undefined ? {} : { when: lookup.pred(json.when) }),
    transitions: json.transitions.map(({ when, ...rest }) => ({
      ...rest,
      ...(when === undefined ? {} : { when: lookup.pred(when) }),
    })),
    ...(json.writes === undefined
      ? {}
      : {
          writes: Object.fromEntries(
            Object.entries(json.writes).map(([handler, paths]) => [
              handler,
              paths.map((path) => lookup.term(path)),
            ])
          ),
        }),
  };
}

/**
 * Writes a model in its JSON form, for every model `Model` accepts. The form names a term by its
 * path and a kind by its name, so of two objects with one name it keeps the first and lists the
 * clash under `withdrawn`. A model read from such a form decides nothing, and nor does the live
 * model.
 */
export function schemaToJSON(model: Model): SchemaJSON {
  const names = new JsonNames();
  // the declared terms are named first, so that the list of every term starts in the model's order
  const declaredTerms = [...model.terms.values()].map((term) => names.term(term));
  const declaredKinds = [...model.kinds.values()].map((k) => names.kind(k));
  const bindings = [...model.bindings.values()].map((binding) => ({
    path   : names.term(binding.term),
    watched: binding.watched,
  }));
  const commands = [...model.commands.values()].map((def) => commandToJSON(names, def));
  const nodes = [...model.nodes.values()].map(
    ({ scope, key, writes, present, ...rest }): NodeJSON => ({
      id: nodeIdParts({ scope, key }),
      ...rest,
      ...(writes === undefined ? {} : { writes: writes.map((term) => names.term(term)) }),
      ...(present === undefined ? {} : { present: names.pred(present) }),
    })
  );
  const keymaps = [...model.keymaps.values()].map((def) => ({
    id: def.id,
    ...(def.when === undefined ? {} : { when: names.pred(def.when) }),
    bindings: def.bindings.map(({ when, ...binding }) => ({
      ...binding,
      ...(when === undefined ? {} : { when: names.pred(when) }),
    })),
  }));
  const machines = [...model.machines.values()].map((def) => machineToJSON(names, def));
  const families = model.families.map(({ present, ...def }): FamilyJSON => ({
    ...def,
    members: names.term(def.members),
    ...(present === undefined ? {} : { present: names.pred(present) }),
  }));
  const implementations = model.implementations.map((impl): ImplementationJSON => ({
    protocol: impl.protocol.name,
    scope   : impl.scope,
    ...(impl.as === undefined ? {} : { as: impl.as }),
    args: {
      ...(impl.args.kind === undefined ? {} : { kind: names.kind(impl.args.kind) }),
      ...(impl.args.types === undefined
        ? {}
        : {
            types: Object.fromEntries(
              Object.entries(impl.args.types).map(([slot, type]) => [slot, names.type(type)])
            ),
          }),
    },
    state: Object.fromEntries(
      Object.entries(impl.state).map(([slot, term]) => [slot, names.term(term)])
    ),
    actions: { ...impl.actions },
  }));
  const guarantees: RuleJSON[] = [];
  const omitted = [...model.missingGuarantees];
  for (const rule of model.guarantees) {
    if (rule.kind === "custom") {
      omitted.push(rule.id);
    } else {
      guarantees.push(ruleToJSON(names, rule));
    }
  }
  const definitions = model.definitions.map((definition) => ({
    term: names.term(definition.term),
    is  : names.pred(definition.is),
  }));
  const refusalWrites = model.refusalWrites.map((term) => names.term(term));
  const terms = names.termsJSON();
  const form = {
    format : SCHEMA_FORMAT,
    version: JSON_VERSION,
    kinds  : names.kindsJSON(),
    declaredKinds,
    terms,
    declaredTerms,
    bindings,
    scopes: [...model.scopes.values()].map((def) => ({ ...def })),
    commands,
    nodes,
    routes: model.routes.map((route) => ({ ...route })),
    keymaps,
    chains      : [...model.chains.values()].map((def) => ({ ...def })),
    keyFallbacks: { ...model.keyFallbacks },
    machines,
    surfaces: [...model.surfaces.values()].map((def) => ({ ...def })),
    families,
    implementations,
    guarantees,
    omitted,
    waivers: model.waivers.map((waiver) => ({ ...waiver })),
    definitions,
    hostNotes: [...model.hostNotes],
    refusalWrites,
    problems    : [...new Set([...model.problems, ...model.formProblems])],
    repeatedKeys: [...model.repeatedKeys],
    dropped: model.dropped.map((problem) => {
      const concerns = model.concerns.get(problem);
      return concerns === undefined ? { problem } : { problem, concerns: [...concerns] };
    }),
    withdrawn   : [...new Set([...model.withdrawn, ...names.clashes()])],
  } as const;
  const { json, nonFinite } = liftNonFinite(form);
  return { ...json, nonFinite };
}

/** A model read from its JSON form, with every term the form names. */
export interface ReadSchema {
  readonly model: Model;
  /** Every term by its path, the facts and the terms only a predicate reads included. */
  readonly terms: ReadonlyMap<string, Term>;
}

function unreadable(): never {
  throw new Error("a model read from JSON has no live state; its values come in a snapshot");
}

/** The code a model read from JSON is checked with. */
export interface SchemaCode {
  /** The protocols the model's claims name. */
  readonly protocols: readonly ProtocolDef[];
  /**
   * The terms that code names, such as the facts of `Pointer` that a profile's assumptions read.
   * The checker tells terms apart by identity, so a rule or a profile that names a term the
   * model rebuilt from its path reads a different term, and a proof or a violation may then
   * stand on an assumption that never applied. Pass every term the rules and profiles name.
   */
  readonly terms: readonly Term[];
  /**
   * The kinds that code names, such as one a protocol's slot type refers to. A kind the reader
   * rebuilt from its name is a different object, and the checker compares kinds by identity.
   */
  readonly kinds?: readonly Kind[];
  /** The guarantees written as code, which the reader adds where the form lists their ids. */
  readonly guarantees?: readonly Rule[];
}

/**
 * Reads a model from its JSON form, with the code it is checked with. The model is built through
 * the methods code uses, so it derives its problems from what the form holds. The problems the
 * form records are kept apart for display, and decide nothing.
 */
export function schemaFromJSON(input: SchemaJSON, code: SchemaCode): ReadSchema {
  const raw: unknown = input;
  if (
    typeof raw !== "object" ||
    raw === null ||
    input.format !== SCHEMA_FORMAT ||
    input.version !== JSON_VERSION
  ) {
    throw new Error(`expected ${SCHEMA_FORMAT} version ${JSON_VERSION}`);
  }
  const json = structuredClone(input);
  const nonFinite: unknown = json.nonFinite;
  const problems = [
    ...(Array.isArray(nonFinite)
      ? restoreNonFinite(json, json.nonFinite)
      : ["nonFinite: expected a list"]),
    ...schemaProblems(json as unknown as Readonly<Record<string, unknown>>),
  ];
  if (problems.length > 0) {
    const list = problems.map((problem) => `\n- ${problem}`).join("");
    throw new Error(`the JSON form is malformed:${list}`);
  }
  const { protocols } = code;
  const lookup = new JsonLookup(json.kinds, json.terms, code.terms, code.kinds);
  const model = new Model();
  model.fromJSON = true;
  // every part goes through the methods code uses, so the model derives its own problems
  for (const name of json.declaredKinds) {
    model.addKind(lookup.kind(name));
  }
  for (const path of json.declaredTerms) {
    model.addTerm(lookup.term(path));
  }
  for (const { path, watched } of json.bindings) {
    model.bind(lookup.term(path), unreadable, watched);
  }
  for (const def of json.scopes) {
    model.addScope({ ...def });
  }
  for (const def of json.commands) {
    model.addCommand(commandFromJSON(lookup, def));
  }
  for (const { id, writes, present, ...rest } of json.nodes) {
    model.addNode({
      scope: id.scope,
      key  : nodeKeyOf(id),
      ...rest,
      ...(writes === undefined ? {} : { writes: writes.map((path) => lookup.term(path)) }),
      ...(present === undefined ? {} : { present: lookup.pred(present) }),
    });
  }
  for (const route of json.routes) {
    model.addRoute({ ...route });
  }
  for (const def of json.keymaps) {
    model.addKeymap({
      id: def.id,
      ...(def.when === undefined ? {} : { when: lookup.pred(def.when) }),
      bindings: def.bindings.map(({ when, ...binding }) => ({
        ...binding,
        ...(when === undefined ? {} : { when: lookup.pred(when) }),
      })),
    });
  }
  for (const def of json.chains) {
    model.setChain({ ...def });
  }
  model.keyFallbacks = { ...json.keyFallbacks };
  for (const def of json.machines) {
    model.addMachine(machineFromJSON(lookup, def));
  }
  for (const def of json.surfaces) {
    model.setSurface({ ...def });
  }
  for (const { present, ...def } of json.families) {
    model.addFamily({
      ...def,
      members: lookup.term(def.members),
      ...(present === undefined ? {} : { present: lookup.pred(present) }),
    });
  }
  const byName = new Map(protocols.map((protocol) => [protocol.name, protocol]));
  for (const impl of json.implementations) {
    const protocol = byName.get(impl.protocol);
    if (protocol === undefined) {
      throw new Error(`a claim names the protocol ${impl.protocol}, and none was supplied`);
    }
    const { kind, types } = impl.args;
    model.implement({
      protocol,
      scope: impl.scope,
      ...(impl.as === undefined ? {} : { as: impl.as }),
      args: {
        ...(kind === undefined ? {} : { kind: lookup.kind(kind) }),
        ...(types === undefined
          ? {}
          : {
              types: Object.fromEntries(
                Object.entries(types).map(([slot, type]) => [slot, lookup.type(type)])
              ),
            }),
      },
      state: Object.fromEntries(
        Object.entries(impl.state).map(([slot, path]) => [slot, lookup.term(path)])
      ),
      actions: { ...impl.actions },
    });
  }
  for (const rule of json.guarantees) {
    model.guarantee(ruleFromJSON(lookup, rule));
  }
  for (const id of json.omitted) {
    const supplied = code.guarantees?.find((rule) => rule.id === id);
    if (supplied === undefined) {
      model.missingGuarantees.push(id);
    } else {
      model.guarantee(supplied);
    }
  }
  for (const waiver of json.waivers) {
    model.waive({ ...waiver });
  }
  for (const entry of json.definitions) {
    model.define(lookup.term(entry.term), lookup.pred(entry.is));
  }
  model.hostNotes.push(...json.hostNotes);
  model.refusalWrites.push(...(json.refusalWrites ?? []).map((path) => lookup.term(path)));
  // a problem about a declaration the form could not hold is the writer's, and stands as one
  for (const { problem, concerns } of json.dropped ?? []) {
    model.report(problem, { dropped: true, ...(concerns === undefined ? {} : { concerns }) });
  }
  for (const twice of json.repeatedKeys ?? []) {
    if (!model.repeatedKeys.includes(twice)) {
      model.repeatedKeys.push(twice);
    }
  }
  model.formProblems.push(...json.problems.filter((problem) => !model.problems.includes(problem)));
  model.withdrawn.push(...json.withdrawn);
  return { model, terms: lookup.terms };
}

/** Writes a snapshot in its JSON form. Throws for a value the form cannot hold. */
export function snapshotToJSON(snapshot: Snapshot): SnapshotJSON {
  const names = { term: (term: Term) => term.path };
  const records = snapshot.instances ?? [];
  return {
    format    : SNAPSHOT_FORMAT,
    version   : JSON_VERSION,
    values    : valuesToJSON(snapshot.values, names),
    commands: [
      ...[...snapshot.commands].map(([id, state]) => ({ id, ...state })),
      ...records.flatMap((record) =>
        [...(record.commands ?? [])].map(([id, state]) => ({ id, instance: record.id, ...state }))
      ),
    ],
    nodes: [
      ...[...snapshot.nodes].map(([id, state]) => ({ id: idToJSON(id), ...state })),
      ...records.flatMap((record) =>
        [...(record.nodes ?? [])].map(([id, state]) => ({
          id      : idToJSON(id),
          instance: record.id,
          ...state,
        }))
      ),
    ],
    openScopes: [...snapshot.openScopes],
    ...(snapshot.activeScope === undefined ? {} : { activeScope: snapshot.activeScope }),
    ...(snapshot.instances === undefined
      ? {}
      : {
          instances: records.map((record) => ({
            id    : record.id,
            scope : record.scope,
            values: valuesToJSON(record.values, names),
            ...(record.openScopes === undefined ? {} : { openScopes: [...record.openScopes] }),
          })),
        }),
    ...(snapshot.activeInstance === undefined ? {} : { activeInstance: snapshot.activeInstance }),
  };
}

/**
 * Reads a snapshot from its JSON form against the model it was taken from, as `schemaFromJSON`
 * read it. Throws one error listing every problem `snapshotProblems` finds.
 */
export function snapshotFromJSON(json: SnapshotJSON, schema: ReadSchema): Snapshot {
  const raw: unknown = json;
  if (
    typeof raw !== "object" ||
    raw === null ||
    json.format !== SNAPSHOT_FORMAT ||
    json.version !== JSON_VERSION
  ) {
    throw new Error(`expected ${SNAPSHOT_FORMAT} version ${JSON_VERSION}`);
  }
  const problems = snapshotProblems(json, schema);
  if (problems.length > 0) {
    const list = problems.map((problem) => `\n- ${problem}`).join("");
    throw new Error(`the snapshot's JSON form is malformed:${list}`);
  }
  const term = (path: string) => schema.terms.get(path)!;
  const nodesOf = (instance?: string) =>
    new Map(
      json.nodes
        .filter((entry) => entry.instance === instance)
        .map(({ id, instance: _, ...state }) => [printNodeId(id), state])
    );
  const commandsOf = (instance?: string) =>
    new Map(
      json.commands
        .filter((entry) => entry.instance === instance)
        .map(({ id, instance: _, ...state }) => [id, state])
    );
  return {
    values    : valuesFromJSON(json.values, term),
    commands  : commandsOf(undefined),
    nodes     : nodesOf(undefined),
    openScopes: [...json.openScopes],
    ...(json.activeScope === undefined ? {} : { activeScope: json.activeScope }),
    ...(json.instances === undefined
      ? {}
      : {
          instances: json.instances.map((record) => {
            const nodes = nodesOf(record.id);
            const commands = commandsOf(record.id);
            return {
              id    : record.id,
              scope : record.scope,
              values: valuesFromJSON(record.values, term),
              ...(nodes.size === 0 ? {} : { nodes }),
              ...(commands.size === 0 ? {} : { commands }),
              ...(record.openScopes === undefined ? {} : { openScopes: [...record.openScopes] }),
            };
          }),
        }),
    ...(json.activeInstance === undefined ? {} : { activeInstance: json.activeInstance }),
  };
}

// the `all` form of a selector, with its left-out terms carried across the form
function withExcept<T>(
  keeps: { readonly all: true; readonly exceptWrites?: boolean; readonly exceptDerived?: boolean },
  except: readonly T[] | undefined
) {
  return {
    all: true as const,
    ...(keeps.exceptWrites === undefined ? {} : { exceptWrites: keeps.exceptWrites }),
    ...(keeps.exceptDerived === undefined ? {} : { exceptDerived: keeps.exceptDerived }),
    ...(except === undefined ? {} : { except }),
  };
}
