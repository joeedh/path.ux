import { beforeAll, describe, expect, test } from "vitest";
import { AppState } from "../scripts/simple/app";
import { register } from "../scripts/simple/app_ops";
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

beforeAll(() => {
  register();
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
