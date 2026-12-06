// Review 8, item 8: two claims of a protocol whose `rules` builds a term inline give two objects
// at one path. Every result is still withdrawn, and the message says how to fix the protocol
import { describe, expect, it } from "vitest";
import { check, rulesFor } from "../../../scripts/uxmodel/check";
import { type ProtocolDef } from "../../../scripts/uxmodel/model";
import { eq, state } from "../../../scripts/uxmodel/predicate";
import { bool } from "../../../scripts/uxmodel/types";
import { appOf, listed, Probe } from "../probe";

describe("review 8 item 8: a protocol that builds a term in `rules`", () => {
  it("withdraws every result and says to build the term once, outside `rules`", () => {
    const P: ProtocolDef = {
      name   : "R8P",
      slots  : {},
      actions: {},
      rules: () => [
        { kind: "invariant", id: "p.inv", why: "x", holds: eq(state("r8p.busy", bool), false) },
      ],
    };
    const app = appOf(
      null,
      new Probe<null>("a", [], (ux) => {
        ux.implement(P, { state: {}, actions: {} });
      }),
      new Probe<null>("b", [], (ux) => {
        ux.implement(P, { state: {}, actions: {} });
      })
    );
    const out = check(app.model, rulesFor(app.model, "t", []));
    expect(listed(out, "violated")).toEqual([
      "well-formed: two different terms share the path r8p.busy; the protocol R8P builds r8p.busy in `rules` for each claim, and a protocol must build its terms once, outside `rules`",
    ]);
    expect(listed(out, "proved")).toEqual([]);
  });
});
