import { describe, expect, it } from "vitest";
import { check, reportText, rulesFor } from "../../scripts/uxmodel/check";
import { rulesText, schemaText } from "../../scripts/uxmodel/emit";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import { makeNotesApp } from "../../scripts/uxmodel/mockapps/notes";
import { Modal, Searchable } from "../../scripts/uxmodel/mockapps/notes_protocols";
import { keymap, tool } from "../../scripts/uxmodel/mockhost/host";
import { eq, state } from "../../scripts/uxmodel/predicate";
import { bool } from "../../scripts/uxmodel/types";
import { appOf, listed, Probe, run } from "./probe";

describe("notes app: protocols the app defines itself", () => {
  it("matches the checked-in model view", async () => {
    const { app } = makeNotesApp();
    const rules = rulesFor(app.model, "desktop", houseRules);
    const text = [
      schemaText(app.model),
      rulesText(rules),
      reportText(check(app.model, rules)),
    ].join("\n\n");
    await expect(text + "\n").toMatchFileSnapshot("./views/notes.uxmodel.txt");
  });

  it("is held to the house rules and to its own protocols alike", () => {
    const { app } = makeNotesApp();
    const findings = check(app.model, rulesFor(app.model, "desktop", houseRules));
    expect(listed(findings, "violated")).toEqual([]);
  });

  it("holds another editor to the same protocols", () => {
    const on = state("probe.on", bool);
    const Leave = tool({ id: "probe.leave", name: "Leave", requires: eq(on, true), run: () => {} });
    const Other = tool({ id: "probe.other", name: "Other", run: () => {} });
    const app = appOf(
      null,
      new Probe<null>(
        "a",
        [
          keymap("a", [
            ["Q", Leave],
            ["Escape", Other],
          ]),
        ],
        (ux) => {
          ux.implement(Modal, { state: { on }, actions: { leave: Leave } });
          ux.implement(Searchable, { state: {}, actions: {} });
        }
      )
    );
    expect(listed(run(app, []), "violated")).toEqual([
      "Modal.escape-leaves@a: Escape runs probe.other",
      "Searchable.has-a-field@a: has no search field",
    ]);
  });
});
