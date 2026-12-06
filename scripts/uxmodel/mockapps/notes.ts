import { Selection } from "../library";
import { App, Editor, keymap, tool, type EditorBuilder, type TextField } from "../mockhost/host";
import { scope } from "../model";
import { and, eq, is, isEmpty, nonEmpty, not, state } from "../predicate";
import { bool, kind, optional, orderedSet, ref, setOf, variant, type VariantValue } from "../types";
import { Clipboard, Modal, Searchable } from "./notes_protocols";

export const Note = kind("Note");

/** The state of the notes app the model can see. */
export const N = {
  notes       : state("notes.all", setOf(ref(Note))),
  selection   : state("notes.selection", orderedSet(ref(Note))),
  open        : state("notes.open", optional(ref(Note))),
  mode        : state("page.mode", variant("PageMode", { Read: {}, Write: {} })),
  writing     : state("page.writing", bool),
  hasClipboard: state("app.hasClipboard", bool),
};

export class NotesDoc {
  notes = new Map<string, { title: string; body: string }>();
  selection = new Set<string>();
  open?: string;
  mode: VariantValue = { tag: "Read" };
  clipboard = "";
  private nextId = 1;

  add(title: string): string {
    const id = `n${this.nextId++}`;
    this.notes.set(id, { title, body: "" });
    return id;
  }
}

export const NewNote = tool({
  id  : "notes.new",
  name: "New Note",
  run: (doc: NotesDoc) => {
    doc.open = doc.add("Untitled");
    doc.selection = new Set([doc.open]);
  },
});

export const OpenNote = tool({
  id  : "notes.open",
  name: "Open",
  run: (doc: NotesDoc, note?: string) => {
    doc.open = note;
    doc.selection = new Set(note === undefined ? [] : [note]);
  },
});

export const SelectAllNotes = tool({
  id      : "notes.select_all",
  name    : "Select All",
  requires: nonEmpty(N.notes),
  run: (doc: NotesDoc) => {
    doc.selection = new Set(doc.notes.keys());
  },
});

export const SelectNoNotes = tool({
  id      : "notes.select_none",
  name    : "Select None",
  requires: nonEmpty(N.selection),
  run: (doc: NotesDoc) => {
    doc.selection = new Set();
  },
});

export const DeleteNotes = tool({
  id      : "notes.delete",
  name    : "Delete",
  requires: nonEmpty(N.selection),
  run: (doc: NotesDoc) => {
    for (const id of doc.selection) {
      doc.notes.delete(id);
    }
    if (doc.open !== undefined && !doc.notes.has(doc.open)) {
      doc.open = undefined;
      doc.mode = { tag: "Read" };
    }
    doc.selection = new Set();
  },
});

export const StartWriting = tool({
  id      : "page.write",
  name    : "Edit",
  requires: and(not(isEmpty(N.open)), is(N.mode, "Read")),
  refuse  : "Open a note first.",
  run: (doc: NotesDoc) => {
    doc.mode = { tag: "Write" };
  },
});

export const StopWriting = tool({
  id      : "page.done",
  name    : "Done",
  requires: is(N.mode, "Write"),
  run: (doc: NotesDoc) => {
    doc.mode = { tag: "Read" };
  },
});

export const CopyNote = tool({
  id      : "page.copy",
  name    : "Copy",
  requires: not(isEmpty(N.open)),
  run: (doc: NotesDoc) => {
    doc.clipboard = doc.notes.get(doc.open!)?.body ?? "";
  },
});

export const PasteIntoNote = tool({
  id      : "page.paste",
  name    : "Paste",
  requires: and(eq(N.hasClipboard, true), is(N.mode, "Write")),
  run: (doc: NotesDoc) => {
    const note = doc.notes.get(doc.open!);
    if (note !== undefined) {
      note.body += doc.clipboard;
    }
  },
});

const ListKeys = keymap("list", [
  ["ctrl+N", NewNote],
  ["ctrl+A", SelectAllNotes],
  ["Escape", SelectNoNotes],
  ["Delete", DeleteNotes],
]);

const WritingKeys = keymap("page.writing", [["Escape", StopWriting]], is(N.mode, "Write"));

const PageKeys = keymap("page", [
  ["Enter", StartWriting],
  ["ctrl+C", CopyNote],
  ["ctrl+V", PasteIntoNote],
]);

/** The list of notes, with a field that narrows it. */
export class NoteList extends Editor<NotesDoc> {
  readonly scope = scope("list", "Notes");
  search!: TextField;

  keymaps() {
    return [ListKeys];
  }

  build(ux: EditorBuilder<NotesDoc>) {
    ux.toolbar().tool(NewNote).tool(DeleteNotes);
    ux.menu("select", "Select").tool(SelectAllNotes).tool(SelectNoNotes);
    ux.items(Note, N.notes, OpenNote);
    this.search = ux.textField("search", "Search", { role: "search-field" });

    ux.implement(Selection, {
      kind   : Note,
      state  : { items: N.selection, all: N.notes },
      actions: { selectAll: SelectAllNotes, selectNone: SelectNoNotes },
    });
    ux.implement(Searchable, { state: {}, actions: {} });
  }
}

/** The open note. Enter starts writing in it, and Escape stops. */
export class NotePage extends Editor<NotesDoc> {
  readonly scope = scope("page", "Note");

  keymaps() {
    return [WritingKeys, PageKeys];
  }

  build(ux: EditorBuilder<NotesDoc>) {
    // the Done button is drawn only while the note is being written
    ux.toolbar()
      .tool(StartWriting)
      .tool(StopWriting, { present: is(N.mode, "Write") });
    ux.menu("edit", "Edit").tool(CopyNote).tool(PasteIntoNote);

    ux.implement(Modal, { state: { on: N.writing }, actions: { leave: StopWriting } });
    ux.implement(Clipboard, {
      state  : { holds: N.hasClipboard },
      actions: { copy: CopyNote, paste: PasteIntoNote },
    });
  }
}

export function makeNotesApp() {
  const doc = new NotesDoc();
  const app = new App(doc);
  const list = new NoteList();
  const page = new NotePage();

  app
    .state(N.notes, () => new Set(doc.notes.keys()))
    .state(N.selection, () => doc.selection)
    .state(N.open, () => doc.open)
    .state(N.mode, () => doc.mode)
    .state(N.hasClipboard, () => doc.clipboard.length > 0)
    .derive(N.writing, is(N.mode, "Write"));

  app.add(list).add(page);
  return { app, doc, list, page };
}
