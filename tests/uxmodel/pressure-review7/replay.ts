// Builds a model from a JSON form in the test, through the `Model` methods alone, as code with
// the same content would. It is the in-memory model a read form is compared with
import { type SchemaCode, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { JsonLookup, type PredJSON } from "../../../scripts/uxmodel/json_values";
import {
  Model,
  type EventPattern,
  type ProtocolDef,
  type Rule,
} from "../../../scripts/uxmodel/model";
import { type Term } from "../../../scripts/uxmodel/predicate";

type Loose = Record<string, unknown>;

export function replay(json: SchemaJSON, code: SchemaCode): Model {
  const at = new JsonLookup(json.kinds, json.terms, code.terms, code.kinds);
  const term = (path: string): Term => at.term(path);
  const pred = (p: PredJSON | undefined) => (p === undefined ? undefined : at.pred(p));
  const event = (e: Loose): EventPattern => {
    const { before, after, ...rest } = e;
    return {
      ...rest,
      ...(before === undefined ? {} : { before: pred(before as PredJSON) }),
      ...(after === undefined ? {} : { after: pred(after as PredJSON) }),
    };
  };
  const rule = (r: Loose): Rule => {
    const out: Loose = { ...r };
    for (const key of ["when", "holds", "within", "ensures"]) {
      if (r[key] !== undefined) {
        out[key] = pred(r[key] as PredJSON);
      }
    }
    if (r.kind === "trace") {
      out.at = event(r.at as Loose);
      const keeps = r.keeps as Loose | undefined;
      if (keeps !== undefined && Array.isArray(keeps.terms)) {
        out.keeps = { terms: (keeps.terms as string[]).map(term) };
      }
      const since = r.since as Loose | undefined;
      if (since !== undefined) {
        out.since = {
          state: since.state,
          event: event(since.event as Loose),
          ...(since.until === undefined ? {} : { until: event(since.until as Loose) }),
        };
      }
    }
    return out as unknown as Rule;
  };

  const model = new Model();
  json.declaredKinds.forEach((name) => model.addKind(at.kind(name)));
  json.declaredTerms.forEach((path) => model.addTerm(term(path)));
  json.bindings.forEach((b) => model.bind(term(b.path), () => undefined, b.watched));
  json.scopes.forEach((s) => model.addScope({ ...s }));
  for (const c of json.commands) {
    model.addCommand({
      ...c,
      requires: pred(c.requires),
      reads   : c.reads.map(term),
      writes  : c.writes?.map(term),
    });
  }
  for (const { id, writes, present, ...rest } of json.nodes) {
    const key = id.kind === undefined ? id.subject : `${id.kind}:${id.subject}`;
    model.addNode({
      ...rest,
      scope: id.scope,
      key,
      writes : writes?.map(term),
      present: pred(present),
    });
  }
  json.routes.forEach((r) => model.addRoute({ ...r }));
  for (const k of json.keymaps) {
    model.addKeymap({
      id      : k.id,
      when    : pred(k.when),
      bindings: k.bindings.map(({ when, ...b }) => ({ ...b, when: pred(when) })),
    });
  }
  json.chains.forEach((c) => model.setChain({ ...c }));
  model.keyFallbacks = { ...json.keyFallbacks };
  for (const m of json.machines) {
    model.addMachine({
      id         : m.id,
      initial    : m.initial,
      when       : pred(m.when),
      transitions: m.transitions.map((t) => ({ ...t, when: pred(t.when) })),
      writes:
        m.writes === undefined
          ? undefined
          : Object.fromEntries(Object.entries(m.writes).map(([h, ps]) => [h, ps.map(term)])),
    });
  }
  json.surfaces.forEach((s) => model.setSurface({ ...s }));
  json.families.forEach(({ present, ...f }) =>
    model.addFamily({ ...f, members: term(f.members), present: pred(present) })
  );
  const protocols = new Map<string, ProtocolDef>(code.protocols.map((p) => [p.name, p]));
  for (const impl of json.implementations) {
    model.implement({
      protocol: protocols.get(impl.protocol)!,
      scope   : impl.scope,
      as      : impl.as,
      args: {
        kind : impl.args.kind === undefined ? undefined : at.kind(impl.args.kind),
        types:
          impl.args.types === undefined
            ? undefined
            : Object.fromEntries(Object.entries(impl.args.types).map(([s, t]) => [s, at.type(t)])),
      },
      state   : Object.fromEntries(Object.entries(impl.state).map(([s, p]) => [s, term(p)])),
      actions : { ...impl.actions },
    });
  }
  json.guarantees.forEach((g) => model.guarantee(rule(g as unknown as Loose)));
  json.waivers.forEach((w) => model.waive({ ...w }));
  json.definitions.forEach((d) => model.define(term(d.term), at.pred(d.is)));
  return model;
}
