import { HotKey, simple, type Container, type DataAPI, type DataStruct, ToolStack } from "path.ux";

import { NotesEditor } from "./editor";
import { NoteDoc } from "./notes";
import { NotePaths } from "./toolpaths";

/** The app's context class. The simple framework wraps it and adds `screen`, `api`, `toolstack` and `state`. */
export class NotesContext {
  declare readonly state: NotesAppState;

  /** The document being edited. */
  get doc() {
    return this.state.doc;
  }

  static defineAPI(api: DataAPI, st: DataStruct) {
    st.struct("doc", "doc", "Document", api.mapStruct(NoteDoc, true));

    // cur is the index of the last step done, and -1 when there is none
    const toolstack = api.mapStruct(ToolStack, true);
    toolstack.int("cur", "cur", "Undo Position").readOnly().noUndo();
    toolstack.int("length", "length", "Undo Steps").readOnly().noUndo();
    toolstack
      .bool("", "canUndo", "Can Undo")
      .customGet<ToolStack>(function () {
        return this.dataref.cur >= 0;
      })
      .readOnly()
      .noUndo();
    toolstack
      .bool("", "canRedo", "Can Redo")
      .customGet<ToolStack>(function () {
        return this.dataref.cur + 1 < this.dataref.length;
      })
      .readOnly()
      .noUndo();
    st.struct("toolstack", "toolstack", "Undo History", toolstack);
    return st;
  }
}

/** The app state: the document, and a screen holding the notes editor. */
export class NotesAppState extends simple.AppState {
  doc = new NoteDoc();

  constructor() {
    super(NotesContext);
    this.fileMagic = "NOTE";
    this.fileExt = "notes";
    this.defaultEditorClass = NotesEditor;
  }

  override createNewFile() {
    this.doc = new NoteDoc();
    this.reset();
    this.clearOtherScreen();
    this.documentReplaced();
    this.api.notifyChange();
  }

  override makeScreen() {
    super.makeScreen();
    this.screen!.keymap.add(new HotKey("N", ["ctrl", "shift"], NotePaths.ADD));
  }
}

/** Starts the app. Called once by each host page. */
export function start() {
  simple.Editor.registerAppMenu((_ctx, container) => {
    const con = container as Container;
    con.menu("Notes", [`${NotePaths.ADD}|Add Note`, NotePaths.DELETE, NotePaths.CLEAR]);
    con.menu("Edit", [NotePaths.UNDO, NotePaths.REDO]);
  });

  const state = new NotesAppState();
  state.start({ registerSaveOpenOps: false });
  return state;
}
