import {
  nstructjs,
  simple,
  StringProperty,
  ToolOp,
  ToolRefusedError,
  type CanRunResult,
  type ContextLike,
  type DataAPI,
  type DataStruct,
} from "path.ux";
import type { Availability } from "path.ux/uxadapter";

// a document of short notes, and the three commands that change it

/** One note. */
export class Note extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
uxconsumer.Note {
  id   : int;
  text : string;
}
`
  );

  id = 0;
  text = "";

  static defineAPI(_api: DataAPI, st: DataStruct) {
    st.int("id", "id", "Id").readOnly().noUndo();
    st.string("text", "text", "Text").noUndo();
    return st;
  }
}
simple.DataModel.register(Note);

/** The document: a title and the notes. */
export class NoteDoc extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
uxconsumer.NoteDoc {
  title : string;
  notes : array(uxconsumer.Note);
  idgen : int;
}
`
  );

  title = "Untitled";
  notes: Note[] = [];
  idgen = 1;

  get count() {
    return this.notes.length;
  }

  static defineAPI(api: DataAPI, st: DataStruct) {
    st.string("title", "title", "Title");
    st.int("", "count", "Notes")
      .customGet<NoteDoc>(function () {
        return this.dataref.count;
      })
      .readOnly()
      .noUndo();

    const note = api.mapStruct(Note, true);
    st.list<NoteDoc, number, Note | undefined>("", "notes", {
      getStruct: () => note,
      get      : (_api, doc, key) => doc.notes.find((n) => n.id === key),
      getKey   : (_api, _doc, n) => n?.id,
      getIter  : (_api, doc) => doc.notes,
      getLength: (_api, doc) => doc.notes.length,
    });
    return st;
  }
}
simple.DataModel.register(NoteDoc);

/** The document as an op's context holds it. */
const docOf = (ctx: ContextLike) => (ctx as unknown as { doc: NoteDoc }).doc;

/** Refuses a command that needs at least one note. */
function needsNotes(ctx: ContextLike): CanRunResult {
  return docOf(ctx).notes.length > 0 ? true : { reason: "There are no notes." };
}

/** Throws when `result` is a refusal, so a run that skipped `canRun` is refused for the same reason. */
function checkAgain(op: ToolOp, result: CanRunResult) {
  if (result !== true) {
    throw new ToolRefusedError(
      result === false ? "This command cannot run now." : result.reason,
      op
    );
  }
}

// what a command that changes the notes moves, and what the stack's step moves with it
const CHANGES_NOTES = ["doc.notes", "doc.count", "toolstack.cur", "toolstack.length"];

/** Adds a note at the end. A redo makes the same id again. */
export class AddNoteOp extends ToolOp<{ text: StringProperty }, {}, ContextLike> {
  private _id: number | undefined;

  static tooldef() {
    return {
      uiname     : "Add Note",
      toolpath   : "note.add",
      description: "Add a note at the end (Ctrl+Shift+N)",
      inputs     : { text: new StringProperty("A note").ignoreLastValue() },
      outputs    : {},
    };
  }

  static readonly availability: Record<string, Availability> = {
    "note.add()": { writes: CHANGES_NOTES },
  };

  undoPre() {}

  calcUndoMem() {
    return 64;
  }

  exec(ctx: ContextLike) {
    const doc = docOf(ctx);
    const note = new Note();
    note.id = this._id ?? doc.idgen++;
    note.text = this.inputs.text.getValue();
    this._id = note.id;
    doc.notes.push(note);
    ctx.api.notifyChange();
  }

  undo(ctx: ContextLike) {
    const doc = docOf(ctx);
    doc.notes = doc.notes.filter((n) => n.id !== this._id);
    ctx.api.notifyChange();
  }
}

/** Deletes the newest note. Undo puts it back. */
export class DeleteNoteOp extends ToolOp<{}, {}, ContextLike> {
  private _removed: Note | undefined;

  static tooldef() {
    return {
      uiname     : "Delete Note",
      toolpath   : "note.delete",
      description: "Delete the newest note",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsNotes(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "note.delete()": { requires: (p) => p.nonEmpty("doc.notes"), writes: CHANGES_NOTES },
  };

  undoPre() {}

  calcUndoMem() {
    return 64;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, DeleteNoteOp.canRun(ctx));
    this._removed = docOf(ctx).notes.pop();
    ctx.api.notifyChange();
  }

  undo(ctx: ContextLike) {
    if (this._removed) {
      docOf(ctx).notes.push(this._removed);
      ctx.api.notifyChange();
    }
  }
}

/** Deletes every note. Undo puts them back in order. */
export class ClearNotesOp extends ToolOp<{}, {}, ContextLike> {
  private _removed: Note[] = [];

  static tooldef() {
    return {
      uiname     : "Clear Notes",
      toolpath   : "note.clear",
      description: "Delete every note",
      inputs     : {},
      outputs    : {},
    };
  }

  static canRun(ctx: ContextLike): CanRunResult {
    return needsNotes(ctx);
  }

  static readonly availability: Record<string, Availability> = {
    "note.clear()": { requires: (p) => p.nonEmpty("doc.notes"), writes: CHANGES_NOTES },
  };

  undoPre() {}

  calcUndoMem() {
    return 64 * this._removed.length;
  }

  exec(ctx: ContextLike) {
    checkAgain(this, ClearNotesOp.canRun(ctx));
    const doc = docOf(ctx);
    this._removed = doc.notes;
    doc.notes = [];
    ctx.api.notifyChange();
  }

  undo(ctx: ContextLike) {
    docOf(ctx).notes = this._removed;
    ctx.api.notifyChange();
  }
}

/** Every op the app defines. */
export const noteOps = [AddNoteOp, DeleteNoteOp, ClearNotesOp] as const;

/** Registers the app's ops. Safe to call more than once. */
export function registerNoteOps() {
  for (const cls of noteOps) {
    if (!ToolOp.isRegistered(cls)) {
      ToolOp.register(cls);
    }
  }
}
registerNoteOps();
