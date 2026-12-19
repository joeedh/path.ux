import * as platform_mod from "../platforms/platform";
import type { FilePath, PlatformAPI } from "../platforms/platform_base";

import {
  ToolOp,
  ToolRefusedError,
  UndoFlags,
  type CanRunResult,
  type PropertySlots,
} from "../path-controller/toolsys/toolop";
import { defaultRegistry, type ToolRegistry } from "../path-controller/toolsys/toolregistry";
import { reportIfRefused } from "../path-controller/toolsys/refusal";
import type { ToolStack } from "../path-controller/toolsys/toolstack";
import { BoolProperty } from "../path-controller/toolsys/toolprop";

import { error, message } from "../widgets/ui_noteframe";
import { Icons } from "../icon_enum";

import type { AppState } from "./app";
import { asLoadedData } from "./file_format";

/** The app state behind a context; the simple framework's context carries it as `state`. */
export function appStateOf(ctx: unknown): AppState {
  const state = (ctx as { state?: AppState } | undefined)?.state;
  if (!state) {
    throw new Error("the context has no app state");
  }
  return state;
}

/** Cast the lazily-loaded platform singleton to its typed API. */
function getPlatform() {
  return platform_mod.platform as unknown as typeof PlatformAPI;
}

/** The platform calls the file ops make; a test passes its own. */
export type FilePlatform = Pick<
  typeof PlatformAPI,
  "showOpenDialog" | "showSaveDialog" | "readFile" | "writeFile"
> &
  Partial<Pick<typeof PlatformAPI, "canWriteFile">>;

const SAVE_RUNNING = "A save is already running.";

/** The MIME type that makes every platform's readFile return bytes rather than text. */
const BINARY_MIME = "application/x-octet-stream";

/** Refuses a save while another one runs. */
function saveRefusal(appstate: AppState): CanRunResult {
  return appstate.saveRunning ? { reason: SAVE_RUNNING } : true;
}

function fileMime(appstate: AppState) {
  return appstate.saveFilesInJSON ? "text/json" : "application/x-octet-stream";
}

function dialogArgs(appstate: AppState) {
  return {
    multi          : false,
    addToRecentList: true,
    filters: [
      {
        name      : "File",
        mime      : fileMime(appstate),
        extensions: [appstate.fileExt.toLowerCase()],
      },
    ],
  };
}

/** True for the rejection a dismissed file dialog gives, which is not an error. */
function isCancel(err: unknown) {
  return err === "cancel" || (err instanceof DOMException && err.name === "AbortError");
}

function notify(appstate: AppState, text: string) {
  if (appstate.screen) {
    message(appstate.screen, text);
  }
}

function reportError(appstate: AppState, prefix: string, err: unknown) {
  if (isCancel(err)) {
    return;
  }

  const text = prefix + (err instanceof Error ? err.message : String(err));
  if (appstate.screen) {
    error(appstate.screen, text);
  } else {
    console.error(text);
  }
}

/** The app's file as the platform writes it: bytes, or JSON text. */
async function serialize(appstate: AppState) {
  const data = await appstate.saveFile(undefined, {
    doScreen  : true,
    useJSON   : appstate.saveFilesInJSON,
    fromFileOp: true,
  });
  // a JSON save is an object, which no platform's writeFile takes
  const isBytes =
    typeof data === "string" || data instanceof ArrayBuffer || ArrayBuffer.isView(data);
  return isBytes ? data : JSON.stringify(data);
}

/**
 * Saves the app's file. Without `saveAs` it writes to the remembered file when there is
 * one and the platform can write to it, and asks for a file otherwise. Resolves with the
 * file written, or undefined when the dialog was dismissed. A save while another runs is
 * refused. A write calls `appstate.fileSaved`.
 */
export async function saveAppFile(
  appstate: AppState,
  saveAs: boolean,
  platform: FilePlatform = getPlatform()
): Promise<FilePath | undefined> {
  if (appstate.saveRunning) {
    throw new ToolRefusedError(SAVE_RUNNING);
  }

  appstate.saveRunning = true;
  try {
    return await saveOnce(appstate, saveAs, platform);
  } finally {
    appstate.saveRunning = false;
  }
}

async function saveOnce(appstate: AppState, saveAs: boolean, platform: FilePlatform) {
  // a document opened while the dialog is up keeps its own remembered file
  const generation = appstate.fileGeneration;
  const remembered = appstate.currentFileRef as FilePath | undefined;
  const data = await serialize(appstate);
  // an asynchronous saveFile may finish after an open, and could hold either document
  if (appstate.fileGeneration !== generation) {
    throw new Error("the document was replaced while it was being saved, so nothing was written");
  }
  const canWrite = remembered && (platform.canWriteFile?.(remembered) ?? true);

  // the file holds the document as it was serialized, so a replaced one is not told it is saved
  const written = (path: FilePath) => {
    if (appstate.fileGeneration === generation) {
      appstate.fileSaved(path);
    }
    notify(appstate, "File saved");
    return path;
  };

  if (!saveAs && remembered && canWrite) {
    await platform.writeFile(
      data as ArrayBuffer | Uint8Array | string,
      remembered,
      fileMime(appstate)
    );
    return written(remembered);
  }

  let path: FilePath;
  try {
    path = await platform.showSaveDialog("Save As", () => data, {
      ...dialogArgs(appstate),
      // the file keeps its name, where the platform can't write to it again or a copy is asked for
      defaultPath: remembered?.filename,
    });
  } catch (err) {
    if (isCancel(err)) {
      return undefined;
    }
    throw err;
  }
  if (appstate.fileGeneration === generation) {
    appstate.currentFileRef = path;
  }
  return written(path);
}

/**
 * Asks for a file and loads it. Resolves with the file read, or undefined when dismissed. The
 * read and the load run between `appstate.fileLoading(true)` and `fileLoading(false)`.
 */
export async function openAppFile(
  appstate: AppState,
  platform: FilePlatform = getPlatform()
): Promise<FilePath | undefined> {
  let paths: FilePath[];
  try {
    paths = await platform.showOpenDialog("Open File", dialogArgs(appstate));
  } catch (err) {
    if (isCancel(err)) {
      return undefined;
    }
    throw err;
  }

  const path = paths[0];
  if (!path) {
    return undefined;
  }

  appstate.fileLoading(true);
  try {
    // read as bytes, since a file in the other format would not survive a text read; JSON is
    // handed on as text, as a text read gave it before
    const data = asLoadedData(await platform.readFile(path, BINARY_MIME), appstate.fileMagic);
    await appstate.loadFile(data, {
      useJSON   : appstate.saveFilesInJSON,
      doScreen  : true,
      fromFileOp: true,
      fileRef   : path,
    });
    // an app whose loadFileSync does not reach the base still remembers the file
    if (appstate.currentFileRef !== path) {
      appstate.documentReplaced(path);
    }
  } finally {
    appstate.fileLoading(false);
  }

  return path;
}

export class SimpleAppNewOp extends ToolOp<PropertySlots, PropertySlots> {
  static tooldef() {
    return {
      uiname  : "New",
      toolpath: "app.new",
      inputs  : {},
      undoflag: UndoFlags.NO_UNDO,
    };
  }

  exec(ctx: unknown) {
    const appstate = appStateOf(ctx);
    appstate.createNewFile();
    // an override of createNewFile may not reach the base, which forgets the file
    if (appstate.currentFileRef !== undefined) {
      appstate.documentReplaced();
    }
  }
}

/** Saves to the remembered file, or asks for one. `forceDialog` makes it Save As. */
export class SimpleAppSaveOp extends ToolOp<{ forceDialog: BoolProperty }, PropertySlots> {
  static tooldef() {
    return {
      uiname     : "Save",
      toolpath   : "app.save",
      description: "Save to the file this document came from, or ask for one",
      inputs: {
        forceDialog: new BoolProperty(false).ignoreLastValue(),
      },
      undoflag   : UndoFlags.NO_UNDO,
    };
  }

  static canRun(ctx: unknown): CanRunResult {
    return saveRefusal(appStateOf(ctx));
  }

  exec(ctx: unknown) {
    const appstate = appStateOf(ctx);
    const { forceDialog } = this.getInputs();

    // not awaited: the toolstack stays free while a dialog is open
    saveAppFile(appstate, forceDialog).catch((err: unknown) =>
      reportError(appstate, "Failed to save file: ", err)
    );
  }
}

export class SimpleAppSaveAsOp extends ToolOp<PropertySlots, PropertySlots> {
  static tooldef() {
    return {
      uiname     : "Save As",
      toolpath   : "app.save_as",
      description: "Ask for a file and save to it",
      inputs     : {},
      undoflag   : UndoFlags.NO_UNDO,
    };
  }

  static canRun(ctx: unknown): CanRunResult {
    return saveRefusal(appStateOf(ctx));
  }

  exec(ctx: unknown) {
    const appstate = appStateOf(ctx);

    saveAppFile(appstate, true).catch((err: unknown) =>
      reportError(appstate, "Failed to save file: ", err)
    );
  }
}

export class SimpleAppOpenOp extends ToolOp<{ forceDialog: BoolProperty }, PropertySlots> {
  static tooldef() {
    return {
      uiname  : "Open",
      toolpath: "app.open",
      inputs: {
        forceDialog: new BoolProperty(),
      },
      undoflag: UndoFlags.NO_UNDO,
    };
  }

  exec(ctx: unknown) {
    const appstate = appStateOf(ctx);

    openAppFile(appstate).catch((err: unknown) => reportError(appstate, "File error: ", err));
  }
}

/** The toolstack a context carries, read without calling anything on it. */
function toolstackOf(ctx: unknown): ToolStack | undefined {
  return (ctx as { toolstack?: ToolStack } | undefined)?.toolstack;
}

/** Whether the toolstack has a step to undo, as its own undo decides. */
export function canUndo(toolstack: ToolStack | undefined) {
  if (!toolstack || toolstack.cur < 0) {
    return false;
  }
  const head = toolstack[toolstack.cur];
  return !!head && !(head.undoflag & UndoFlags.IS_UNDO_ROOT);
}

/** Whether the toolstack has a step to redo. */
export function canRedo(toolstack: ToolStack | undefined) {
  return !!toolstack && toolstack.cur + 1 < toolstack.length;
}

/** A refused step goes to the refusal reporter; anything else is logged. */
function reportStepError(err: unknown, ctx: unknown) {
  if (reportIfRefused(err, ctx)) {
    return;
  }
  console.error(err instanceof Error ? (err.stack ?? err.message) : err);
}

export class SimpleAppUndoOp extends ToolOp<PropertySlots, PropertySlots> {
  static tooldef() {
    return {
      uiname     : "Undo",
      toolpath   : "app.undo",
      icon       : Icons.UNDO,
      description: "Take back the last change",
      inputs     : {},
      undoflag   : UndoFlags.NO_UNDO,
    };
  }

  static canRun(ctx: unknown): CanRunResult {
    return canUndo(toolstackOf(ctx)) || { reason: "Nothing to undo" };
  }

  exec(ctx: unknown) {
    const toolstack = toolstackOf(ctx)!;
    if (!canUndo(toolstack)) {
      throw new ToolRefusedError("Nothing to undo", this);
    }

    // queued, not awaited: this op holds the toolstack's lock, which is not reentrant
    toolstack.undo().catch((err: unknown) => reportStepError(err, ctx));
  }
}

export class SimpleAppRedoOp extends ToolOp<PropertySlots, PropertySlots> {
  static tooldef() {
    return {
      uiname     : "Redo",
      toolpath   : "app.redo",
      icon       : Icons.REDO,
      description: "Make the last change taken back again",
      inputs     : {},
      undoflag   : UndoFlags.NO_UNDO,
    };
  }

  static canRun(ctx: unknown): CanRunResult {
    return canRedo(toolstackOf(ctx)) || { reason: "Nothing to redo" };
  }

  exec(ctx: unknown) {
    const toolstack = toolstackOf(ctx)!;
    if (!canRedo(toolstack)) {
      throw new ToolRefusedError("Nothing to redo", this);
    }

    toolstack.redo().catch((err: unknown) => reportStepError(err, ctx));
  }
}

/** Whether a class other than `cls` is registered under `cls`'s toolpath in any of `registries`. */
function toolpathTakenByOther(
  cls: { tooldef(): { toolpath?: string } },
  registries: readonly ToolRegistry[]
) {
  const path = cls.tooldef().toolpath;
  return registries.some((registry) =>
    registry.classes.some((other) => {
      if ((other as unknown) === cls || !Object.prototype.hasOwnProperty.call(other, "tooldef")) {
        return false;
      }
      return (other as unknown as typeof cls).tooldef().toolpath === path;
    })
  );
}

/**
 * Registers app.undo and app.redo in the default registry. Every simple app has them, but an
 * app that registered its own under either toolpath, in any registry `registries` lists, keeps
 * it; pass the api's `registries` so the check sees what the api will resolve.
 */
export function registerUndoRedo(registries: readonly ToolRegistry[] = [defaultRegistry]) {
  for (const cls of [SimpleAppUndoOp, SimpleAppRedoOp]) {
    if (!ToolOp.isRegistered(cls) && !toolpathTakenByOther(cls, registries)) {
      ToolOp.register(cls);
    }
  }
}

export function register() {
  ToolOp.register(SimpleAppSaveOp as unknown as Parameters<typeof ToolOp.register>[0]);
  ToolOp.register(SimpleAppSaveAsOp as unknown as Parameters<typeof ToolOp.register>[0]);
  ToolOp.register(SimpleAppOpenOp as unknown as Parameters<typeof ToolOp.register>[0]);
  ToolOp.register(SimpleAppNewOp as unknown as Parameters<typeof ToolOp.register>[0]);
}
