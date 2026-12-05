// Probe for core 3.3: which editor instance a context reader sees, using the real
// Area.push_ctx_active / pop_ctx_active and the real AreaWrangler
import { test, expect, beforeAll } from "vitest";
import { Area, contextWrangler } from "../../../../scripts/screen/ScreenArea";
import { ClassIdSymbol } from "../../../../scripts/core/ui_consts";

class FakeEditor {}
(FakeEditor as unknown as Record<symbol, number>)[ClassIdSymbol] = 98765;

type Fake = { name: string; push(dontSet?: boolean): void; pop(dontSet?: boolean): void };

function makeInstance(name: string): Fake {
  const obj = Object.create(FakeEditor.prototype) as Record<string, unknown>;
  Object.defineProperty(obj, "constructor", { value: FakeEditor });
  Object.defineProperty(obj, "isConnected", { value: true });
  obj.name = name;
  obj.push = (d = false) => Area.prototype.push_ctx_active.call(obj as never, d);
  obj.pop = (d = false) => Area.prototype.pop_ctx_active.call(obj as never, d);
  return obj as unknown as Fake;
}

const read = () => (contextWrangler.getLastArea(FakeEditor as never) as Fake | undefined)?.name;

beforeAll(() => {
  contextWrangler.reset();
});

test("update walk with dontSetLastRef still moves lasts to the last instance visited", () => {
  contextWrangler.reset();
  const A = makeInstance("A");
  const B = makeInstance("B");

  // the user's event goes to A
  A.push();
  expect(read()).toBe("A");
  A.pop();
  expect(read()).toBe("A");

  // Screen.update_intern visits every area with push_ctx_active(true) / pop_ctx_active(true)
  A.push(true);
  A.pop(true);
  B.push(true);
  B.pop(true);

  // between events the reader answers B, the instance the walk visited last
  expect(read()).toBe("B");
});

test("a time-sliced update that yields inside an area leaves that area on the stack", () => {
  contextWrangler.reset();
  const A = makeInstance("A");
  const B = makeInstance("B");

  B.push();
  B.pop();
  expect(read()).toBe("B");

  // update_intern pushes A and yields after 20 ms before reaching AREA_CTX_POP
  A.push(true);

  // an unwrapped listener (raw HTMLElement, rAF, timer, watcher flush) now reads A,
  // whatever instance the user last touched
  expect(read()).toBe("A");
});

test("an async gap lets a hover over the other copy change the answer", async () => {
  contextWrangler.reset();
  const A = makeInstance("A");
  const B = makeInstance("B");

  let seenInExec: string | undefined;
  // event handler in A awaits an async canRun, then runs exec
  A.push();
  const pending = (async () => {
    await new Promise((r) => setTimeout(r, 5));
    seenInExec = read();
  })();
  A.pop();

  // Area.init's mousemove/mouseover handler on the other copy
  B.push();
  B.pop();

  await pending;
  expect(seenInExec).toBe("B");
});
