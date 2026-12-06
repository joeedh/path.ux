// Review 11: an honest app full of presence conditions, shared by the probes
import { keymap, tool } from "../../../scripts/uxmodel/mockhost/host";
import { and, eq, nonEmpty, not, state } from "../../../scripts/uxmodel/predicate";
import { bool, enumOf, kind, ref, setOf } from "../../../scripts/uxmodel/types";
import { appOf, Probe } from "../probe";

const Item = kind("R11HItem");
export const mode = state("r11h.mode", enumOf("R11HMode", "edit", "view"));
export const flag = state("r11h.flag", bool);
export const items = state("r11h.items", setOf(ref(Item)));
const picked = state("r11h.picked", setOf(ref(Item)));

export interface Doc {
  mode: string;
  flag: boolean;
  items: Set<string>;
  picked: Set<string>;
  next: number;
}

export function makeApp() {
  const doc: Doc = { mode: "edit", flag: false, items: new Set(), picked: new Set(), next: 0 };
  const Toggle = tool<Doc>({
    id  : "r11h.toggle",
    name: "Toggle",
    run: (d) => {
      d.mode = d.mode === "edit" ? "view" : "edit";
    },
  });
  const Flip = tool<Doc>({
    id  : "r11h.flip",
    name: "Flip",
    run: (d) => {
      d.flag = !d.flag;
    },
  });
  const Add = tool<Doc>({
    id      : "r11h.add",
    name    : "Add",
    requires: eq(mode, "edit"),
    reads   : [mode],
    run: (d) => {
      d.items.add(`i${d.next++}`);
    },
  });
  const Remove = tool<Doc>({
    id      : "r11h.remove",
    name    : "Remove",
    requires: nonEmpty(items),
    reads   : [items],
    run: (d) => {
      const first = [...d.items][0]!;
      d.items.delete(first);
      d.picked.delete(first);
    },
  });
  const Save = tool<Doc>({
    id      : "r11h.save",
    name    : "Save",
    requires: eq(mode, "edit"),
    reads   : [mode],
    run     : () => {},
  });
  const Pick = tool<Doc>({
    id  : "r11h.pick",
    name: "Pick",
    run: (d, member?: string) => {
      d.picked = new Set([String(member)]);
    },
  });
  const app = appOf(
    doc,
    new Probe<Doc>(
      "a",
      [
        keymap("r11h.keys", [
          ["T", Toggle],
          ["F", Flip],
          ["A", Add],
          ["R", Remove],
          ["S", Save],
        ]),
      ],
      (ux) => {
        ux.state(mode, () => doc.mode);
        ux.state(flag, () => doc.flag);
        ux.state(items, () => doc.items);
        ux.state(picked, () => doc.picked);
        ux.toolbar()
          .tool(Toggle)
          .tool(Flip)
          .tool(Add, { present: eq(mode, "edit") })
          .tool(Save, { present: eq(mode, "edit") })
          .tool(Remove, { present: and(eq(flag, true), nonEmpty(items)) });
        ux.menu("file", "File")
          .tool(Save, { present: eq(mode, "edit") })
          .tool(Add, { present: not(eq(flag, true)) })
          .tool(Toggle);
        ux.items(Item, items, Pick, { present: eq(mode, "edit") });
      }
    )
  );
  return { app, doc, commands: [Toggle, Flip, Add, Remove, Save, Pick] };
}
