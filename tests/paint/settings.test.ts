import { describe, expect, test, vi } from "vitest";
import { PropFlags, type ContextLike } from "path.ux";

import { _setModalAreaClass } from "../../scripts/path-controller/util/simple_events";
import { PaintAppState } from "../../paint/core/appstate";
import {
  HELP_USES_KNOWN,
  MAX_PINS,
  SETTINGS_KEY,
  storeOrNone,
  UserSettings,
  type SettingsStore,
} from "../../paint/core/settings";

// The user's settings: off by default, kept in the store they are given, and no undo step (F19)

_setModalAreaClass({ lock() {}, unlock() {} });

/** A store backed by a map, which counts its writes. */
function memoryStore(initial?: string) {
  const items = new Map<string, string>();
  if (initial !== undefined) {
    items.set(SETTINGS_KEY, initial);
  }
  const store = {
    writes: 0,
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem(key: string, value: string) {
      store.writes++;
      items.set(key, value);
    },
  };
  return store;
}

describe("UserSettings", () => {
  test("is off by default, with a store and without one", () => {
    expect(new UserSettings().brushUndo).toBe(false);
    expect(new UserSettings(memoryStore()).brushUndo).toBe(false);
  });

  test("a change is written to the store, and a new instance reads it back", () => {
    const store = memoryStore();
    const settings = new UserSettings(store);
    settings.brushUndo = true;
    expect(JSON.parse(store.items.get(SETTINGS_KEY)!)).toEqual({ brushUndo: true });
    expect(new UserSettings(store).brushUndo).toBe(true);

    settings.brushUndo = false;
    expect(new UserSettings(store).brushUndo).toBe(false);
  });

  test("setting the value it already has writes nothing", () => {
    const store = memoryStore();
    const settings = new UserSettings(store);
    settings.brushUndo = false;
    expect(store.writes).toBe(0);
  });

  test("anything that is not an object with a boolean brushUndo gives the default", () => {
    const bad = ["", "not json", "null", "true", "[true]", '"on"', "{}", '{"brushUndo":"yes"}'];
    for (const text of bad) {
      expect(new UserSettings(memoryStore(text)).brushUndo, text).toBe(false);
    }
    expect(new UserSettings(memoryStore('{"brushUndo":true,"x":1}')).brushUndo).toBe(true);
  });

  test("a store that throws keeps the setting in memory", () => {
    const store: SettingsStore = {
      getItem() {
        throw new Error("refused");
      },
      setItem() {
        throw new Error("full");
      },
    };
    const settings = new UserSettings(store);
    expect(settings.brushUndo).toBe(false);
    settings.brushUndo = true;
    expect(settings.brushUndo).toBe(true);
  });
});

describe("pinned commands", () => {
  test("a pin is stored in order, read back, and taken off", () => {
    const store = memoryStore();
    const settings = new UserSettings(store);
    expect(settings.togglePin("view.fit()")).toBe(true);
    expect(settings.togglePin("paint.export_png()")).toBe(true);
    expect(new UserSettings(store).pinnedCommands).toEqual(["view.fit()", "paint.export_png()"]);
    expect(settings.togglePin("view.fit()")).toBe(true);
    expect(new UserSettings(store).pinnedCommands).toEqual(["paint.export_png()"]);
  });

  test("a pin past the limit changes nothing, and taking one off makes room", () => {
    const settings = new UserSettings(memoryStore());
    for (let i = 0; i < MAX_PINS; i++) {
      expect(settings.togglePin(`a.tool${i}()`)).toBe(true);
    }
    expect(settings.togglePin("one.more()")).toBe(false);
    expect(settings.pinnedCommands).toHaveLength(MAX_PINS);
    settings.togglePin("a.tool0()");
    expect(settings.togglePin("one.more()")).toBe(true);
  });

  test("stored pins that are no strings, or that repeat, are dropped", () => {
    const stored = JSON.stringify({ pinnedCommands: ["view.fit()", 3, "view.fit()", null] });
    expect(new UserSettings(memoryStore(stored)).pinnedCommands).toEqual(["view.fit()"]);
    expect(new UserSettings(memoryStore('{"pinnedCommands":"all"}')).pinnedCommands).toEqual([]);
  });
});

describe("the uses of the help picker", () => {
  test("are counted up to the number at which the guide stops, and kept", () => {
    const store = memoryStore();
    const settings = new UserSettings(store);
    expect(settings.helpUses).toBe(0);
    for (let i = 1; i <= HELP_USES_KNOWN + 1; i++) {
      settings.countHelpUse();
      expect(settings.helpUses).toBe(Math.min(i, HELP_USES_KNOWN));
    }
    expect(new UserSettings(store).helpUses).toBe(HELP_USES_KNOWN);
  });

  test("stored as no whole number, or out of range, are read as near as they can be", () => {
    const read = (helpUses: unknown) =>
      new UserSettings(memoryStore(JSON.stringify({ helpUses }))).helpUses;
    expect(["2", 1.5, null, -4, 99].map(read)).toEqual([0, 0, 0, 0, HELP_USES_KNOWN]);
  });
});

describe("settings.brushUndo on the app state", () => {
  test("a state built with no store keeps the setting in memory and leaves localStorage alone", () => {
    localStorage.removeItem(SETTINGS_KEY);
    const state = new PaintAppState();
    state.settings.brushUndo = true;
    expect(localStorage.getItem(SETTINGS_KEY)).toBeNull();
    expect(new PaintAppState().settings.brushUndo).toBe(false);
  });

  test("the datapath writes the setting and the store, with no undo step", async () => {
    const store = memoryStore();
    const state = new PaintAppState(store);
    const ctx = state.ctx as unknown as ContextLike;

    const resolved = state.api.resolvePath(ctx, "settings.brushUndo");
    expect((resolved?.prop?.flag ?? 0) & PropFlags.NO_UNDO).toBeTruthy();

    state.api.setValue(ctx, "settings.brushUndo", true);
    expect(state.api.getValue(ctx, "settings.brushUndo")).toBe(true);
    expect(state.settings.brushUndo).toBe(true);
    expect(new UserSettings(store).brushUndo).toBe(true);
    expect(state.toolstack.length).toBe(0);
  });
});

describe("storeOrNone", () => {
  test("gives the store when it can be read", () => {
    const store: SettingsStore = { getItem: () => null, setItem: () => {} };
    expect(storeOrNone(() => store)).toBe(store);
  });

  test("gives none, with a warning, when reading it throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const none = storeOrNone(() => {
      throw new DOMException("Access is denied", "SecurityError");
    });
    expect(none).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    // the app then starts with the setting in memory alone
    expect(new PaintAppState(none).settings.brushUndo).toBe(false);
  });
});
