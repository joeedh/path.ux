import { afterEach, describe, expect, test, vi } from "vitest";
import { FirstEditor, SecondEditor, layoutOf, startApp } from "./app";
import cconst from "../../scripts/config/const";
import { areaclasses } from "../../scripts/screen/area_base";
import { EmptyStruct, FileFull } from "../../scripts/simple/file";
import { Editor } from "../../scripts/simple/editor";
import * as nstructjs from "../../scripts/path-controller/util/nstructjs";
import type { AppState } from "../../scripts/simple/app";
import { decodeScreenSlot } from "../../scripts/simple/screen_slots";
import type { Screen } from "../../scripts/screen/FrameManager";

// A file holds a desktop layout and a touch layout. Loading takes the running shell's; saving
// writes the running shell's and carries the other one through as it was read. Vitest resolves
// cconst.mobile "auto" to the desktop, so a touch shell sets it to true

/** An editor only the touch shell registers. */
class TouchOnlyEditor extends Editor {
  static define() {
    return { tagname: "fixed-layout-touch-x", areaname: "fixed_layout_touch", uiname: "Touch" };
  }
}
Editor.register(TouchOnlyEditor);

/**
 * A desktop-only editor whose UI data says whether it was built: a live one writes "built",
 * and one decoded and saved again without being built writes "".
 */
class DesktopOnlyEditor extends Editor {
  static define() {
    return { tagname: "fixed-layout-desktop-x", areaname: "fixed_layout_desktop", uiname: "Desk" };
  }

  uiState = "";
  /** How many have been constructed, so a test can tell whether a layout was built. */
  static built = 0;

  constructor() {
    super();
    DesktopOnlyEditor.built++;
  }

  override init() {
    super.init();
    this.uiState = "built";
  }

  override _getSavedUIData() {
    return this.uiState;
  }
}
Editor.register(DesktopOnlyEditor);

/** Runs `body` with `DesktopOnlyEditor` unknown to the area registry and to nstructjs. */
function withoutDesktopEditor(body: () => void) {
  const name = DesktopOnlyEditor.define().areaname;
  const held = areaclasses[name];
  delete areaclasses[name];
  nstructjs.unregister(DesktopOnlyEditor);
  try {
    body();
  } finally {
    areaclasses[name] = held;
    nstructjs.register(DesktopOnlyEditor);
  }
}

/** The file's two slots, read without touching the screen. */
function slotsOf(state: AppState, data: unknown) {
  const file = state.loadFileSync(data, { doScreen: false, resetOnLoad: false }) as FileFull;
  return { desktop: file.desktopScreen, mobile: file.mobileScreen };
}

/** A touch-shell file whose one area holds an editor the desktop does not register. */
function touchFile(json = false): unknown {
  cconst.mobile = true;
  const state = startApp(false);
  state.screen!.sareas[0].switchEditor(TouchOnlyEditor, { deleteExisting: true });
  const data = state.saveFileSync([], { useJSON: json });
  cconst.mobile = "auto";
  document.body.innerHTML = "";
  return data;
}

/** Saves `state` as a file from before the slots: its screen in `screen`, no slot fields. */
function oldFile(state: AppState, json: boolean, objects: unknown[] = []): unknown {
  const current = FileFull.STRUCT;
  nstructjs.unregister(FileFull);
  FileFull.STRUCT = current.replace(
    /\s*desktopScreen\s*:\s*string;\s*mobileScreen\s*:\s*string;/,
    ""
  );
  nstructjs.register(FileFull);
  try {
    const file = new FileFull([0, 0, 1], state.fileMagic);
    expect(file.schema).not.toContain("desktopScreen");
    file.screen = state.screen;
    file.objects = objects;

    if (json) {
      return nstructjs.writeJSON(file);
    }
    const writer = new nstructjs.BinWriter();
    nstructjs.writeObject(writer, file);
    return writer.toBytes();
  } finally {
    nstructjs.unregister(FileFull);
    FileFull.STRUCT = current;
    nstructjs.register(FileFull);
  }
}

/** Runs `body` with `TouchOnlyEditor` unknown to the area registry and to nstructjs. */
function withoutTouchEditor(body: () => void) {
  const name = TouchOnlyEditor.define().areaname;
  delete areaclasses[name];
  nstructjs.unregister(TouchOnlyEditor);
  try {
    body();
  } finally {
    areaclasses[name] = TouchOnlyEditor as unknown as (typeof areaclasses)[string];
    nstructjs.register(TouchOnlyEditor);
  }
}

describe("an old file in the touch shell", () => {
  for (const json of [false, true]) {
    const format = json ? "JSON" : "binary";

    test(`an old ${format} file keeps its desktop editors and UI data through a touch save`, () => {
      const old = startApp(false);
      old.screen!.sareas[0].switchEditor(DesktopOnlyEditor, { deleteExisting: true });
      old.screen!.completeUpdate();
      const data = oldFile(old, json);
      document.body.innerHTML = "";

      cconst.mobile = true;
      let saved: unknown;
      withoutDesktopEditor(() => {
        const touch = startApp(false);
        touch.loadFileSync(data, {});
        saved = touch.saveFileSync([], {});
      });
      document.body.innerHTML = "";

      cconst.mobile = false;
      const desktop = startApp(false);
      const slot = slotsOf(desktop, saved).desktop;
      const screen = decodeScreenSlot(slot) as Screen;
      const area = screen.sareas[0].area as unknown as DesktopOnlyEditor & {
        saved_uidata?: string;
      };
      expect(area).toBeInstanceOf(DesktopOnlyEditor);
      expect(area.saved_uidata).toBe("built");
    });
  }
});

/** A document object an old file carries, with a marker to look for in a slot. */
class SlotPayload {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
    screenSlots.SlotPayload {
      text : string;
    }`
  );

  text = "document-payload-marker";
  /** How many times one has been read. */
  static loads = 0;

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
    SlotPayload.loads++;
  }
}

describe("an old file's document in the touch shell", () => {
  for (const json of [false, true]) {
    const format = json ? "JSON" : "binary";

    test(`the desktop slot a touch save keeps from an old ${format} file holds no document`, () => {
      const old = startApp(false);
      old.screen!.sareas[0].switchEditor(SecondEditor, { deleteExisting: true });
      const data = oldFile(old, json, [new SlotPayload()]);
      document.body.innerHTML = "";

      cconst.mobile = true;
      const touch = startApp(false);
      touch.loadFileSync(data, {});
      const slot = slotsOf(touch, touch.saveFileSync([], {})).desktop;
      const record = JSON.parse(slot) as { data: unknown };
      const carried = json ? JSON.stringify(record.data) : atob(record.data as string);
      expect(carried).not.toContain("document-payload-marker");
      expect(carried).not.toContain("objects");
      document.body.innerHTML = "";

      cconst.mobile = false;
      const screen = decodeScreenSlot(slot) as Screen;
      expect(screen.sareas[0].area).toBeInstanceOf(SecondEditor);
    });
  }
});

/** Spies on console.warn for one test, and returns the messages it heard. */
function warnings() {
  const heard: string[] = [];
  vi.spyOn(console, "warn").mockImplementation((msg: unknown) => {
    heard.push(String(msg));
  });
  return heard;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("an old file read in the touch shell", () => {
  /** An old file whose one area holds `DesktopOnlyEditor`, with one document object. */
  function oldDesktopFile(json: boolean) {
    const old = startApp(false);
    old.screen!.sareas[0].switchEditor(DesktopOnlyEditor, { deleteExisting: true });
    old.screen!.completeUpdate();
    const data = oldFile(old, json, [new SlotPayload()]);
    document.body.innerHTML = "";
    return data;
  }

  for (const json of [false, true]) {
    const format = json ? "JSON" : "binary";

    test(`reads each object of an old ${format} file once, and never builds its desktop layout`, () => {
      const data = oldDesktopFile(json);
      cconst.mobile = true;
      const touch = startApp(false);

      SlotPayload.loads = 0;
      DesktopOnlyEditor.built = 0;
      touch.loadFileSync(data, { doScreen: false, resetOnLoad: false });
      expect(SlotPayload.loads).toBe(1);
      touch.loadFileSync(data, {});
      expect(SlotPayload.loads).toBe(2);
      expect(DesktopOnlyEditor.built).toBe(0);
      expect(touch.otherScreen).not.toBe("");
    });

    test(`opens an old ${format} file whose desktop editor the touch build lacks`, () => {
      const data = oldDesktopFile(json);
      cconst.mobile = true;
      withoutDesktopEditor(() => {
        const touch = startApp(false);
        touch.loadFileSync(data, {});
        expect(touch.screen!.sareas[0].area).toBeInstanceOf(FirstEditor);
        expect(touch.otherScreen).not.toBe("");
      });
    });
  }

  test("cuts an old binary file's layout where it ends, not at trailing zero bytes", () => {
    const data = oldDesktopFile(false) as Uint8Array;
    const padded = new Uint8Array(data.length + 64);
    padded.set(data);

    cconst.mobile = true;
    const touch = startApp(false);
    touch.loadFileSync(data, {});
    const plain = touch.otherScreen;
    touch.loadFileSync(padded, {});
    expect(touch.otherScreen).toBe(plain);
  });

  test("drops an old binary file's broken layout with a warning, and opens the file", () => {
    const data = oldDesktopFile(false) as Uint8Array;
    cconst.mobile = true;
    const touch = startApp(false);
    touch.loadFileSync(data, {});
    const record = JSON.parse(touch.otherScreen) as { data: string };
    const screenAt = data.length - atob(record.data).length;

    // the screen's struct id, which names no struct
    const broken = data.slice();
    new DataView(broken.buffer).setInt32(screenAt, 0x7ffffff0, true);
    const heard = warnings();
    SlotPayload.loads = 0;
    touch.loadFileSync(broken, {});
    expect(SlotPayload.loads).toBe(1);
    expect(heard.join("\n")).toMatch(/desktop layout could not be read/);
    expect(touch.otherScreen).toBe("");
  });

  test("refuses an old binary file cut short in its layout as cut short", () => {
    const data = oldDesktopFile(false) as Uint8Array;
    cconst.mobile = true;
    const touch = startApp(false);
    touch.otherScreen = "held";
    const cut = data.slice(0, data.length - 4);
    expect(() => touch.loadFileSync(cut, { doScreen: false, resetOnLoad: false })).toThrow(
      /cut short/
    );
    expect(() => touch.loadFileSync(cut, {})).toThrow(/cut short/);
    expect(touch.otherScreen).toBe("held");
  });
});

describe("a damaged layout", () => {
  /** A JSON save whose slot for `shell` is edited by `damage`. */
  function damaged(
    state: AppState,
    damage: (slot: Record<string, unknown>) => void,
    shell = cconst.mobile === true ? "touch" : "desktop"
  ) {
    const file = state.saveFileSync([], { useJSON: true }) as Record<string, unknown>;
    const key = shell === "touch" ? "mobileScreen" : "desktopScreen";
    const slot = JSON.parse(file[key] as string) as Record<string, unknown>;
    damage(slot);
    file[key] = JSON.stringify(slot);
    return file;
  }

  for (const shell of ["desktop", "touch"] as const) {
    test(`a hand-edited ${shell} slot opens the file with the current layout, and warns`, () => {
      cconst.mobile = shell === "touch";
      const state = startApp(false);
      const file = damaged(state, (slot) => {
        slot.data = { screen: { sareas: "not a list" } };
      });
      const heard = warnings();

      state.otherScreen = "held";
      const screen = state.screen;
      state.loadFileSync(file, { doScreen: false, resetOnLoad: false });
      expect(heard).toEqual([]);
      state.loadFileSync(file, {});
      expect(heard.join("\n")).toMatch(new RegExp(`${shell} layout could not be read`));
      expect(state.screen).toBe(screen);
      expect(state.otherScreen).toBe("");
    });
  }

  test("a binary slot cut short opens the file with the current layout, and warns", () => {
    cconst.mobile = true;
    const state = startApp(false);
    const binary = slotsOf(state, state.saveFileSync([], {})).mobile;
    const data = (JSON.parse(binary) as { data: string }).data;
    const file = damaged(state, (slot) => {
      slot.json = false;
      slot.data = data.slice(0, Math.floor(data.length / 8) * 4);
    });
    const heard = warnings();

    const screen = state.screen;
    state.loadFileSync(file, {});
    expect(heard.join("\n")).toMatch(/touch layout could not be read/);
    expect(state.screen).toBe(screen);
  });

  test("a file cut short is refused as cut short, by a check load and a load, changing nothing", () => {
    const state = startApp(false);
    const bytes = state.saveFileSync([], {}) as Uint8Array;
    const cut = bytes.slice(0, Math.floor(bytes.length / 2));

    state.otherScreen = "held";
    const screen = state.screen;
    expect(() => state.loadFileSync(cut, { doScreen: false, resetOnLoad: false })).toThrow(
      /cut short/
    );
    expect(() => state.loadFileSync(cut, {})).toThrow(/cut short/);
    expect(state.otherScreen).toBe("held");
    expect(state.screen).toBe(screen);
  });

  test("a hand-edited slot of the other shell is dropped with a warning, and the file opens", () => {
    const state = startApp(false);
    state.loadFileSync(touchFile(true), {});
    const file = damaged(
      state,
      (slot) => {
        slot.data = { screen: { sareas: "not a list" } };
      },
      "touch"
    );
    const heard = warnings();

    state.loadFileSync(file, {});
    expect(heard.join("\n")).toMatch(/touch layout .*dropped/);
    expect(state.otherScreen).toBe("");
    expect(state.screen!.sareas[0].area).toBeInstanceOf(FirstEditor);
  });
});

describe("the screen slots", () => {
  test("a desktop save fills the desktop slot and gains no touch layout", () => {
    const state = startApp(false);
    const slots = slotsOf(state, state.saveFileSync([], {}));
    expect(slots.desktop).not.toBe("");
    expect(slots.mobile).toBe("");
  });

  test("a desktop save keeps a touch layout it was opened with, byte for byte", () => {
    const original = touchFile();
    withoutTouchEditor(() => {
      const state = startApp(false);
      const before = layoutOf(state.screen!);
      state.loadFileSync(original, {});

      // the file had no desktop layout, so the current one stays
      expect(layoutOf(state.screen!)).toEqual(before);
      expect(state.screen!.sareas[0].area).toBeInstanceOf(FirstEditor);

      const saved = state.saveFileSync([], {});
      expect(slotsOf(state, saved).mobile).toBe(slotsOf(state, original).mobile);
      expect(slotsOf(state, saved).desktop).not.toBe("");
    });
  });

  test("a touch save keeps a desktop layout it was opened with, and gains none", () => {
    const desktop = startApp(false);
    desktop.screen!.sareas[0].switchEditor(SecondEditor, { deleteExisting: true });
    const original = desktop.saveFileSync([], {});
    document.body.innerHTML = "";

    cconst.mobile = true;
    const state = startApp(false);
    state.loadFileSync(original, {});
    expect(state.screen!.sareas[0].area).toBeInstanceOf(FirstEditor);

    const saved = state.saveFileSync([], {});
    expect(slotsOf(state, saved).desktop).toBe(slotsOf(state, original).desktop);
    expect(slotsOf(state, saved).mobile).not.toBe("");
    expect(slotsOf(state, original).mobile).toBe("");
  });

  test("a desktop file opened in the touch shell keeps the touch shell's current layout", () => {
    const desktop = startApp(false);
    desktop.screen!.sareas[0].switchEditor(SecondEditor, { deleteExisting: true });
    const original = desktop.saveFileSync([], {});
    document.body.innerHTML = "";

    cconst.mobile = true;
    const state = startApp(false);
    const screen = state.screen;
    state.loadFileSync(original, {});
    expect(state.screen).toBe(screen);
  });

  test("a binary file saved as JSON keeps the carried slot", () => {
    const original = touchFile();
    const state = startApp(false);
    state.loadFileSync(original, {});

    const json = state.saveFileSync([], { useJSON: true });
    expect(typeof json).toBe("object");
    expect(slotsOf(state, json).mobile).toBe(slotsOf(state, original).mobile);
  });

  test("a carried JSON slot still loads in its own shell", () => {
    const original = touchFile(true);
    const state = startApp(false);
    state.loadFileSync(original, {});
    const binary = state.saveFileSync([], {});
    document.body.innerHTML = "";

    cconst.mobile = true;
    const touch = startApp(false);
    touch.loadFileSync(binary, {});
    expect(touch.screen!.sareas[0].area).toBeInstanceOf(TouchOnlyEditor);
  });

  test("New then Save writes the other slot empty", () => {
    const state = startApp(false);
    state.loadFileSync(touchFile(), {});
    expect(state.otherScreen).not.toBe("");

    state.createNewFile();
    expect(slotsOf(state, state.saveFileSync([], {})).mobile).toBe("");
  });

  test("a save without the screen writes both slots empty, and its load keeps the screen", () => {
    const state = startApp(false);
    state.loadFileSync(touchFile(), {});
    const held = state.otherScreen;

    const data = state.saveFileSync([], { doScreen: false });
    expect(slotsOf(state, data)).toEqual({ desktop: "", mobile: "" });
    // a read without the screen neither sets nor clears the held slot
    expect(state.otherScreen).toBe(held);

    const screen = state.screen;
    state.loadFileSync(data, {});
    expect(state.screen).toBe(screen);
    expect(state.screen).not.toBeInstanceOf(EmptyStruct);
  });

  for (const json of [false, true]) {
    const format = json ? "JSON" : "binary";

    test(`an old ${format} file loads its screen as the desktop layout`, () => {
      const old = startApp(false);
      old.screen!.sareas[0].switchEditor(SecondEditor, { deleteExisting: true });
      const data = oldFile(old, json);
      document.body.innerHTML = "";

      const state = startApp(false);
      state.loadFileSync(data, {});
      expect(state.screen!.sareas[0].area).toBeInstanceOf(SecondEditor);
      expect(state.otherScreen).toBe("");
    });

    test(`an old ${format} file opened in the touch shell keeps its screen for the desktop`, () => {
      const old = startApp(false);
      old.screen!.sareas[0].switchEditor(SecondEditor, { deleteExisting: true });
      const data = oldFile(old, json);
      document.body.innerHTML = "";

      cconst.mobile = true;
      const touch = startApp(false);
      touch.loadFileSync(data, {});
      expect(touch.screen!.sareas[0].area).toBeInstanceOf(FirstEditor);
      const saved = touch.saveFileSync([], {});
      document.body.innerHTML = "";

      cconst.mobile = false;
      const desktop = startApp(false);
      desktop.loadFileSync(saved, {});
      expect(desktop.screen!.sareas[0].area).toBeInstanceOf(SecondEditor);
    });
  }
});
