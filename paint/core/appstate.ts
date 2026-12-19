import { isMobileUI, message, simple, type ContextLike, type DataPathWatcher } from "path.ux";
import { rebuildScreenKeys } from "./screen_keys";

import { PaintContext } from "./context";
import { PaintToolStack } from "./toolstack";
import { UserSettings, type SettingsStore } from "./settings";
import { buildDefaultLayout } from "./layout";
import { buildPhoneLayout, isPhoneLayout } from "./phone_layout";
import { PaintDocument } from "../model/document";
import { ToolSettings } from "../model/toolsettings";
import { CanvasEditor } from "../editors/canvas/canvas_editor";
import "../editors/properties/properties_editor";
import "../editors/layers/layers_editor";
import "../ops/index";

/** The undo stack's memory limit. Older entries are dropped past it. */
export const UNDO_MEMORY_LIMIT = 256 * 1024 * 1024;

/** The file format's version. A file saved with a later major version is refused. */
export const FILE_VERSION: [number, number, number] = [1, 0, 0];

type FileObjects = Pick<simple.FileFull, "objects" | "version_major">;

/**
 * The document and tool settings a file holds, or a reason the file cannot be opened. What
 * can be put right without guessing, such as an id counter that is too low, is.
 */
function readObjects(file: FileObjects): {
  doc: PaintDocument;
  tools: ToolSettings;
  repaired: string | undefined;
  hadTools: boolean;
} {
  if (file.version_major > FILE_VERSION[0]) {
    throw new Error(`the file was saved by a later version of the app (${file.version_major}.x)`);
  }

  const doc = file.objects.find((ob) => ob instanceof PaintDocument);
  const tools = file.objects.find((ob) => ob instanceof ToolSettings);

  if (!doc) {
    throw new Error("the file holds no document");
  }
  const bad = doc.checkPixels() ?? doc.checkIds();
  if (bad) {
    throw new Error("the file is damaged: " + bad);
  }
  const noLayers = doc.repairLoaded();
  const noBrushes = tools?.repairLoaded() ?? false;

  return {
    doc,
    tools   : tools ?? ToolSettings.create(),
    repaired: repairText(noLayers, noBrushes),
    hadTools: tools !== undefined,
  };
}

/** What a load added to a file that lacked it, as one sentence, or undefined. */
export function repairText(noLayers: boolean, noBrushes: boolean): string | undefined {
  if (noLayers && noBrushes) {
    return "The file had no layers and no brushes, so an empty layer and the default brushes were added.";
  }
  if (noLayers) {
    return "The file had no layers, so an empty layer was added.";
  }
  if (noBrushes) {
    return "The file had no brushes, so the default brushes were added.";
  }
  return undefined;
}

/** The paint app's state: the document, the tool settings, the data API, the toolstack and the screen. */
export class PaintAppState extends simple.AppState {
  doc: PaintDocument;
  tools: ToolSettings;
  /** The user's own settings, which no file holds. */
  readonly settings: UserSettings;
  // held, since the path registry keeps only weak references
  private readonly _modeWatch: DataPathWatcher;
  /** The reason the last refused command gave, shown in each canvas's status line. */
  lastRefusal = "";
  /**
   * How long a refusal stays on the status line, in milliseconds (J55). `Infinity` keeps it until
   * the next command attempt, as the UX model's page does while it records (J103).
   */
  refusalTimeout = 4000;
  private refusalTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The canvas last pressed, wheeled or keyed over, or acted on by a view command. The context's
   * `canvas` names it while it is open. A hover does not change it.
   */
  canvasInUse: object | undefined;
  private readonly paintStack: PaintToolStack;
  // the picture as the app's Open last let the library's Open go ahead
  private openNote: string | undefined;
  // the picture as the library's latest Save serialized it, until that save writes
  private saveNote: string | undefined;
  // the library's opens now reading or loading a file
  private loadsRunning = 0;

  /** `store` keeps the user's settings between runs; with none they live in memory alone. */
  constructor(store?: SettingsStore) {
    super(PaintContext);

    this.settings = new UserSettings(store);

    this.fileMagic = "PXPT";
    this.fileVersion = [...FILE_VERSION];
    this.fileExt = "pxpaint";
    this.defaultEditorClass = CanvasEditor;

    const toolstack = new PaintToolStack();
    toolstack.onAttempt = () => this.clearRefusal();
    toolstack.edited = {
      get: () => this.doc.edited,
      set: (edited) => {
        this.doc.edited = edited;
      },
    };
    this.toolstack = toolstack;
    this.paintStack = toolstack;
    this.toolstack.enforceMemLimit = true;
    this.toolstack.memLimit = UNDO_MEMORY_LIMIT;

    this.doc = PaintDocument.create();
    this.tools = ToolSettings.create();
    this.tools.markOpened();
    // every change of the mode, by a command, a control, a load or a new file
    this._modeWatch = this.api.watch(
      () => this.ctx as unknown as ContextLike,
      "tools.mode",
      () => this.rebuildKeys(),
      {
        debounce: "immediate",
      }
    );
  }

  /** Rebuilds the app's part of the screen keymap for the active mode. */
  rebuildKeys() {
    rebuildScreenKeys(this.screen, this.tools.mode);
  }

  /** A passing notice, shown as "File saved" is. */
  showNotice(text: string) {
    if (this.screen) {
      message(this.screen, text);
    }
  }

  /** Makes `canvas` the canvas in use. */
  useCanvas(canvas: object) {
    this.canvasInUse = canvas;
  }

  /** Clears the refusal the status line shows, as every command attempt starts. */
  clearRefusal() {
    this.stopRefusalTimer();
    if (this.lastRefusal !== "") {
      this.lastRefusal = "";
      this.api.notifyChange("lastRefusal");
    }
  }

  /**
   * Records the reason a refused command gave, for the status line and `lastRefusal` watchers. A
   * reason the library words without a final period, such as "Nothing to undo", is given one.
   */
  showRefusal(reason: string) {
    this.lastRefusal = /[.!?]$/.test(reason) ? reason : reason + ".";
    this.api.notifyChange("lastRefusal");

    // a second refusal starts the time again
    this.stopRefusalTimer();
    if (Number.isFinite(this.refusalTimeout)) {
      this.refusalTimer = setTimeout(() => {
        this.refusalTimer = undefined;
        this.clearRefusal();
      }, this.refusalTimeout);
    }
  }

  private stopRefusalTimer() {
    if (this.refusalTimer !== undefined) {
      clearTimeout(this.refusalTimer);
      this.refusalTimer = undefined;
    }
  }

  /**
   * A new document and new tool settings. The layout is kept, the undo stack emptied, and the
   * remembered file and the other shell's layout forgotten.
   */
  override createNewFile() {
    // no refusal, and no timer, outlives the picture it was about
    this.clearRefusal();
    this.paintStack.replacements++;
    this.doc = PaintDocument.create();
    this.tools = ToolSettings.create();
    this.tools.markOpened();
    this.reset();
    // a new picture has no layout for the other shell
    this.clearOtherScreen();
    this.documentReplaced();
    this.api.notifyChange();
  }

  /** What a load from the app's Open must find unchanged: the edits counted and the settings. */
  private changeStamp() {
    return `${this.paintStack.marks} ${this.tools.fingerprint()}`;
  }

  /**
   * Notes, as the app's Open lets the library's Open go ahead, what the picture is. Every load
   * from an open dialog is refused while the picture differs from the latest note, however many
   * dialogs are open. A load leaves the note in place, and moves the count itself.
   */
  armOpen() {
    this.openNote = this.changeStamp();
  }

  /**
   * Saves the document and the tool settings, whatever list the caller passes. A save from the
   * library's Save or Save As (`fromFileOp`) notes the picture it serialized, for `fileSaved`.
   */
  override saveFileSync(_objects: unknown[] | undefined, args: Record<string, unknown> = {}) {
    if (args.fromFileOp === true) {
      // a gesture still running paints after its one mark, so no note can vouch for the file
      this.saveNote = this.toolstack.modal_running ? undefined : this.changeStamp();
    }
    return super.saveFileSync([this.doc, this.tools], args);
  }

  /**
   * Clears the unsaved flag once the library's Save has written the file, but only if the
   * picture is still the one that save serialized (J68). The file dialog leaves the toolstack
   * free, so an edit made while it is open keeps the flag set.
   */
  override fileSaved(_file: unknown) {
    // a note outlives a failed save, which the app is not told of; the library calls this only
    // after a write, and that write's own serialization took a new note
    const note = this.saveNote;
    if (note === undefined || note !== this.changeStamp()) {
      return;
    }
    this.doc.edited = false;
    this.tools.markOpened();
    this.api.notifyChange("doc.unsaved");
  }

  /** Counts the library's opens that are reading or loading a file (J72). */
  override fileLoading(loading: boolean) {
    this.loadsRunning = Math.max(0, this.loadsRunning + (loading ? 1 : -1));
  }

  /** Whether an Open's file is being read or loaded. A press on a canvas is dropped meanwhile. */
  get loadRunning() {
    return this.loadsRunning > 0;
  }

  /**
   * Loads a file. It is read once without touching the app to check it, so a file that
   * is refused leaves the document, the undo stack, the screen and the remembered file as
   * they were.
   *
   * A load from the library's open dialog (`fromFileOp`) is refused too, the same way, if the
   * picture changed since the app's Open last let a dialog through (F23).
   */
  override loadFileSync(data: unknown, args: Record<string, unknown> = {}) {
    const note = args.fromFileOp === true ? this.openNote : undefined;
    if (note !== undefined && note !== this.changeStamp()) {
      throw new Error("The picture changed after Open was chosen, so nothing was opened.");
    }
    readObjects(super.loadFileSync(data, { ...args, doScreen: false, resetOnLoad: false }));
    this.clearRefusal();
    // counted before the screen is loaded, since loading it can end a field's edit
    this.paintStack.replacements++;

    const file = super.loadFileSync(data, args);
    if (args.doScreen !== false) {
      this.replaceOldPhoneScreen();
    }
    const { doc, tools, repaired, hadTools } = readObjects(file);
    this.doc = doc;
    this.tools = tools;
    // a replaced picture is a change: a second open dialog answered after this one is refused
    this.paintStack.marks++;
    tools.markOpened();
    // what a load added is not in the file yet, so the document is unsaved until a save
    doc.edited = repaired !== undefined || !hadTools;
    // a file that brings its own screen brings the library's keymap with it
    this.rebuildKeys();
    this.api.notifyChange();
    // the next save writes the repair, so the user is told of it
    if (repaired !== undefined) {
      this.showNotice(repaired);
    }

    return file;
  }

  override makeScreen() {
    super.makeScreen();
    if (isMobileUI()) {
      // the touch shell's bars stand in for the menu bar
      buildPhoneLayout(this.screen!);
    } else {
      // the library leaves a fixed layout's menu to the app
      if (this.fixedLayout) {
        this.ensureMenuBar();
      }
      buildDefaultLayout(this.screen!);
    }
    this.rebuildKeys();
  }

  /**
   * On a phone, replaces a loaded screen that is not the phone layout, such as one a file saved
   * before the touch shell, keeping the canvas's view.
   */
  private replaceOldPhoneScreen() {
    const screen = this.screen;
    if (!isMobileUI() || !screen || isPhoneLayout(screen)) {
      return;
    }
    const old = screen.sareas.find((sarea) => sarea.area instanceof CanvasEditor)?.area as
      CanvasEditor | undefined;
    const view = old?.viewSet ? { zoom: old.zoom, panX: old.panX, panY: old.panY } : undefined;

    this.makeScreen();

    const canvas = this.screen!.sareas.find((sarea) => sarea.area instanceof CanvasEditor)?.area as
      CanvasEditor | undefined;
    if (canvas && view) {
      canvas.setView(view.panX, view.panY, view.zoom);
    }
  }
}
