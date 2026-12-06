import { describe, expect, it } from "vitest";
import { check, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { Selection } from "../../scripts/uxmodel/library";
import { houseRules } from "../../scripts/uxmodel/mockapps/house_rules";
import {
  App,
  Editor,
  keymap,
  tool,
  type EditorBuilder,
  type KeymapSpec,
} from "../../scripts/uxmodel/mockhost/host";
import { scope } from "../../scripts/uxmodel/model";
import { is, state } from "../../scripts/uxmodel/predicate";
import { kind, orderedSet, ref, setOf, variant } from "../../scripts/uxmodel/types";

const Row = kind("Row");
const Cell = kind("Cell");
const rows = state("list.rows", orderedSet(ref(Row)));
const unordered = state("list.unordered", setOf(ref(Row)));
const cells = state("list.cells", orderedSet(ref(Cell)));
const mode = state("list.mode", variant("ListMode", { Browse: {}, Edit: {} }));

const noop = () => {};
const All = tool({ id: "list.all", name: "All", run: noop });
const None = tool({ id: "list.none", name: "None", run: noop });
const Edit = tool({ id: "list.edit", name: "Edit", run: noop });
const Other = tool({ id: "list.other", name: "Other", run: noop });

/** A one-off editor, so that each test states only the part it breaks. */
class Probe extends Editor<null> {
  readonly scope;
  constructor(
    id: string,
    private readonly maps: KeymapSpec<null>[],
    private readonly builder: (ux: EditorBuilder<null>) => void
  ) {
    super();
    this.scope = scope(id, id);
  }
  keymaps() {
    return this.maps;
  }
  build(ux: EditorBuilder<null>) {
    this.builder(ux);
  }
}

function violated(findings: readonly Finding[]): string[] {
  return findings
    .filter((finding) => finding.status === "violated")
    .map((finding) => `${finding.rule}: ${finding.message}`);
}

function run(...editors: Probe[]): Finding[] {
  const app = new App(null);
  for (const editor of editors) {
    app.add(editor);
  }
  const visible = houseRules.filter((rule) => rule.id !== "house.every-command-is-visible");
  return check(app.model, rulesFor(app.model, "test", visible));
}

describe("key bindings", () => {
  it("reports a binding that an earlier keymap always takes", () => {
    const findings = run(
      new Probe(
        "a",
        [keymap("first", [["ctrl+E", Edit]]), keymap("second", [["Ctrl+e", Other]])],
        noop
      )
    );
    expect(violated(findings)).toEqual([
      "house.no-dead-bindings: list.other in keymap second can never run: keymap first binds ctrl+E to list.edit first",
    ]);
  });

  it("allows the same chord in a later keymap when the earlier one applies only in some states", () => {
    const findings = run(
      new Probe(
        "a",
        [keymap("edit", [["Enter", Edit]], is(mode, "Edit")), keymap("browse", [["Enter", Other]])],
        noop
      )
    );
    expect(violated(findings)).toEqual([]);
  });

  it("reports a conditional binding hidden behind an unconditional one", () => {
    const findings = run(
      new Probe(
        "a",
        [keymap("browse", [["Enter", Other]]), keymap("edit", [["Enter", Edit]], is(mode, "Edit"))],
        noop
      )
    );
    expect(violated(findings)).toHaveLength(1);
  });
});

describe("protocol claims", () => {
  const select =
    (items = rows) =>
    (ux: EditorBuilder<null>) => {
      ux.toolbar().tool(All).tool(None);
      ux.implement(Selection, {
        kind   : Row,
        state  : { items },
        actions: { selectAll: All, selectNone: None },
      });
    };

  it("accepts a claim whose state and actions fit", () => {
    expect(violated(run(new Probe("a", [], select())))).toEqual([]);
  });

  it("rejects state of the wrong shape or kind", () => {
    expect(violated(run(new Probe("a", [], select(unordered))))).toEqual([
      "protocol:Selection@a: items needs ordered set<ref Row> but list.unordered is set<ref Row>",
    ]);
    expect(violated(run(new Probe("a", [], select(cells))))).toEqual([
      "protocol:Selection@a: items needs ordered set<ref Row> but list.cells is ordered set<ref Cell>",
    ]);
  });

  it("rejects a claim that leaves a required action unbound or unreachable", () => {
    const missing = new Probe("a", [], (ux) => {
      ux.implement(Selection, { kind: Row, state: { items: rows }, actions: { selectAll: All } });
    });
    expect(violated(run(missing))).toEqual([
      "protocol:Selection@a: the required action selectNone is not bound to a command",
      "Selection.selectAll.route@a: needs a route from a by hotkey or menu or button; has none",
    ]);
  });

  it("reports two editors that bind one selection action to different keys", () => {
    const findings = run(
      new Probe("a", [keymap("a", [["ctrl+A", All]])], select()),
      new Probe("b", [keymap("b", [["ctrl+shift+A", All]])], select())
    );
    expect(violated(findings)).toEqual([
      "house.select-all-key: editors bind different keys: a: ctrl+A; b: ctrl+shift+A",
    ]);
  });
});

describe("node keys", () => {
  it("reports one command placed twice in a scope without a discriminator", () => {
    const twice = new Probe("a", [], (ux) => {
      ux.toolbar().tool(Edit).tool(Edit);
    });
    expect(violated(run(twice))).toEqual([
      "house.unique-keys: the key cmd:list.edit appears twice in the scope a",
    ]);
  });

  it("accepts the second control once the author tells the two apart", () => {
    const told = new Probe("a", [], (ux) => {
      ux.toolbar().tool(Edit).tool(Edit, { as: "footer" });
    });
    expect(violated(run(told))).toEqual([]);
  });
});

describe("cases from review", () => {
  const select = (ux: EditorBuilder<null>) => {
    ux.implement(Selection, {
      kind   : Row,
      state  : { items: rows },
      actions: { selectAll: All, selectNone: None },
    });
  };

  it("counts a protocol's routes only from the editor that makes the claim", () => {
    const first = new Probe("first", [], (ux) => {
      ux.toolbar().tool(All).tool(None);
      select(ux);
    });
    const second = new Probe("second", [], select);
    expect(violated(run(first, second))).toEqual([
      "Selection.selectAll.route@second: needs a route from second by hotkey or menu or button; has none",
      "Selection.selectNone.route@second: needs a route from second by hotkey or menu or button; has none",
    ]);
  });

  it("reports two different tools registered under one id", () => {
    const twin = tool({ id: "list.edit", name: "Edit again", run: noop });
    const editor = new Probe("a", [keymap("a", [["E", twin]])], (ux) => {
      ux.toolbar().tool(Edit);
    });
    expect(violated(run(editor))).toEqual([
      // review 8: the model reports the two command declarations, and the host adds nothing
      'well-formed: two different commands share the id list.edit: name is "Edit" in the first and "Edit again" in the second, and the first is kept',
    ]);
  });

  it("reports a claim that leaves out the kind, where it used to throw", () => {
    const editor = new Probe("a", [], (ux) => {
      ux.toolbar().tool(All).tool(None);
      ux.implement(Selection, {
        state  : { items: rows },
        actions: { selectAll: All, selectNone: None },
      });
    });
    expect(violated(run(editor))).toEqual(["protocol:Selection@a: Selection needs a kind"]);
  });

  it("says that types went untested when no snapshot was supplied", () => {
    const findings = run(new Probe("a", [], noop));
    const untested = findings.filter((finding) => finding.rule === "house.valid-state");
    expect(untested.map((finding) => finding.status)).toEqual(["unverified"]);
  });
});
