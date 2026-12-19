import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import cconst from "../scripts/config/const";
import { UIBase } from "../scripts/core/ui_base";
import { makePopup } from "../scripts/screen/FrameManager_popup";
import { pushBackEntry } from "../scripts/screen/back_stack";
import type { Screen } from "../scripts/screen/FrameManager";
import "../scripts/core/ui_containers";

// The back stack over a history of its own: happy-dom's does not travel. Like a browser's, it moves
// after the call returns and reports the move with popstate

let states: unknown[];
let at: number;
/** Whether the page was left, by a Back from its first entry. */
let left: boolean;

const go = (by: number) => {
  setTimeout(() => {
    if (at + by < 0) {
      left = true;
      return;
    }
    at += by;
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
};

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

/** Presses Back, once everything before it has settled. */
async function back(by = 1) {
  await settle();
  go(-by);
  await settle();
}

const open: (() => void)[] = [];
const push = (close: () => void) => {
  const release = pushBackEntry(close);
  open.push(release);
  return release;
};

beforeEach(() => {
  states = [{ mine: 1 }];
  at = 0;
  left = false;
  cconst.backCloses = true;
  vi.stubGlobal("history", {
    get state() {
      return states[at];
    },
    pushState(state: unknown) {
      states.splice(++at, states.length, state);
    },
    go,
  });
});

afterEach(async () => {
  open.splice(0).forEach((release) => release());
  await settle();
  cconst.backCloses = false;
  vi.unstubAllGlobals();
});

describe("pushBackEntry", () => {
  test("does nothing while the setting is off, which is the default", async () => {
    cconst.backCloses = false;
    const close = vi.fn();
    push(close);
    await settle();
    expect(at).toBe(0);
    await back();
    expect(left).toBe(true);
    expect(close).not.toHaveBeenCalled();
  });

  test("Back closes the topmost, then the one below, then leaves the page", async () => {
    const closed: string[] = [];
    push(() => closed.push("sheet"));
    await settle();
    push(() => closed.push("panel"));
    await back();
    expect(closed).toEqual(["panel"]);
    await back();
    expect(closed).toEqual(["panel", "sheet"]);
    expect(left).toBe(false);
    await back();
    expect(left).toBe(true);
  });

  test("closing another way takes the entry out, so the next Back leaves the page", async () => {
    const close = vi.fn();
    const release = push(close);
    await settle();
    expect(at).toBe(1);
    release();
    release();
    await settle();
    expect(at).toBe(0);
    await back();
    expect(left).toBe(true);
    expect(close).not.toHaveBeenCalled();
  });

  test("closing one to open another leaves the history alone", async () => {
    const release = push(() => {});
    await settle();
    const before = states.slice();
    release();
    const close = vi.fn();
    push(close);
    await settle();
    expect(states).toEqual(before);
    await back();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("one opened while the history is still going back gets its entry", async () => {
    const release = push(() => {});
    await settle();
    release();
    await Promise.resolve();
    const close = vi.fn();
    push(close);
    await settle();
    expect(at).toBe(1);
    expect(close).not.toHaveBeenCalled();
    await back();
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("a sheet closed under its panel leaves one entry, the panel's", async () => {
    const sheet = push(() => {});
    const panel = vi.fn();
    push(panel);
    await settle();
    sheet();
    await settle();
    expect(at).toBe(1);
    await back();
    expect(panel).toHaveBeenCalledTimes(1);
  });

  test("a jump past several entries closes each, and Forward reopens nothing", async () => {
    const closed: number[] = [];
    push(() => closed.push(1));
    push(() => closed.push(2));
    await back(2);
    expect(closed).toEqual([2, 1]);
    go(1);
    await settle();
    expect(at).toBe(0);
  });

  test("the app's own history.state is kept", async () => {
    push(() => {});
    await settle();
    expect(states[1]).toMatchObject({ mine: 1 });
  });
});

describe("a popup on the back stack", () => {
  /** A popup on a screen that has no more than `makePopup` asks of one. */
  function popup() {
    const screen = UIBase.createElement("container-x") as unknown as Screen;
    Object.assign(screen, { _popups: [], sareas: {}, calcTabOrder() {} });
    Object.defineProperty(screen, "ctx", { value: { screen }, writable: true });
    return makePopup(screen, screen, 10, 10, false);
  }

  test("is closed by Back", async () => {
    const it = popup();
    await back();
    expect(it.done).toBe(true);
    expect(it.isConnected).toBe(false);
    expect(left).toBe(false);
  });

  test("takes its entry out when it ends itself", async () => {
    const it = popup();
    await settle();
    expect(at).toBe(1);
    it.end();
    await settle();
    expect(at).toBe(0);
  });

  test("one taken off the stack, as a tooltip is, stays and adds no entry", async () => {
    const it = popup();
    it.leaveBackStack();
    await settle();
    expect(at).toBe(0);
    it.end();
  });
});
