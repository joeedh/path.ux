// Review 8, item 3: a keymap that appears at two places in the key order is tried once, at the
// first, so it does not hide its own bindings
import { describe, expect, it } from "vitest";
import { keyOrderText } from "../../../scripts/uxmodel/keys";
import { keymap, tool, type KeymapSpec } from "../../../scripts/uxmodel/mockhost/host";
import { appOf, listed, Probe, run } from "../probe";

const rules = [{ kind: "no-dead-bindings" as const, id: "nd", why: "" }];

function setup() {
  const doc = { saved: 0 };
  const Save = tool({ id: "d.save", name: "Save", run: (d: typeof doc) => void d.saved++ });
  const km = keymap("km", [["S", Save]]);
  return { doc, km };
}

class OwnKeys<CTX> extends Probe<CTX> {
  constructor(
    id: string,
    maps: KeymapSpec<CTX>[],
    private readonly own: KeymapSpec<CTX>
  ) {
    super(id, maps, () => {});
  }
  ownKeys() {
    return this.own;
  }
}

describe("review 8 item 3: a keymap listed twice in the key order", () => {
  it("is tried once when it is both in the chain and the screen keymap", () => {
    const { doc, km } = setup();
    const app = appOf(doc, new Probe<typeof doc>("d", [km], () => {}));
    app.setScreenKeymap(km);
    expect(keyOrderText(app.model, "d")).toBe("focused text input > gesture in progress > km");
    expect(listed(run(app, rules), "violated")).toEqual([]);
    expect(app.pressKey("S")).toBe(true);
    expect(doc.saved).toBe(1);
  });

  it("is tried once when it is both in the chain and the editor's own keys", () => {
    const { doc, km } = setup();
    const app = appOf(doc, new OwnKeys<typeof doc>("d", [km], km));
    expect(keyOrderText(app.model, "d")).toBe("focused text input > gesture in progress > km");
    expect(listed(run(app, rules), "violated")).toEqual([]);
    expect(app.pressKey("S")).toBe(true);
    expect(doc.saved).toBe(1);
  });

  it("is tried once when another editor's chain holds it as well", () => {
    const { doc, km } = setup();
    const app = appOf(
      doc,
      new Probe<typeof doc>("d", [km], () => {}),
      new Probe<typeof doc>("e", [km], () => {})
    );
    app.setTryOtherEditors(true);
    expect(keyOrderText(app.model, "d")).toBe("focused text input > gesture in progress > km");
    expect(listed(run(app, rules), "violated")).toEqual([]);
  });
});
