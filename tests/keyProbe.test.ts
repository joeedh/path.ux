import { afterEach, describe, expect, test, vi } from "vitest";

import { Screen } from "../scripts/screen/FrameManager";
import { setKeyDispatchProbe, type KeyDispatch } from "../scripts/screen/key_probe";
import { pushModalLight, popModalLight } from "../scripts/path-controller/util/simple_events";

// What the screen reports to the key probe for each way a key press goes, and that with no probe
// set it does what it did before the probe existed

// whether the pointer is over a text box, as the screen's check reports it
const textbox = vi.hoisted(() => ({ over: false }));
vi.mock("../scripts/widgets/ui_textbox", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  checkForTextBox: () => textbox.over,
}));

afterEach(() => {
  setKeyDispatchProbe(undefined);
  textbox.over = false;
});

/** A keymap that takes the keys it is told to. */
function keymapTaking(...keys: string[]) {
  return { handle: (_ctx: unknown, e: KeyboardEvent) => keys.includes(e.key) };
}

/** A screen with one active area, whose own handler prevents the keys it is told to. */
function fakeScreen(options: { areaKeys?: string[]; screenKeys?: string[]; prevents?: string[] }) {
  const seen: string[] = [];
  const areaKeymap = keymapTaking(...(options.areaKeys ?? []));
  const area = {
    ctx            : {},
    push_ctx_active: () => {},
    pop_ctx_active : () => {},
    getKeyMaps     : () => [areaKeymap],
  };
  const sarea = {
    area,
    on_keydown: (e: KeyboardEvent) => {
      seen.push(`area ${e.key}`);
      if (options.prevents?.includes(e.key)) {
        e.preventDefault();
      }
      return `handled ${e.key}`;
    },
  };
  const screenKeymap = keymapTaking(...(options.screenKeys ?? []));
  const sareas = Object.assign([sarea], { active: sarea });
  const screen = {
    mpos    : [0, 0],
    keysDown: new Map(),
    sareas,
    keymap        : screenKeymap,
    ctx           : {},
    testAllKeyMaps: false,
    execKeyMap(e: KeyboardEvent) {
      return Screen.prototype.execKeyMap.call(screen as unknown as Screen, e);
    },
  };
  const down = (key: string) => {
    const e = new KeyboardEvent("keydown", { key, cancelable: true });
    return Screen.prototype.on_keydown.call(screen as unknown as Screen, e);
  };
  return { seen, down, area, areaKeymap, screenKeymap };
}

function probing() {
  const reports: KeyDispatch[] = [];
  setKeyDispatchProbe((dispatch) => reports.push(dispatch));
  return reports;
}

describe("the key probe", () => {
  test("a keymap of the active area, and the screen's own keymap", () => {
    const { down, area, areaKeymap, screenKeymap } = fakeScreen({
      areaKeys  : ["a"],
      screenKeys: ["s"],
    });
    const reports = probing();
    down("a");
    down("s");
    expect(reports).toEqual([
      { kind: "keymap", keymap: areaKeymap, area },
      { kind: "keymap", keymap: screenKeymap },
    ]);
  });

  test("the area's own handler, which says whether it prevented the key", () => {
    const { down, seen } = fakeScreen({ prevents: ["p"] });
    const reports = probing();
    down("p");
    down("q");
    expect(seen).toEqual(["area p", "area q"]);
    expect(reports.map((r) => r.kind === "handler" && r.prevented)).toEqual([true, false]);
  });

  test("a text box under the pointer, and a modal that holds the keys", () => {
    const { down, seen } = fakeScreen({ areaKeys: ["a"] });
    const reports = probing();
    textbox.over = true;
    down("a");
    textbox.over = false;
    const modal = pushModalLight({});
    try {
      down("a");
    } finally {
      popModalLight(modal);
    }
    expect(reports).toEqual([{ kind: "text" }, { kind: "modal" }]);
    expect(seen).toEqual([]);
  });

  test("with no probe set, the screen calls and answers as it did before", () => {
    const { down, seen } = fakeScreen({ areaKeys: ["a"], prevents: ["p"] });
    expect(down("a")).toBeUndefined();
    expect(down("p")).toBe("handled p");
    expect(down("q")).toBe("handled q");
    expect(seen).toEqual(["area p", "area q"]);
  });
});
