import { afterEach, describe, expect, test } from "vitest";

import { UXToolMeta, ensureMeta, StdUXMeta } from "../../scripts/core/base/ui_meta_tags";
import { buildModel } from "../../scripts/uxadapter/build";
import { openerRead, readControls } from "../../scripts/uxadapter/controls";
import { DeclarationCheck } from "../../scripts/uxadapter/declare";
import { controlKey } from "../../scripts/uxadapter/merge";
import { openParts, pressedThrough, readByPart } from "../../scripts/uxadapter/parts";
import { type ControlRead, type ShellDecl } from "../../scripts/uxadapter/types";
import { appRead, area, bound, button, goodDeclarations } from "./fixture";

/** An opener's entry, as an app writes one on a control that runs no command. */
class ActMeta extends UXToolMeta<"opens" | "closes"> {
  constructor(
    readonly type: "opens" | "closes",
    toolPath: string
  ) {
    super();
    this.toolPath = toolPath;
  }

  copy(): this {
    return new ActMeta(this.type, this.toolPath) as this;
  }
}

const shell: ShellDecl = {
  pressedThrough: ".tile",
  parts: [
    { scope: "row", title: "Row", kind: "header", selector: ".row", why: "a bar" },
    {
      scope   : "more",
      title   : "More",
      kind    : "popup",
      selector: ".more",
      parent  : "row",
      why     : "opened",
    },
  ],
};

function act(type: "opens" | "closes", scope: string) {
  const el = document.createElement("button");
  ensureMeta(el, StdUXMeta).tools.push(new ActMeta(type, scope));
  return el;
}

afterEach(() => document.body.replaceChildren());

describe("the declared parts of the screen", () => {
  test("an area leaves out what a part inside it holds", () => {
    const root = document.createElement("div");
    root.innerHTML = '<span class="row"></span>';
    root.append(act("opens", "sheet"));
    root.firstElementChild!.append(act("opens", "more"));

    expect(readControls(root).map(controlKey)).toEqual(["opens:more", "opens:sheet"]);
    expect(readControls(root, readByPart(shell, root)).map(controlKey)).toEqual(["opens:sheet"]);
    const row = root.firstElementChild!;
    expect(readControls(row, readByPart(shell, row)).map(controlKey)).toEqual(["opens:more"]);
  });

  test("an open part is found in the document's body, outside every area", () => {
    document.body.innerHTML = '<div><p class="more"></p></div>';
    expect([...openParts(shell)].map(([part, found]) => [part.scope, found.length])).toEqual([
      ["more", 1],
    ]);
    expect(openParts(undefined).size).toBe(0);
  });

  test("a control in a tile is pressed through the tile", () => {
    document.body.innerHTML = '<div class="tile"><i></i></div><b></b>';
    const tile = document.querySelector(".tile")!;
    expect(pressedThrough(document.querySelector("i")!, shell)).toBe(tile);
    const alone = document.querySelector("b")!;
    expect(pressedThrough(alone, shell)).toBe(alone);
  });
});

describe("a control that opens something and runs no command", () => {
  test("is read from the entry of its meta record", () => {
    expect(openerRead(act("closes", "sheet"))).toMatchObject({
      kind  : "opener",
      opener: { does: "closes", scope: "sheet" },
    });
    expect(openerRead(document.createElement("button"))).toBeUndefined();
  });

  test("opens its scope in the model, whose parent the shell names", () => {
    const opener: ControlRead = {
      kind  : "opener",
      opener: { does: "opens", scope: "more" },
      shown : true,
      tag   : "button",
    };
    const row = (command: string): ControlRead => ({ ...button(command), kind: "menu-row" });
    const read = appRead();
    const states = read.states.map((s) => ({
      ...s,
      areas: [...s.areas, area("row", 0, [opener]), area("more", 0, [row("app.undo()")])],
    }));
    const check = new DeclarationCheck();
    const { model } = buildModel(
      { ...read, states },
      {
        ...goodDeclarations(),
        shell,
        controlWrites: [
          ...goodDeclarations().controlWrites!,
          { node: "row/opens:more", writes: [], consequences: ["doc.width"], note: "what is open" },
        ],
      },
      check
    );
    expect(check.errors).toEqual([]);

    expect(model.scopes.get("row")?.kind).toBe("header");
    expect(model.scopes.get("more")).toMatchObject({ kind: "popup", parent: "row" });
    expect(model.nodes.get("row/opens:more")).toMatchObject({
      roles: ["menu-opener"],
      opens: "more",
    });
    // what opening it changes, where the app declares that
    expect(model.nodes.get("row/opens:more")?.writes?.map((term) => term.path)).toEqual([
      "doc.width",
    ]);
    expect(model.routesTo("app.undo()").some((r) => r.via === "menu" && r.scope === "more")).toBe(
      true
    );
  });
});

test("a check that sets one value of a property keeps the value in its key", () => {
  expect(controlKey(bound("tools.mode == 1"))).toBe("prop:tools.mode == 1");
});
