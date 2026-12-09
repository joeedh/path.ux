import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../scripts/uxmodel/check";
import { rulesText } from "../../scripts/uxmodel/emit";
import { schemaFromJSON, schemaToJSON, type SchemaJSON } from "../../scripts/uxmodel/json";
import { schemaProblems } from "../../scripts/uxmodel/json_check";
import { QuietRefusal } from "../../scripts/uxmodel/library";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { state, type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { enumOf, num, str } from "../../scripts/uxmodel/types";
import { appOf, Probe } from "./probe";

const mode = state("q.mode", enumOf("QMode", "paint", "shape"));
const label = state("q.label", str);
const zoom = state("q.zoom", num);
const other = state("q.other", num);

// the checks that hold what an input changes; key dispatch of these hand-made inputs is not probed
const WRITES = [
  "trace.quiet-refusal",
  "conformance.declared-change",
  "conformance.writes",
  "command-writes",
];
const UNKNOWN = "unknown the listeners do not say";

/** An editor with a bound control, a text field, a keymap and a command, as the paint app has. */
function make() {
  const ctx = { mode: "paint", label: "Draw", zoom: 1, other: 0 };
  const Go = tool({ id: "q.go", name: "Go", writes: [], run: () => {} });
  const ids = { control: "", field: "" };
  const app = appOf(
    ctx,
    new Probe<typeof ctx>("ed", [keymap("ed", [["G", Go]])], (ux) => {
      ux.state(mode, () => ctx.mode)
        .state(label, () => ctx.label)
        .state(zoom, () => ctx.zoom)
        .state(other, () => ctx.other);
      ux.toolbar().tool(Go);
      ids.control = ux.bound("mode", mode, (value) => {
        ctx.mode = value as string;
      });
      ids.field = ux.textField("label", "Label").node;
    })
  );
  app.click("ed/cmd:q.go");
  const base = app.trace[0];
  /** The click rewritten as another input, with `changes` across it. */
  const input = (fields: Partial<TraceEvent>, changes: [Term, unknown][]): TraceEvent => ({
    ...base,
    command: undefined,
    ran    : false,
    ...fields,
    after: { ...base.before, values: new Map([...base.before.values, ...changes]) },
  });
  const findings = (event: TraceEvent) =>
    check(app.model, rulesFor(app.model, "test", [QuietRefusal]), { trace: [event] })
      .filter((f) => f.status === "violated" || f.status === "unverified")
      .filter((f) => WRITES.some((id) => f.rule.startsWith(id)))
      // a one-input trace tests nothing by comparison with an earlier state
      .filter((f) => !f.message.startsWith("no recorded input was compared"))
      .map((f) => `${f.rule} ${f.status}: ${f.message}`);
  return { ids, input, findings };
}

describe("trace.quiet-refusal: a taker with no command is held by its own check", () => {
  it("leaves a control to the check of what it is bound to", () => {
    const { ids, input, findings } = make();
    const edit = { input: `edit ${ids.control}`, takenBy: `control ${ids.control}` };
    expect(findings(input(edit, [[mode, "shape"]]))).toEqual([]);
    expect(
      findings(
        input(edit, [
          [mode, "shape"],
          [other, 1],
        ])
      )
    ).toEqual([
      "conformance.declared-change violated: input 0 (edit ed/prop:mode): q.other changed, and the control writes only q.mode",
    ]);
  });

  it("leaves a field with no writes and a keymap's handler stage to a doubt", () => {
    const { ids, input, findings } = make();
    // nothing declares what a field with no writes or a keymap's handler changes
    const typed = input({ input: "key A", takenBy: `field ${ids.field}` }, [
      [label, "Drawa"],
      [other, 1],
    ]);
    const handled = input({ input: "key Space", takenBy: "keymap ed" }, [
      [zoom, 2],
      [other, 1],
    ]);
    expect(findings(typed)).toEqual([
      `conformance.declared-change unverified: input 0 (key A): q.label, q.other changed, and the field ${ids.field} declares no writes, so nothing says what it may change`,
    ]);
    expect(findings(handled)).toEqual([
      "conformance.declared-change unverified: input 0 (key Space): q.zoom, q.other changed, and nothing of the model declares what keymap ed may change",
    ]);
  });

  it("doubts an unknown taker, and still holds an input nothing took", () => {
    const { input, findings } = make();
    expect(findings(input({ input: "key Space", takenBy: UNKNOWN }, [[zoom, 2]]))).toEqual([
      "trace.quiet-refusal unverified: not compared, because the trace does not say what took it: the listeners do not say, so whether anything took it is not said",
      "conformance.declared-change unverified: input 0 (key Space): q.zoom changed, and the trace does not say what took it: the listeners do not say",
    ]);
    expect(findings(input({ input: "key Space", takenBy: "nothing" }, [[zoom, 2]]))).toEqual([
      "trace.quiet-refusal violated: q.zoom changed",
      "conformance.declared-change violated: input 0 (key Space): q.zoom changed though nothing declared took it",
    ]);
  });

  it("leaves raw code to the doubt the declared-change check already gives", () => {
    const { input, findings } = make();
    expect(findings(input({ input: "key Space", takenBy: "raw a listener" }, [[zoom, 2]]))).toEqual(
      [
        "conformance.declared-change unverified: input 0 (key Space): q.zoom changed in code the model cannot read",
      ]
    );
  });
});

describe("trace.quiet-refusal: a refusal is held whatever taker the record names", () => {
  const why = `q.go refused it ("no"), and q.other changed, which neither q.go's writes nor the model's refusal writes declare`;
  it.each(["control ed/prop:mode", "field ed/field:label", "keymap ed", UNKNOWN])(
    "reports a refused command's change taken by %s",
    (takenBy) => {
      const { input, findings } = make();
      const refused = input({ input: "key G", takenBy, command: "q.go", refusal: "no" }, [
        [other, 1],
      ]);
      expect(findings(refused)).toEqual([
        'trace.quiet-refusal violated: q.go refused it ("no"), and q.other changed',
        "conformance.declared-change unverified: input 0 (key G): q.other changed outside what q.go declares, which conformance.writes and command-writes:q.go judge, so this check does not count the input",
        `conformance.writes violated: input 0 (key G): ${why}`,
        `command-writes:q.go violated: input 0 (key G): ${why}`,
      ]);
    }
  );
});

describe("trace.quiet-refusal: its pattern in text and JSON", () => {
  it("reads as what it picks, and travels in the JSON form", () => {
    const app = appOf({}, new Probe("ed", [], () => {}));
    expect(rulesText(rulesFor(app.model, "t", [QuietRefusal])).split("\n")).toContain(
      "rule trace.quiet-refusal: keep all state across an input that a command refuses or nothing takes"
    );
    app.model.guarantees.push(QuietRefusal);
    const json = JSON.parse(JSON.stringify(schemaToJSON(app.model))) as SchemaJSON;
    const back = schemaFromJSON(json, { protocols: [], terms: [] }).model.guarantees.at(-1);
    expect(back?.kind === "trace" && back.at).toEqual({ refusedOrUntaken: true });
    const rules = json.guarantees as unknown as { at: Record<string, unknown> }[];
    rules.at(-1)!.at = { refusedOrUntaken: false };
    expect(schemaProblems(json as never).join(" ")).toMatch(/refusedOrUntaken/);
  });
});
