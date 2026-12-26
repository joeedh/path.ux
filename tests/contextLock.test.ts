import { describe, expect, test } from "vitest";
import { toLockedImpl, type ILockableCtx } from "../scripts/path-controller/controller/contextNew";
import { ToolOp } from "../scripts/path-controller/toolsys/toolop";
import { ToolStack } from "../scripts/path-controller/toolsys/toolstack";

class Doc {
  names: string[] = [];
}

/** What the saver below stores in place of the document. */
class DocRef {}

interface AppState {
  doc: Doc;
  mode: string;
}

/** A context with no `saveProperty`, whose `mode` has hooks of its own. */
class PlainCtx implements ILockableCtx {
  state: AppState;
  api = {};
  screen = {};
  toolstack: unknown = undefined;
  toLocked = toLockedImpl;

  constructor(state: AppState) {
    this.state = state;
  }

  get doc() {
    return this.state.doc;
  }

  get mode() {
    return this.state.mode;
  }
  mode_save() {
    return `saved ${this.state.mode}`;
  }
  mode_load(_ctx: unknown, data: string) {
    return data;
  }

  docSize() {
    return this.doc.names.length;
  }
}

class AppCtx extends PlainCtx {
  /** The keys the saver was given. */
  savedKeys: string[] = [];

  saveProperty = (ctx: AppCtx, key: string | number | symbol, value: unknown) => {
    ctx.savedKeys.push(String(key));
    return value instanceof Doc ? new DocRef() : value;
  };
  loadProperty = (ctx: AppCtx, _key: string | number | symbol, data: unknown) =>
    data instanceof DocRef ? ctx.state.doc : data;
}

const newState = (): AppState => ({ doc: new Doc(), mode: "draw" });

describe("a locked context", () => {
  test("loads each property through the app's saveProperty and loadProperty", () => {
    const state = newState();
    const locked = new AppCtx(state).toLocked();
    state.doc = new Doc();
    expect(locked.doc).toBe(state.doc);
  });

  test("keeps the values it was locked with when the app has no saveProperty", () => {
    const state = newState();
    const before = state.doc;
    const locked = new PlainCtx(state).toLocked();
    state.doc = new Doc();
    expect(locked.doc).toBe(before);
  });

  test("prefers a property's own hooks to saveProperty", () => {
    const state = newState();
    const ctx = new AppCtx(state);
    const locked = ctx.toLocked();
    state.mode = "erase";
    expect(locked.mode).toBe("saved draw");
    expect(ctx.savedKeys).not.toContain("mode");
  });

  test("keeps the class and the methods of the context", () => {
    const state = newState();
    const ctx = new AppCtx(state);
    const locked = ctx.toLocked();
    expect(locked).toBeInstanceOf(AppCtx);
    expect(ctx.savedKeys).not.toContain("docSize");
    expect(ctx.savedKeys).not.toContain("__proto__");

    state.doc = new Doc();
    state.doc.names.push("a");
    expect(locked.docSize()).toBe(1);
  });

  test("can be locked again", () => {
    const state = newState();
    const ctx = new AppCtx(state);
    const locked = ctx.toLocked().toLocked();
    state.doc = new Doc();
    expect(locked).toBeInstanceOf(AppCtx);
    expect(locked.doc).toBe(state.doc);
    expect(ctx.savedKeys.filter((key) => key.startsWith("$$"))).toEqual([]);
  });

  test("refuses a write to a saved property", () => {
    const locked = new AppCtx(newState()).toLocked();
    expect(() => {
      (locked as { doc: Doc }).doc = new Doc();
    }).toThrow("cannot set property doc in locked context");
  });
});

/** Undoes by putting back a copy of the whole document, as an app's file snapshot does. */
class AddNameOp extends ToolOp {
  private before: string[] = [];

  static tooldef() {
    return { toolpath: "test.add_name", uiname: "Add Name", inputs: {}, outputs: {} };
  }

  undoPre(ctx: unknown) {
    this.before = [...(ctx as AppCtx).doc.names];
  }
  exec(ctx: unknown) {
    (ctx as AppCtx).doc.names.push("added");
  }
  undo(ctx: unknown) {
    const doc = new Doc();
    doc.names = [...this.before];
    (ctx as AppCtx).state.doc = doc;
  }
}

test("a redo writes to the document that the undo put in place", async () => {
  const state = newState();
  const ctx = new AppCtx(state);
  const stack = new ToolStack();
  await stack.execTool(ctx as never, new AddNameOp());
  await stack.undo();
  expect(state.doc.names).toEqual([]);
  await stack.redo();
  expect(state.doc.names).toEqual(["added"]);
});
