import { transitionText } from "../../scripts/uxmodel/machine";
import { type Model } from "../../scripts/uxmodel/model";
import { type TraceEvent } from "../../scripts/uxmodel/trace";

// What the recorded sessions reached of the model: machine rows, commands that ran, keymap entries
// and controls. A rule observed over sessions that never reach a row says nothing about that row

/** What one trace reached, each as the key `coverageText` lists. */
export interface Coverage {
  readonly rows: ReadonlySet<string>;
  readonly commands: ReadonlySet<string>;
  readonly keys: ReadonlySet<string>;
  readonly controls: ReadonlySet<string>;
  /** Commands that ran only from code: a test's `execTool`, recorded as `other tool …`. */
  readonly fromCode: ReadonlySet<string>;
}

const rowKey = (machine: string, row: number) => `${machine} row ${row}`;
const keyKey = (keymap: string, chord: string) => `${keymap} ${chord}`;

export function traceCoverage(trace: readonly TraceEvent[]): Coverage {
  const rows = new Set<string>();
  const commands = new Set<string>();
  const keys = new Set<string>();
  const controls = new Set<string>();
  const fromCode = new Set<string>();
  for (const event of trace) {
    if (event.step !== undefined) {
      rows.add(rowKey(event.step.machine, event.step.row));
    }
    if (event.command !== undefined && event.ran) {
      (event.input.startsWith("other tool ") ? fromCode : commands).add(event.command);
    }
    const keymap = /^keymap (\S+)/.exec(event.takenBy)?.[1];
    const chord = /^key (.+)$/.exec(event.input)?.[1];
    if (keymap !== undefined && chord !== undefined) {
      keys.add(keyKey(keymap.replace(/#\d+$/, ""), chord));
    }
    // a control took the input, or the input landed on it: a click, an edit or a pointer event
    const control =
      /^control (.+)$/.exec(event.takenBy)?.[1] ??
      /^(?:click|edit|pointer \S+) (\S+\/\S.*)$/.exec(event.input)?.[1];
    if (control !== undefined) {
      controls.add(control);
    }
  }
  return { rows, commands, keys, controls, fromCode };
}

/** The model's own lists, keyed as `traceCoverage` keys what a trace reached. */
function modelLists(model: Model) {
  const rows = new Map<string, string>();
  for (const def of model.machines.values()) {
    def.transitions.forEach((t, i) => rows.set(rowKey(def.id, i), transitionText(t)));
  }
  const keys = new Map<string, string>();
  for (const keymap of model.keymaps.values()) {
    for (const binding of keymap.bindings) {
      keys.set(keyKey(keymap.id, binding.chord), binding.command ?? "its handler");
    }
  }
  return {
    rows,
    commands: new Map([...model.commands.keys()].map((id) => [id, ""])),
    keys,
    controls: new Map([...model.nodes.keys()].map((id) => [id, ""])),
  };
}

/** The coverage of all the traces: for each list, how much was reached and what never was. */
export function coverageText(model: Model, all: readonly Coverage[]): string {
  const lists = modelLists(model);
  const out: string[] = ["## coverage (a command counts when an input ran it, not a test's code)"];
  const code = new Set(all.flatMap((c) => [...c.fromCode]));
  for (const name of ["rows", "commands", "keys", "controls"] as const) {
    const listed = lists[name];
    // a list's item is listed once, as `Layer/*`, and reached as each of its items
    const listedAs = (k: string) => (listed.has(k) ? k : k.replace(/\/[^/]+$/, "/*"));
    const reached = new Set(all.flatMap((c) => [...c[name]].map(listedAs)));
    const never = [...listed.keys()].filter((k) => !reached.has(k)).sort();
    const outside = [...reached].filter((k) => !listed.has(k)).sort();
    const note = (k: string) =>
      `${listed.get(k) ? ` (${listed.get(k)})` : ""}${name === "commands" && code.has(k) ? ", run only from code" : ""}`;
    out.push(`${name}: ${listed.size - never.length} of ${listed.size} reached`);
    out.push(...never.map((k) => `  never: ${k}${note(k)}`));
    out.push(...outside.map((k) => `  reached, and not in the model's list: ${k}`));
  }
  return out.join("\n");
}
