// Review 7, item B: evidence keyed by term objects other than the model's own withdraws the
// results, and a custom rule's lookups by such an object leave its findings unverified
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import {
  schemaFromJSON,
  schemaToJSON,
  snapshotFromJSON,
  snapshotToJSON,
} from "../../../scripts/uxmodel/json";
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { eq, state, type Term } from "../../../scripts/uxmodel/predicate";
import { bool, num } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe, statusOf } from "../probe";

const decided = (out: readonly Finding[]) =>
  out.filter((f) => f.status !== "unverified").map((f) => `${f.rule} ${f.status}: ${f.message}`);
const readBack = (json: unknown, terms: readonly Term[] = []) =>
  schemaFromJSON(JSON.parse(JSON.stringify(json)), { protocols: [], terms });

describe("review 7 B: a model read from JSON, checked with live evidence", () => {
  it("withdraws valid-state over a live snapshot keyed by the code's terms", () => {
    const n = state("r7b.n", num);
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.state(n, () => 3);
      })
    );
    const read = readBack(schemaToJSON(app.model)).model;
    const rules: Rule[] = [{ kind: "valid-state", id: "vs", why: "x" }];
    const out = check(read, rulesFor(read, "t", rules), { snapshot: app.snapshot() });
    expect(decided(out)).toEqual([
      "well-formed violated: two different terms share the path r7b.n",
    ]);
    expect(statusOf(out, "vs")).toEqual(["unverified"]);
  });

  it("withdraws every result over a live trace keyed by the code's terms", () => {
    const n = state("r7b.tn", num);
    const m = state("r7b.tm", num);
    const doc = { n: 0, m: 0 };
    const Inc = tool({
      id    : "r7b.inc",
      name  : "Inc",
      writes: [n],
      run: (d: typeof doc) => {
        d.n++;
      },
    });
    const app = appOf(
      doc,
      new Probe<typeof doc>("a", [keymap("km", [["X", Inc]])], (ux) => {
        ux.state(n, () => doc.n).state(m, () => doc.m);
      })
    );
    app.pressKey("X");
    const read = readBack(schemaToJSON(app.model));
    const rules: Rule[] = [
      { kind: "invariant", id: "inv", why: "x", holds: eq(read.terms.get(m.path)!, 0) },
    ];
    const out = check(read.model, rulesFor(read.model, "t", rules), { trace: app.trace });
    expect(decided(out)).toEqual([
      "well-formed violated: two different terms share the path r7b.tn, r7b.tm",
    ]);
  });

  it("withdraws over evidence that names a node the model does not declare", () => {
    const app = appOf(null, new Probe<null>("a", [], () => {}));
    const snapshot = {
      ...app.snapshot(),
      nodes: new Map([["a/cmd:ghost", { present: true, enabled: true }]]),
    };
    const out = check(app.model, { name: "t", rules: [] }, { snapshot });
    expect(listed(out, "violated")).toEqual([
      "well-formed: the evidence names the node a/cmd:ghost, which the model does not declare",
    ]);
  });
});

const armed = state("r7b.armed", bool);

function armedRule(): Rule {
  return {
    kind : "custom",
    id   : "armed",
    why  : "x",
    text : "armed",
    reads: {},
    check: (_model, evidence) =>
      evidence.snapshot === undefined
        ? []
        : [
            {
              ok     : evidence.snapshot.values.get(armed) === true,
              subject: armed.path,
              message: "armed is true",
              tier   : "snapshot",
            },
          ],
  };
}

describe("review 7 B: a custom rule that looks up a term the model does not own", () => {
  const app = appOf(
    null,
    new Probe<null>("a", [], (ux) => {
      ux.state(armed, () => true);
    })
  );

  it("is observed live", () => {
    const live = check(app.model, rulesFor(app.model, "t", [armedRule()]), {
      snapshot: app.snapshot(),
    });
    expect(statusOf(live, "armed")).toEqual(["observed"]);
  });

  it("is unverified on a model and snapshot read from JSON, whatever its reads say", () => {
    const read = readBack(schemaToJSON(app.model));
    const snapshot = snapshotFromJSON(
      JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))),
      read.terms
    );
    const out = check(read.model, rulesFor(read.model, "t", [armedRule()]), { snapshot });
    expect(out.filter((f) => f.rule === "armed").map((f) => `${f.status}: ${f.message}`)).toEqual([
      "unverified: armed is true; the rule looked up r7b.armed by a term object that is not the model's own",
    ]);
  });

  it("is observed again when the reader shares the term", () => {
    const read = readBack(schemaToJSON(app.model), [armed]);
    const snapshot = snapshotFromJSON(
      JSON.parse(JSON.stringify(snapshotToJSON(app.snapshot()))),
      read.terms
    );
    const out = check(read.model, rulesFor(read.model, "t", [armedRule()]), { snapshot });
    expect(statusOf(out, "armed")).toEqual(["observed"]);
  });
});
