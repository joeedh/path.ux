import { describe, expect, test } from "vitest";
import { ToolOp, type ContextLike } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { FilePath } from "../../scripts/platforms/platform_base";
import {
  openAppFile,
  register,
  registerUndoRedo,
  saveAppFile,
  SimpleAppNewOp,
  type FilePlatform,
} from "../../scripts/simple/app_ops";
import { PaintAppState } from "../../paint/core/appstate";
import { StrokeOp } from "../../paint/ops/stroke";

// J68: a Save clears doc.unsaved through the library's fileSaved hook, but only when the picture
// is still the one the save serialized. J72: fileLoading counts an Open's read and load, and a
// failed or dismissed one leaves no count behind

registerUndoRedo();
if (!ToolOp.isRegistered(SimpleAppNewOp)) {
  register();
}
// the screen module normally sets this; a modal push locks the active area through it
_setModalAreaClass({ lock() {}, unlock() {} });

/** The paint app's state with files that hold no screen, since these tests have none. */
class NoScreenState extends PaintAppState {
  override saveFile(objects: unknown[] | undefined, args: Record<string, unknown> = {}) {
    return super.saveFile(objects, { ...args, doScreen: false });
  }

  override loadFile(data: unknown, args: Record<string, unknown> = {}) {
    return super.loadFile(data, { ...args, doScreen: false });
  }
}

const PICTURE = new FilePath("/files/picture.pxpaint", "picture.pxpaint");

/** A platform whose save dialog and file read each wait for a gate while one is set. */
class Platform {
  files = new Map<unknown, unknown>();
  saveGate: Promise<void> | undefined;
  readGate: Promise<void> | undefined;
  failWrite = false;
  dismiss = false;

  api(): FilePlatform {
    return {
      showSaveDialog: async (_title: string, getData: () => unknown) => {
        await this.saveGate;
        if (this.dismiss) {
          throw "cancel";
        }
        this.files.set(PICTURE.data, getData());
        return PICTURE;
      },
      showOpenDialog: () => (this.dismiss ? Promise.reject("cancel") : Promise.resolve([PICTURE])),
      readFile: async (path: FilePath) => {
        await this.readGate;
        return this.files.get(path.data);
      },
      canWriteFile  : () => true,
      writeFile: (data: unknown, handle: FilePath) => {
        if (this.failWrite) {
          return Promise.reject(new Error("disk full"));
        }
        this.files.set(handle.data, data);
        return Promise.resolve(handle);
      },
    } as unknown as FilePlatform;
  }
}

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => (open = resolve));
  return { promise, open };
}

function app() {
  const state = new NoScreenState();
  const ctx = state.ctx as unknown as ContextLike;
  const unsaved = () => state.api.getValue(ctx, "doc.unsaved");
  const run = async (path: string) => {
    await state.api.execTool(ctx, path).catch(() => undefined);
    await state.toolstack.idle();
  };
  return { state, ctx, unsaved, run, platform: new Platform() };
}

describe("a save clears doc.unsaved", () => {
  test("after a Save As, and again after a Save to the remembered file", async () => {
    const { state, unsaved, run, platform } = app();
    await run("layer.add(type='RASTER')");
    await saveAppFile(state, true, platform.api());
    expect(unsaved()).toBe(false);

    state.api.setValue(state.ctx as unknown as ContextLike, "tools.strokeWidth", 7);
    await run("layer.add(type='RASTER')");
    expect(unsaved()).toBe(true);
    await saveAppFile(state, false, platform.api());
    expect(unsaved()).toBe(false);
  });

  test("not when an edit is made while the save dialog is open", async () => {
    const { state, unsaved, run, platform } = app();
    await run("layer.add(type='RASTER')");
    const held = gate();
    platform.saveGate = held.promise;
    const saving = saveAppFile(state, true, platform.api());
    await run("layer.add(type='RASTER')");
    held.open();
    await saving;
    expect(platform.files.has(PICTURE.data)).toBe(true);
    expect(unsaved()).toBe(true);
  });

  test("not when a tool setting changes while the save dialog is open", async () => {
    const { state, unsaved, platform } = app();
    const held = gate();
    platform.saveGate = held.promise;
    const saving = saveAppFile(state, true, platform.api());
    state.api.setValue(state.ctx as unknown as ContextLike, "tools.strokeWidth", 7);
    held.open();
    await saving;
    expect(unsaved()).toBe(true);
  });

  test("not when a stroke was running as the save serialized, since it paints after its mark", async () => {
    const { state, ctx, unsaved, platform } = app();
    const op = StrokeOp.fromBrush(ctx, 40, 40);
    await state.toolstack.execTool(ctx, op);
    expect(state.toolstack.activeHandler).toBeDefined();
    const saving = saveAppFile(state, true, platform.api());
    state.toolstack.gestureOf(op)!.end();
    await state.toolstack.idle();
    await saving;
    expect(unsaved()).toBe(true);
  });

  test("not after a failed write or a dismissed dialog", async () => {
    const { state, unsaved, run, platform } = app();
    await run("layer.add(type='RASTER')");
    state.currentFileRef = PICTURE;
    platform.failWrite = true;
    await expect(saveAppFile(state, false, platform.api())).rejects.toThrow("disk full");
    expect(unsaved()).toBe(true);

    platform.dismiss = true;
    expect(await saveAppFile(state, true, platform.api())).toBeUndefined();
    expect(unsaved()).toBe(true);
    expect(state.saveRunning).toBe(false);
  });

  // the failed save's note stays, since the app is not told of the failure; the next save
  // serializes again and takes its own note before it writes, so the old one is never compared
  test("after a failed save, the next save compares against its own note", async () => {
    const { state, unsaved, run, platform } = app();
    state.currentFileRef = PICTURE;
    platform.failWrite = true;
    await expect(saveAppFile(state, false, platform.api())).rejects.toThrow("disk full");
    platform.failWrite = false;
    await run("layer.add(type='RASTER')");
    const held = gate();
    platform.saveGate = held.promise;
    const saving = saveAppFile(state, true, platform.api());
    await run("layer.add(type='RASTER')");
    held.open();
    await saving;
    expect(unsaved()).toBe(true);

    await saveAppFile(state, false, platform.api());
    expect(unsaved()).toBe(false);
  });
});

describe("an Open's load", () => {
  test("counts as running from the read to the end of the load", async () => {
    const { state, unsaved, run, platform } = app();
    await run("layer.add(type='RASTER')");
    await saveAppFile(state, true, platform.api());
    state.createNewFile();
    const held = gate();
    platform.readGate = held.promise;

    const opening = openAppFile(state, platform.api());
    await Promise.resolve();
    expect(state.loadRunning).toBe(true);
    held.open();
    await opening;
    expect(state.loadRunning).toBe(false);
    expect(state.doc.layers.length).toBe(2);
    expect(unsaved()).toBe(false);
  });

  test("a read that fails, a file that is refused and a dismissed dialog leave nothing running", async () => {
    const { state, platform } = app();
    const failing = { ...platform.api(), readFile: () => Promise.reject(new Error("unreadable")) };
    await expect(openAppFile(state, failing as FilePlatform)).rejects.toThrow("unreadable");
    expect(state.loadRunning).toBe(false);

    platform.files.set(PICTURE.data, new Uint8Array([1, 2, 3]));
    await expect(openAppFile(state, platform.api())).rejects.toThrow();
    expect(state.loadRunning).toBe(false);

    platform.dismiss = true;
    expect(await openAppFile(state, platform.api())).toBeUndefined();
    expect(state.loadRunning).toBe(false);
  });

  test("a command run while the file is read makes the load refuse, with a reason true there", async () => {
    const { state, run, platform } = app();
    await saveAppFile(state, true, platform.api());
    // as the app's Open does when it lets the library's Open go ahead
    state.armOpen();
    const held = gate();
    platform.readGate = held.promise;
    const opening = openAppFile(state, platform.api());
    await Promise.resolve();
    await run("layer.add(type='RASTER')");
    held.open();
    await expect(opening).rejects.toThrow(
      "The picture changed after Open was chosen, so nothing was opened."
    );
    expect(state.doc.layers.length).toBe(2);
    expect(state.loadRunning).toBe(false);
  });

  test("two loads at once are both counted", () => {
    const { state } = app();
    state.fileLoading(true);
    state.fileLoading(true);
    state.fileLoading(false);
    expect(state.loadRunning).toBe(true);
    state.fileLoading(false);
    expect(state.loadRunning).toBe(false);
  });
});
