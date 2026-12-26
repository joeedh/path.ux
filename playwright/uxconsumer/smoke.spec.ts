import { expect, test } from "@playwright/test";

import { PLAYWRIGHT_HOST } from "../location";

// The notes fixture (uxconsumer/) is a consumer of path.ux: it imports only path.ux and
// path.ux/uxadapter. This proves the public surface reads an app that is not paint. Run
// node uxconsumer/build.mjs first.

const READER_PAGE = `${PLAYWRIGHT_HOST}/uxconsumer/uxmodel/index.html`;

type Output = {
  schema: {
    commands: { id: string; undoable?: boolean; requires?: unknown }[];
    routes: { command: string; via: string }[];
    terms: { path: string }[];
    keymaps: { id: string; bindings: { chord: string; command?: string }[] }[];
  };
  side: { issues: string[]; states: string[] };
  problems: string[];
};
type ReaderWindow = { readAppModel(): Promise<Output> };

test("the notes app's model reads with no problems and holds what the app declares", async ({
  page,
}) => {
  await page.goto(READER_PAGE);
  await page.waitForFunction(() => (window as unknown as Partial<ReaderWindow>).readAppModel);

  const { schema, side, problems } = await page.evaluate(() =>
    (window as unknown as ReaderWindow).readAppModel()
  );

  expect(problems).toEqual([]);
  expect(side.issues).toEqual([]);
  expect(side.states).toEqual(["empty", "with notes"]);

  const commands = new Map(schema.commands.map((c) => [c.id, c]));
  expect([...commands.keys()].sort()).toEqual([
    "app.redo()",
    "app.undo()",
    "note.add()",
    "note.clear()",
    "note.delete()",
  ]);
  // the two commands that refuse, with nothing to delete, say when
  expect(commands.get("note.delete()")?.requires).toBeDefined();
  expect(commands.get("note.clear()")?.requires).toBeDefined();
  expect(commands.get("note.add()")?.undoable).toBe(true);

  // one command reached by a key, a menu row and a button
  const vias = schema.routes.filter((r) => r.command === "note.add()").map((r) => r.via);
  expect(vias.sort()).toEqual(["button", "hotkey", "menu"]);
  const screenKeys = schema.keymaps.find((k) => k.id === "screen.keymap");
  expect(screenKeys?.bindings).toContainEqual({ chord: "ctrl+shift+N", command: "note.add()" });

  const terms = schema.terms.map((t) => t.path);
  expect(terms).toEqual(expect.arrayContaining(["doc.title", "doc.count", "doc.notes"]));
  // the library's saved tool inputs are left out
  expect(terms.filter((t) => t.startsWith("toolDefaults"))).toEqual([]);
});
