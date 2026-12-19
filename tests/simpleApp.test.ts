import vm from "node:vm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { AppState, StartArgs } from "../scripts/simple/app";
import {
  openAppFile,
  register,
  registerUndoRedo,
  saveAppFile,
  SimpleAppUndoOp,
  type FilePlatform,
} from "../scripts/simple/app_ops";
import { setRefusalReporter } from "../scripts/path-controller/toolsys/refusal";
import { ToolOp, type PropertySlots } from "../scripts/path-controller/toolsys/toolop";
import { ToolRefusedError } from "../scripts/path-controller/toolsys/toolop";
import { ToolRegistry } from "../scripts/path-controller/toolsys/toolregistry";
import {
  FilePath,
  type FileDialogArgs,
  type PlatformAPI,
} from "../scripts/platforms/platform_base";
import { getPlatformAsync } from "../scripts/platforms/platform";
import { FileFull } from "../scripts/simple/file";
import type { DataAPI } from "../scripts/path-controller/controller/controller";
import * as nstructjs from "../scripts/path-controller/util/nstructjs";

/**
 * The simple framework's app state and its file ops, built without a screen. Each test
 * makes its own AppState, so no state carries from one to the next.
 */

class TestContext {
  static defineAPI(_api: DataAPI, st: unknown) {
    return st;
  }
}

class TestAppState extends AppState {
  newFiles = 0;

  override createNewFile() {
    this.newFiles++;
  }
}

type AnyCtx = Parameters<DataAPI["execTool"]>[0];

/** An undoable op that adds one to a counter. */
class CountOp extends ToolOp<PropertySlots, PropertySlots> {
  static count = 0;

  static tooldef() {
    return { uiname: "Count", toolpath: "simple_app_test.count", inputs: {} };
  }

  undoPre() {}

  undo() {
    CountOp.count--;
  }

  exec() {
    CountOp.count++;
  }
}

beforeAll(() => {
  register();
  registerUndoRedo();
  ToolOp.register(CountOp as unknown as Parameters<typeof ToolOp.register>[0]);
});

describe("the app ops", () => {
  test("app.new reaches the app state through the context, with no global", async () => {
    const state = new TestAppState(TestContext);

    await state.api.execTool(state.ctx as unknown as AnyCtx, "app.new()");

    expect(state.newFiles).toBe(1);
    expect((globalThis as Record<string, unknown>)._appstate).toBeUndefined();
  });
});

/** A block of bytes saved as one `arraybuffer(byte)` field. */
class ByteBlock {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
    simpleAppTest.ByteBlock {
      bytes : arraybuffer(byte);
    }
  `
  );

  bytes = new Uint8Array(0);

  /** Versions this class was read with, newest last. */
  static versionsRead: number[] = [];

  static migrateSTRUCT(version: number) {
    ByteBlock.versionsRead.push(version);
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
  }
}

/** Saves one block without the screen and returns the file's bytes. */
function saveBlock(state: AppState, block: ByteBlock): Uint8Array {
  return state.saveFileSync([block], { doScreen: false }) as Uint8Array;
}

function loadBlock(state: AppState, data: unknown): ByteBlock {
  const file = state.loadFileSync(data, { doScreen: false }) as FileFull;
  return file.objects[0] as ByteBlock;
}

describe("binary files", () => {
  test("a 4 MB byte field survives a save and a load", () => {
    const state = new TestAppState(TestContext);
    const block = new ByteBlock();
    block.bytes = new Uint8Array(4 * 1024 * 1024);
    for (let i = 0; i < block.bytes.length; i++) {
      block.bytes[i] = (i * 31 + (i >> 10)) & 255;
    }

    const loaded = loadBlock(state, saveBlock(state, block));

    expect(loaded.bytes.length).toBe(block.bytes.length);
    expect(Buffer.compare(Buffer.from(loaded.bytes), Buffer.from(block.bytes))).toBe(0);
  });

  test("a save is one Uint8Array whose buffer holds exactly the file", () => {
    const state = new TestAppState(TestContext);
    const block = new ByteBlock();
    block.bytes = new Uint8Array([1, 2, 3]);

    const data = saveBlock(state, block);

    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.byteOffset).toBe(0);
    expect(data.buffer.byteLength).toBe(data.length);
  });

  test("a load respects the offset of a view inside a larger buffer", () => {
    const state = new TestAppState(TestContext);
    const block = new ByteBlock();
    block.bytes = new Uint8Array([9, 8, 7, 6, 5]);
    const data = saveBlock(state, block);

    const host = new Uint8Array(data.length + 64);
    host.fill(0xee);
    host.set(data, 37);
    const view = host.subarray(37, 37 + data.length);

    expect(Array.from(loadBlock(state, view).bytes)).toEqual([9, 8, 7, 6, 5]);
  });

  test("a load reads an ArrayBuffer from another realm as bytes", () => {
    const state = new TestAppState(TestContext);
    const block = new ByteBlock();
    block.bytes = new Uint8Array([4, 3, 2, 1]);
    const data = saveBlock(state, block);

    // NW.js hands the page Node's ArrayBuffer, which fails the page's instanceof
    const Foreign = vm.runInNewContext("ArrayBuffer") as ArrayBufferConstructor;
    const foreign = new Foreign(data.length);
    new Uint8Array(foreign).set(data);
    expect(foreign instanceof ArrayBuffer).toBe(false);

    expect(Array.from(loadBlock(state, foreign).bytes)).toEqual([4, 3, 2, 1]);
  });

  test("a load hands the file's version to the structs it reads", () => {
    const state = new TestAppState(TestContext);
    state.fileVersion = [2, 3, 4];
    const data = saveBlock(state, new ByteBlock());

    ByteBlock.versionsRead = [];
    loadBlock(state, data);

    expect(ByteBlock.versionsRead).toEqual([
      nstructjs.filehelper.versionToInt({ major: 2, minor: 3, micro: 4 }),
    ]);
    expect(ByteBlock.versionsRead[0]).toBeGreaterThan(0);
  });
});

/** An app state whose files hold no screen, since these tests have none. */
class FileAppState extends AppState {
  loads: unknown[] = [];

  override createNewFile() {}

  override saveFile(_objects: unknown[] | undefined, args: Record<string, unknown> = {}) {
    return super.saveFile([], { ...args, doScreen: false });
  }

  override loadFile(data: unknown, args: Record<string, unknown> = {}) {
    this.loads.push(data);
    return super.loadFile(data, { ...args, doScreen: false });
  }
}

/** A platform that records the calls the file ops make. */
class FakePlatform {
  calls: string[] = [];
  /** The `defaultPath` the last save dialog was given. */
  offered: string | undefined;
  written = new Map<unknown, unknown>();
  nextSavePath: FilePath | "cancel" = new FilePath("/files/picture.data", "picture.data");
  nextOpenPath: FilePath | "cancel" = new FilePath("/files/opened.data", "opened.data");
  writable = true;
  // a write that fails for a reason other than the platform being unable to write here
  failWrite = false;
  // while set, a save dialog waits for it before answering
  saveGate: Promise<void> | undefined;
  files = new Map<unknown, unknown>();

  api(): FilePlatform {
    return {
      showSaveDialog: async (_title: string, getData: () => unknown, args?: FileDialogArgs) => {
        this.calls.push("showSaveDialog");
        this.offered = args?.defaultPath;
        await this.saveGate;
        const path = this.nextSavePath;
        if (path === "cancel") {
          throw "cancel";
        }
        this.written.set(path.data, getData());
        return path;
      },
      showOpenDialog: () => {
        this.calls.push("showOpenDialog");
        const path = this.nextOpenPath;
        return path === "cancel" ? Promise.reject("cancel") : Promise.resolve([path]);
      },
      readFile: (path: string | FilePath) => {
        this.calls.push("readFile");
        return Promise.resolve(this.files.get((path as FilePath).data) as ArrayBuffer);
      },
      canWriteFile  : () => this.writable,
      writeFile: (data: unknown, handle: FilePath) => {
        this.calls.push("writeFile");
        if (this.failWrite) {
          return Promise.reject(new Error("disk full"));
        }
        this.written.set(handle.data, data);
        return Promise.resolve(handle);
      },
    } as unknown as FilePlatform;
  }
}

describe("app.save and app.save_as", () => {
  test("the first save asks for a file and remembers it", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();

    const path = await saveAppFile(state, false, fake.api());

    expect(fake.calls).toEqual(["showSaveDialog"]);
    expect(path).toBe(fake.nextSavePath);
    expect(state.currentFileRef).toBe(fake.nextSavePath);
    expect(fake.written.get("/files/picture.data")).toBeInstanceOf(Uint8Array);
  });

  test("a later save writes to the remembered file without a dialog", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    await saveAppFile(state, false, fake.api());
    fake.calls = [];

    await saveAppFile(state, false, fake.api());

    expect(fake.calls).toEqual(["writeFile"]);
  });

  test("save as asks even when a file is remembered", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    await saveAppFile(state, false, fake.api());
    fake.calls = [];
    const second = new FilePath("/files/copy.data", "copy.data");
    fake.nextSavePath = second;

    await saveAppFile(state, true, fake.api());

    expect(fake.calls).toEqual(["showSaveDialog"]);
    expect(state.currentFileRef).toBe(second);
  });

  test("save behaves as save as where the platform cannot write the remembered file", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    state.currentFileRef = new FilePath(undefined, "downloaded.data");
    fake.writable = false;

    await saveAppFile(state, false, fake.api());

    expect(fake.calls).toEqual(["showSaveDialog"]);
    expect(fake.offered).toBe("downloaded.data");
    expect(state.currentFileRef).toBe(fake.nextSavePath);
  });

  test("a first save offers no name", async () => {
    const fake = new FakePlatform();
    await saveAppFile(new FileAppState(TestContext), false, fake.api());
    expect(fake.calls).toEqual(["showSaveDialog"]);
    expect(fake.offered).toBeUndefined();
  });

  test("a JSON save hands the platform text, which loads back", async () => {
    const state = new FileAppState(TestContext);
    state.saveFilesInJSON = true;
    const fake = new FakePlatform();

    await saveAppFile(state, false, fake.api());
    const written = fake.written.get("/files/picture.data");

    expect(typeof written).toBe("string");
    expect(() => state.loadFileSync(written, { doScreen: false, useJSON: true })).not.toThrow();
  });

  test("a write that fails for another reason is reported, and no dialog opens", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    const remembered = new FilePath("/files/old.data", "old.data");
    state.currentFileRef = remembered;
    fake.failWrite = true;

    await expect(saveAppFile(state, false, fake.api())).rejects.toThrow("disk full");
    expect(fake.calls).toEqual(["writeFile"]);
    expect(state.currentFileRef).toBe(remembered);
    expect(state.saveRunning).toBe(false);
  });

  test("a second save while one runs is refused", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    let open!: () => void;
    fake.saveGate = new Promise((resolve) => (open = resolve));

    const first = saveAppFile(state, true, fake.api());
    await expect(saveAppFile(state, true, fake.api())).rejects.toThrow(ToolRefusedError);
    await expect(state.api.execTool(state.ctx as unknown as AnyCtx, "app.save()")).rejects.toThrow(
      ToolRefusedError
    );

    open();
    await first;
    expect(fake.calls).toEqual(["showSaveDialog"]);
    expect(state.saveRunning).toBe(false);
  });

  test("a save that finishes after an open leaves the opened file remembered", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));
    let open!: () => void;
    fake.saveGate = new Promise((resolve) => (open = resolve));

    const saving = saveAppFile(state, true, fake.api());
    await openAppFile(state, fake.api());
    open();
    await saving;

    expect(state.currentFileRef).toBe(fake.nextOpenPath);
  });

  test("a document loaded or made another way forgets the remembered file", () => {
    const state = new FileAppState(TestContext);
    const data = state.saveFileSync([], { doScreen: false });

    state.currentFileRef = new FilePath("/files/old.data", "old.data");
    state.loadFileSync(data, { doScreen: false });
    expect(state.currentFileRef).toBeUndefined();
  });

  test("a dismissed dialog saves nothing and forgets nothing", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    const remembered = new FilePath("/files/old.data", "old.data");
    state.currentFileRef = remembered;
    fake.nextSavePath = "cancel";

    expect(await saveAppFile(state, true, fake.api())).toBeUndefined();
    expect(state.currentFileRef).toBe(remembered);
  });

  test("open remembers the file it read, and save then writes to it", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));

    await openAppFile(state, fake.api());
    fake.calls = [];
    await saveAppFile(state, false, fake.api());

    expect(state.loads).toHaveLength(1);
    expect(state.currentFileRef).toBe(fake.nextOpenPath);
    expect(fake.calls).toEqual(["writeFile"]);
    expect(fake.written.has("/files/opened.data")).toBe(true);
  });

  test("a read that keeps the screen and the undo stack leaves the remembered file alone", () => {
    const state = new FileAppState(TestContext);
    const data = state.saveFileSync([], { doScreen: false });
    const remembered = new FilePath("/files/old.data", "old.data");
    state.currentFileRef = remembered;
    const generation = state.fileGeneration;

    state.loadFileSync(data, {
      doScreen   : false,
      resetOnLoad: false,
      fileRef    : new FilePath("/files/checked.data", "checked.data"),
    });

    expect(state.currentFileRef).toBe(remembered);
    expect(state.fileGeneration).toBe(generation);
  });

  test("an open the app refuses after checking the file keeps the remembered file", async () => {
    // the check read a careful app makes before it replaces anything
    class RefusingAppState extends FileAppState {
      override loadFileSync(data: unknown, args: Record<string, unknown> = {}) {
        super.loadFileSync(data, { ...args, doScreen: false, resetOnLoad: false });
        throw new Error("the file is damaged");
      }

      override loadFile(data: unknown, args: Record<string, unknown> = {}) {
        return new Promise<unknown>((accept) => accept(this.loadFileSync(data, args)));
      }
    }
    const state = new RefusingAppState(TestContext);
    const fake = new FakePlatform();
    fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));
    const remembered = new FilePath("/files/mine.data", "mine.data");
    state.currentFileRef = remembered;

    await expect(openAppFile(state, fake.api())).rejects.toThrow("damaged");

    expect(state.currentFileRef).toBe(remembered);
  });

  test("an open whose loadFile skips the base still remembers the file", async () => {
    class OwnLoadAppState extends FileAppState {
      override loadFile(data: unknown) {
        this.loads.push(data);
        return Promise.resolve(undefined);
      }
    }
    const state = new OwnLoadAppState(TestContext);
    const fake = new FakePlatform();
    fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));

    await openAppFile(state, fake.api());

    expect(state.currentFileRef).toBe(fake.nextOpenPath);
  });

  test("a save whose document is replaced while it serializes writes nothing", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    class SlowSaveAppState extends FileAppState {
      override async saveFile(objects: unknown[] | undefined, args: Record<string, unknown> = {}) {
        await gate;
        return super.saveFile(objects, args);
      }
    }
    const state = new SlowSaveAppState(TestContext);
    const fake = new FakePlatform();
    state.currentFileRef = new FilePath("/files/old.data", "old.data");

    const saving = saveAppFile(state, false, fake.api());
    const opened = new FilePath("/files/opened.data", "opened.data");
    state.documentReplaced(opened);
    release();

    await expect(saving).rejects.toThrow("replaced while it was being saved");
    expect(fake.calls).toEqual([]);
    expect(state.currentFileRef).toBe(opened);
  });

  test("app.new forgets the remembered file", async () => {
    const state = new FileAppState(TestContext);
    state.currentFileRef = new FilePath("/files/old.data", "old.data");

    await state.api.execTool(state.ctx as unknown as AnyCtx, "app.new()");

    expect(state.currentFileRef).toBeUndefined();
  });
});

/** An app state that records each call of the two file hooks, beside the platform's calls. */
class HookAppState extends FileAppState {
  hooks: string[] = [];
  fake = new FakePlatform();

  override fileSaved(file: unknown) {
    this.hooks.push(`saved ${(file as FilePath).data}`);
    this.fake.calls.push("fileSaved");
  }

  override fileLoading(loading: boolean) {
    this.hooks.push(`loading ${loading}`);
    this.fake.calls.push(`fileLoading ${loading}`);
  }
}

describe("AppState.fileSaved", () => {
  test("a save as and a save to the remembered file each call it after the write", async () => {
    const state = new HookAppState(TestContext);
    await saveAppFile(state, true, state.fake.api());
    await saveAppFile(state, false, state.fake.api());

    expect(state.fake.calls).toEqual(["showSaveDialog", "fileSaved", "writeFile", "fileSaved"]);
    expect(state.hooks).toEqual(["saved /files/picture.data", "saved /files/picture.data"]);
  });

  test("app.save_as and app.save reach it through the platform the ops use", async () => {
    const state = new HookAppState(TestContext);
    const ctx = state.ctx as unknown as AnyCtx;
    const platform = (await getPlatformAsync()) as typeof PlatformAPI;
    const fake = state.fake.api();
    vi.spyOn(platform, "showSaveDialog").mockImplementation(fake.showSaveDialog);
    vi.spyOn(platform, "writeFile").mockImplementation(fake.writeFile);
    vi.spyOn(platform, "canWriteFile").mockReturnValue(true);
    try {
      for (const op of ["app.save_as()", "app.save()"]) {
        await state.api.execTool(ctx, op);
        await vi.waitFor(() => expect(state.saveRunning).toBe(false));
      }
    } finally {
      vi.restoreAllMocks();
    }

    expect(state.fake.calls).toEqual(["showSaveDialog", "fileSaved", "writeFile", "fileSaved"]);
  });

  test("a failed write, a dismissed dialog and a refused second save do not call it", async () => {
    const state = new HookAppState(TestContext);
    state.currentFileRef = new FilePath("/files/old.data", "old.data");
    state.fake.failWrite = true;
    await expect(saveAppFile(state, false, state.fake.api())).rejects.toThrow("disk full");

    state.fake.nextSavePath = "cancel";
    expect(await saveAppFile(state, true, state.fake.api())).toBeUndefined();

    let open!: () => void;
    state.fake.saveGate = new Promise((resolve) => (open = resolve));
    const first = saveAppFile(state, true, state.fake.api());
    await expect(saveAppFile(state, true, state.fake.api())).rejects.toThrow(ToolRefusedError);
    open();
    await first;

    expect(state.hooks).toEqual([]);
    expect(state.saveRunning).toBe(false);
  });

  test("a fileSaved that throws makes a written save report a failure", async () => {
    class BrokenHookState extends HookAppState {
      override fileSaved(file: unknown) {
        super.fileSaved(file);
        throw new Error("hook broke");
      }
    }
    const state = new BrokenHookState(TestContext);
    await expect(saveAppFile(state, true, state.fake.api())).rejects.toThrow("hook broke");
    expect(state.fake.written.has("/files/picture.data")).toBe(true);
    expect(state.saveRunning).toBe(false);

    // through app.save_as the error is reported as a failed save
    const platform = (await getPlatformAsync()) as typeof PlatformAPI;
    vi.spyOn(platform, "showSaveDialog").mockImplementation(state.fake.api().showSaveDialog);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await state.api.execTool(state.ctx as unknown as AnyCtx, "app.save_as()");
      await vi.waitFor(() =>
        expect(logged).toHaveBeenCalledWith("Failed to save file: hook broke")
      );
    } finally {
      vi.restoreAllMocks();
    }
  });

  test("a save whose document was replaced while its dialog was open does not call it", async () => {
    const state = new HookAppState(TestContext);
    let open!: () => void;
    state.fake.saveGate = new Promise((resolve) => (open = resolve));

    const saving = saveAppFile(state, true, state.fake.api());
    await vi.waitFor(() => expect(state.fake.calls).toEqual(["showSaveDialog"]));
    state.documentReplaced(new FilePath("/files/opened.data", "opened.data"));
    open();

    expect(await saving).toBe(state.fake.nextSavePath);
    expect(state.fake.written.has("/files/picture.data")).toBe(true);
    expect(state.hooks).toEqual([]);
  });
});

describe("AppState.fileLoading", () => {
  test("an open calls it with true before the read and with false after the load", async () => {
    const state = new HookAppState(TestContext);
    state.fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));

    await openAppFile(state, state.fake.api());

    expect(state.fake.calls).toEqual([
      "showOpenDialog",
      "fileLoading true",
      "readFile",
      "fileLoading false",
    ]);
    expect(state.loads).toHaveLength(1);
  });

  test("app.open reaches it through the platform the op uses", async () => {
    const state = new HookAppState(TestContext);
    state.fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));
    const platform = (await getPlatformAsync()) as typeof PlatformAPI;
    const fake = state.fake.api();
    vi.spyOn(platform, "showOpenDialog").mockImplementation(fake.showOpenDialog);
    vi.spyOn(platform, "readFile").mockImplementation(fake.readFile);
    try {
      await state.api.execTool(state.ctx as unknown as AnyCtx, "app.open()");
      await vi.waitFor(() => expect(state.hooks).toEqual(["loading true", "loading false"]));
    } finally {
      vi.restoreAllMocks();
    }
    expect(state.loads).toHaveLength(1);
  });

  test("a dismissed open dialog calls it not at all", async () => {
    const state = new HookAppState(TestContext);
    state.fake.nextOpenPath = "cancel";

    expect(await openAppFile(state, state.fake.api())).toBeUndefined();
    expect(state.hooks).toEqual([]);
  });

  test("a read that fails and a load that is refused each end with false", async () => {
    const state = new HookAppState(TestContext);
    const api = state.fake.api();
    const failing = { ...api, readFile: () => Promise.reject(new Error("unreadable")) };
    await expect(openAppFile(state, failing as FilePlatform)).rejects.toThrow("unreadable");

    // nothing at the path is no file, and the load refuses it
    await expect(openAppFile(state, api)).rejects.toThrow();

    expect(state.hooks).toEqual(["loading true", "loading false", "loading true", "loading false"]);
  });

  test("a fileLoading(false) that throws replaces the failed read's own error", async () => {
    class BrokenHookState extends HookAppState {
      override fileLoading(loading: boolean) {
        super.fileLoading(loading);
        if (!loading) {
          throw new Error("hook broke");
        }
      }
    }
    const state = new BrokenHookState(TestContext);
    const failing = {
      ...state.fake.api(),
      readFile: () => Promise.reject(new Error("unreadable")),
    };
    await expect(openAppFile(state, failing as FilePlatform)).rejects.toThrow("hook broke");
  });

  test("a fileLoading(true) that throws stops the open before the read", async () => {
    class BrokenHookState extends HookAppState {
      override fileLoading(loading: boolean) {
        super.fileLoading(loading);
        if (loading) {
          throw new Error("hook broke");
        }
      }
    }
    const state = new BrokenHookState(TestContext);
    await expect(openAppFile(state, state.fake.api())).rejects.toThrow("hook broke");
    expect(state.fake.calls).toEqual(["showOpenDialog", "fileLoading true"]);
  });

  test("the base hooks change nothing", () => {
    const state = new FileAppState(TestContext);
    const before = { ...state };
    state.fileSaved(new FilePath("/files/picture.data", "picture.data"));
    state.fileLoading(true);
    state.fileLoading(false);
    expect({ ...state }).toEqual(before);
  });
});

describe("app.undo and app.redo", () => {
  test("each is refused with a reason when there is nothing to step", async () => {
    const state = new TestAppState(TestContext);
    const ctx = state.ctx as unknown as AnyCtx;

    await expect(state.api.execTool(ctx, "app.undo()")).rejects.toThrow(ToolRefusedError);
    await expect(state.api.execTool(ctx, "app.redo()")).rejects.toThrow("Nothing to redo");
  });

  test("a refused step goes to the refusal reporter", async () => {
    const state = new TestAppState(TestContext);
    const ctx = state.ctx as unknown as AnyCtx;
    await state.api.execTool(ctx, "simple_app_test.count()");

    const reported: string[] = [];
    setRefusalReporter((refusal) => reported.push(refusal.reason));
    state.toolstack.undo = () => Promise.reject(new ToolRefusedError("the head is locked"));
    try {
      await state.api.execTool(ctx, "app.undo()");
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      setRefusalReporter(undefined);
    }

    expect(reported).toEqual(["the head is locked"]);
  });

  test("an app's own app.undo is left registered", () => {
    class AppUndo extends ToolOp<PropertySlots, PropertySlots> {
      static tooldef() {
        return { uiname: "Undo", toolpath: "app.undo", inputs: {} };
      }
    }
    const asTool = (cls: unknown) => cls as Parameters<typeof ToolOp.register>[0];

    ToolOp.unregister(asTool(SimpleAppUndoOp));
    ToolOp.register(asTool(AppUndo));
    try {
      registerUndoRedo();
      expect(ToolOp.isRegistered(asTool(SimpleAppUndoOp))).toBe(false);
      expect(ToolOp.isRegistered(asTool(AppUndo))).toBe(true);
    } finally {
      ToolOp.unregister(asTool(AppUndo));
      registerUndoRedo();
    }
    expect(ToolOp.isRegistered(asTool(SimpleAppUndoOp))).toBe(true);
  });

  test("an app.undo in an app registry the api lists is left alone, and resolves", () => {
    class AppUndo extends ToolOp<PropertySlots, PropertySlots> {
      static tooldef() {
        return { uiname: "Undo", toolpath: "app.undo", inputs: {} };
      }
    }
    const state = new TestAppState(TestContext);
    const appRegistry = new ToolRegistry(undefined, "simple_app_test_registry");
    appRegistry.register(AppUndo as unknown as Parameters<ToolRegistry["register"]>[0]);
    state.api.registries = [...state.api.registries, appRegistry];

    ToolOp.unregister(SimpleAppUndoOp);
    try {
      registerUndoRedo(state.api.registries);
      expect(ToolOp.isRegistered(SimpleAppUndoOp)).toBe(false);
      expect(state.api.toolPaths.get("app.undo")?.cls).toBe(AppUndo);
    } finally {
      registerUndoRedo();
    }
  });

  test("they step the toolstack, and are not on it themselves", async () => {
    const state = new TestAppState(TestContext);
    const ctx = state.ctx as unknown as AnyCtx;
    CountOp.count = 0;

    await state.api.execTool(ctx, "simple_app_test.count()");
    expect(CountOp.count).toBe(1);

    await state.api.execTool(ctx, "app.undo()");
    await state.toolstack.idle();
    expect(CountOp.count).toBe(0);
    expect(state.toolstack.cur).toBe(-1);

    await state.api.execTool(ctx, "app.redo()");
    await state.toolstack.idle();
    expect(CountOp.count).toBe(1);
    expect(state.toolstack.length).toBe(1);

    await expect(state.api.execTool(ctx, "app.redo()")).rejects.toThrow("Nothing to redo");
  });
});

describe("file format", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const bytesOf = (text: string) => new TextEncoder().encode(text);

  test("a binary file loads with the JSON flag on", () => {
    const state = new FileAppState(TestContext);
    const binary = state.saveFileSync([], { doScreen: false });

    state.saveFilesInJSON = true;
    expect(() => state.loadFileSync(binary, { doScreen: false, useJSON: true })).not.toThrow();
  });

  test("a JSON file loads with the flag off, as text, as bytes, or as bytes with a BOM", () => {
    const state = new FileAppState(TestContext);
    const text = JSON.stringify(state.saveFileSync([], { doScreen: false, useJSON: true }));

    for (const data of [text, bytesOf(text), bytesOf("\ufeff \n" + text).buffer]) {
      expect(() => state.loadFileSync(data, { doScreen: false, useJSON: false })).not.toThrow();
    }
  });

  test("JSON with white space before it loads, as text or as bytes", () => {
    const state = new FileAppState(TestContext);
    const saved = state.saveFileSync([], { doScreen: false, useJSON: true });
    const text = " \t\r\n" + JSON.stringify(saved);

    for (const data of [text, bytesOf(text), "﻿" + text]) {
      expect(() => state.loadFileSync(data, { doScreen: false })).not.toThrow();
    }
  });

  test("a binary file whose magic starts with a brace loads as binary", () => {
    const state = new FileAppState(TestContext);
    state.fileMagic = "{BRC";
    const binary = state.saveFileSync([], { doScreen: false }) as Uint8Array;

    expect(binary[0]).toBe("{".charCodeAt(0));
    expect(() => state.loadFileSync(binary, { doScreen: false })).not.toThrow();
  });

  test("an empty, a cut-short or a foreign file is refused with a reason", () => {
    const state = new FileAppState(TestContext);
    const binary = state.saveFileSync([], { doScreen: false }) as Uint8Array;
    const load = (data: unknown) => () => state.loadFileSync(data, { doScreen: false });

    expect(load(new Uint8Array(0))).toThrow("the file is empty");
    expect(load(binary.slice(0, 12))).toThrow("the file ends early");
    expect(load(bytesOf("GIF89a, not a saved file"))).toThrow("not one this app saved");
    expect(load("{ not json")).toThrow("not valid JSON");
  });

  test("open hands a JSON file on as text, and a binary file as bytes", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    const json = JSON.stringify(state.saveFileSync([], { doScreen: false, useJSON: true }));
    fake.files.set("/files/opened.data", bytesOf(json).buffer);

    await openAppFile(state, fake.api());
    expect(state.loads[0]).toBe(json);

    const binary = state.saveFileSync([], { doScreen: false });
    fake.files.set("/files/opened.data", binary);
    await openAppFile(state, fake.api());
    expect(state.loads[1]).toBe(binary);
  });

  test("open reads bytes, so a binary file opens with the JSON flag on", async () => {
    const state = new FileAppState(TestContext);
    const fake = new FakePlatform();
    fake.files.set("/files/opened.data", state.saveFileSync([], { doScreen: false }));
    const mimes: (string | undefined)[] = [];
    const api = fake.api();
    const read = api.readFile;
    api.readFile = (path, mime) => {
      mimes.push(mime);
      return read(path, mime);
    };

    state.saveFilesInJSON = true;
    await openAppFile(state, api);

    expect(state.loads).toHaveLength(1);
    expect(mimes).toEqual(["application/x-octet-stream"]);
  });
});

describe("saveFilesInJSON", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("flags that disagree at start log a warning naming both", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const state = new TestAppState(TestContext);
    const args = new StartArgs();
    args.saveFilesInJSON = true;

    state.linkStartArgs(args);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("start arguments");
  });

  test("flags that agree at start log nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const state = new TestAppState(TestContext);

    state.linkStartArgs(new StartArgs());

    expect(warn).not.toHaveBeenCalled();
  });

  test("either flag turns it on, and after start both names read and write one flag", () => {
    const state = new TestAppState(TestContext);
    const args = new StartArgs();
    args.saveFilesInJSON = true;

    state.linkStartArgs(args);
    expect(state.saveFilesInJSON).toBe(true);

    state.saveFilesInJSON = false;
    expect(args.saveFilesInJSON).toBe(false);
    args.saveFilesInJSON = true;
    expect(state.saveFilesInJSON).toBe(true);
  });

  test("an app that set it before start keeps it when the start argument is off", () => {
    const state = new TestAppState(TestContext);
    state.saveFilesInJSON = true;

    state.linkStartArgs(new StartArgs());
    expect(state.saveFilesInJSON).toBe(true);
  });
});
