// Review 9, item 2: every kind of route is judged by what it names, and a search route names
// no node
import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../../scripts/uxmodel/check";
import { tool } from "../../../scripts/uxmodel/mockhost/host";
import { type Rule } from "../../../scripts/uxmodel/model";
import { appOf, Probe } from "../probe";

const decided = (out: readonly Finding[]) =>
  out
    .filter((f) => f.status === "proved" || f.status === "violated")
    .map((f) => `${f.rule} ${f.status}: ${f.message}`);

describe("review 9 item 2: a search route", () => {
  it("names no node, and is no problem", () => {
    const T = tool({ id: "r9v.t", name: "T", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.toolbar().tool(T);
      })
    );
    app.model.addRoute({ command: T.id, via: "search", scope: "a" });
    expect(app.model.routeProblems()).toEqual([]);
    const rule: Rule = {
      kind    : "route",
      id      : "rt",
      why     : "",
      commands: { ids: [T.id] },
      anyOf   : ["button"],
    };
    expect(decided(check(app.model, rulesFor(app.model, "t", [rule])))).toEqual([
      "rt proved: reachable by button, search",
    ]);
  });
});
