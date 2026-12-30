import {
  bool,
  eq,
  kind,
  Model,
  nonEmpty,
  num,
  orderedSet,
  ref,
  scope,
  state,
  str,
  type Term,
} from "path.ux/uxmodel";

// The notes app's UX, written before the app and kept as its design. The static check (`--only
// model`) proves what it can from this alone. The harness spec holds the app to it: what the
// model declares, the app must show, and what the app has, the model must mention

const Note = kind("Note");

/** The state the model can see, each term built once and shared. */
const T = {
  title  : state("doc.title", str),
  count  : state("doc.count", num),
  notes  : state("doc.notes", orderedSet(ref(Note))),
  canUndo: state("toolstack.canUndo", bool),
  canRedo: state("toolstack.canRedo", bool),
  cur    : state("toolstack.cur", num),
  length : state("toolstack.length", num),
};

/** The terms every edit of the document moves. */
const EDIT: readonly Term[] = [T.count, T.notes, T.cur, T.length];

const EDITOR = "uxconsumer_notes";
const SCREEN_KEYS = "screen.keymap";

/** The commands, by menu, in the order the menu lists them. */
const MENUS: Record<string, readonly string[]> = {
  Edit : ["app.undo()", "app.redo()"],
  Notes: ["note.add()", "note.delete()", "note.clear()"],
};

/** Each hotkey on the screen keymap. */
const HOTKEYS: Record<string, string> = {
  "ctrl+Z"      : "app.undo()",
  "ctrl+shift+Z": "app.redo()",
  "ctrl+shift+N": "note.add()",
};

/** The commands with a button in the notes editor. */
const BUTTONS = ["note.add()", "note.delete()", "note.clear()"];

export function makeModel(): Model {
  const model = new Model();
  model.addKind(Note);
  for (const term of Object.values(T)) {
    model.addTerm(term);
  }

  model.addScope(scope("screen", "Screen", "header"));
  model.addScope(scope("menu", "Menu Bar", "header"));
  model.addScope(scope(EDITOR, "Notes"));
  for (const name of Object.keys(MENUS)) {
    model.addScope(scope(`menu.${name}`, name, "popup", "menu"));
    model.addNode({
      scope: "menu",
      key  : `open:menu.${name}`,
      roles: ["menu-opener"],
      opens: `menu.${name}`,
    });
  }

  model.addCommand({
    id      : "note.add()",
    name    : "Add Note",
    opaque  : false,
    reads   : [],
    writes  : EDIT,
    undoable: true,
  });
  for (const [id, name] of [
    ["note.delete()", "Delete Note"],
    ["note.clear()", "Clear Notes"],
  ]) {
    model.addCommand({
      id,
      name,
      requires: nonEmpty(T.notes),
      opaque  : false,
      reads   : [],
      writes  : EDIT,
      undoable: true,
    });
  }
  // undo and redo run asynchronously, queued behind the toolstack's lock
  for (const [id, name, can] of [
    ["app.undo()", "Undo", T.canUndo],
    ["app.redo()", "Redo", T.canRedo],
  ] as const) {
    model.addCommand({
      id,
      name,
      requires    : eq(can, true),
      opaque      : false,
      reads       : [],
      undoable    : false,
      asynchronous: true,
    });
  }

  for (const [menu, ids] of Object.entries(MENUS)) {
    for (const id of ids) {
      const node = `menu.${menu}/cmd:${id}`;
      model.addNode({ scope: `menu.${menu}`, key: `cmd:${id}`, roles: ["menu-row"], command: id });
      model.addRoute({ command: id, via: "menu", scope: `menu.${menu}`, node });
    }
  }
  for (const id of BUTTONS) {
    model.addNode({ scope: EDITOR, key: `cmd:${id}`, roles: ["tool-button"], command: id });
    model.addRoute({ command: id, via: "button", scope: EDITOR, node: `${EDITOR}/cmd:${id}` });
  }
  model.addNode({
    scope : EDITOR,
    key   : "prop:doc.title",
    roles : ["bound-control"],
    writes: [T.title],
  });
  model.addNode({ scope: EDITOR, key: "prop:doc.count", roles: ["display"], writes: [] });

  model.addKeymap({
    id      : SCREEN_KEYS,
    bindings: Object.entries(HOTKEYS).map(([chord, command]) => ({ chord, command })),
  });
  model.setChain({ scope: "screen", keymaps: [SCREEN_KEYS] });
  for (const [chord, command] of Object.entries(HOTKEYS)) {
    model.addRoute({ command, via: "hotkey", scope: "screen", chord, keymap: SCREEN_KEYS });
  }
  return model;
}

export default makeModel;
