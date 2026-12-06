import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../../scripts/uxmodel/json";
import { traceFromJSON, traceToJSON, type TraceJSON } from "../../../scripts/uxmodel/json_trace";
import { Mode, Pointer, Selection } from "../../../scripts/uxmodel/library";
import { houseRules } from "../../../scripts/uxmodel/mockapps/house_rules";
import { Clipboard, Modal, Searchable } from "../../../scripts/uxmodel/mockapps/notes_protocols";
import { type App } from "../../../scripts/uxmodel/mockhost/host";
import { type Model, type Rule } from "../../../scripts/uxmodel/model";
import { type TraceEvent } from "../../../scripts/uxmodel/trace";

// helpers for the probes of the trace forms a recorder that cannot know everything writes

export const code = {
  protocols: [Selection, Mode, Clipboard, Modal, Searchable],
  terms    : Object.values(Pointer),
};

export const line = (f: Finding) => `${f.rule} ${f.status} ${f.subject}: ${f.message}`;

/** The findings of `trace` against the app's model and house rules, with `extra` rules. */
export function findings(app: App<unknown>, trace: readonly TraceEvent[], extra: Rule[] = []) {
  const rules = rulesFor(app.model, "desktop", houseRules);
  return check(app.model, { ...rules, rules: [...rules.rules, ...extra] }, { trace });
}

/** What `after` reports that `before` did not, each as a line. */
export function added(before: readonly Finding[], after: readonly Finding[]): string[] {
  const was = new Set(before.map(line));
  return after.map(line).filter((text) => !was.has(text));
}

/** The violations `after` reports that `before` did not. */
export function newlyViolated(before: readonly Finding[], after: readonly Finding[]): string[] {
  return added(before, after).filter((text) => text.includes(" violated "));
}

/** The model read back from its JSON form. */
export function schemaOf(model: Model) {
  return schemaFromJSON(JSON.parse(JSON.stringify(schemaToJSON(model))) as SchemaJSON, code);
}

/** A trace through its JSON form and back. */
export function roundTrip(model: Model, trace: readonly TraceEvent[]): TraceEvent[] {
  const json = JSON.parse(JSON.stringify(traceToJSON(trace))) as TraceJSON;
  return traceFromJSON(json, schemaOf(model));
}

/** The problems `traceFromJSON` lists for `json`, one entry each; empty when it reads. */
export function jsonProblems(model: Model, json: unknown): string[] {
  try {
    traceFromJSON(json as TraceJSON, schemaOf(model));
    return [];
  } catch (error) {
    return String(error).split("\n- ").slice(1);
  }
}
