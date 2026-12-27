import { test, expect, beforeAll, afterAll } from "vitest";
import { UIBase, iconmanager } from "../scripts/core/ui_base";
import { Container } from "../scripts/core/ui";
import { Area, ScreenArea } from "../scripts/screen/ScreenArea";
import { noteframes, NoteFrame } from "../scripts/widgets/ui_noteframe";
import { Vector2 } from "../scripts/path-controller/util/vectormath";
import type { IContextBase } from "../scripts/core/context_base";

beforeAll(() => {
  // resolvePath / theme lookups touch window in node.
  (globalThis as unknown as { window: unknown }).window ||= globalThis;

  // icon widgets render to 2d canvas; happy-dom has no real context.
  const proto = HTMLCanvasElement.prototype as unknown as {
    getContext(kind: string): unknown;
  };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );

  // no iconsheet <img> elements exist in the test DOM; icon CSS lookups
  // dereference sheet.image.src, so give the sheets a stand-in.
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

class EditorA extends Area {
  static define() {
    return { tagname: "test-destroy-a-x", areaname: "test_destroy_a", uiname: "Test A" };
  }
}

class EditorB extends Area {
  static define() {
    return { tagname: "test-destroy-b-x", areaname: "test_destroy_b", uiname: "Test B" };
  }
}

beforeAll(() => {
  Area.register(EditorA);
  Area.register(EditorB);
});

afterAll(() => {
  Area.unregister(EditorA);
  Area.unregister(EditorB);
});

/** A tile showing EditorB, with EditorA in a background tab holding a nested notification frame. */
function makeTile() {
  const sarea = UIBase.createElement("screenarea-x", true) as ScreenArea;
  sarea.ctx = {} as IContextBase;
  sarea.pos = new Vector2([0, 0]);
  sarea.size = new Vector2([100, 100]);
  sarea.checkInit();

  sarea.switchEditor(EditorA);
  const editor = sarea.area!;

  const container = UIBase.createElement("container-x") as Container;
  container.ctx = sarea.ctx;
  editor.shadow.appendChild(container);

  const frame = container.col().row().noteframe() as unknown as NoteFrame;
  frame.checkInit();

  sarea.switchEditor(EditorB);
  return { sarea, editor, container, frame };
}

test("destroying a tile destroys the widgets of an editor in a background tab", () => {
  const { sarea, frame } = makeTile();
  let destroyed = 0;
  frame.ondestroy = () => {
    destroyed++;
  };

  expect(noteframes).toContain(frame);
  sarea.remove();

  expect(noteframes).not.toContain(frame);
  expect(destroyed).toBe(1);
  expect(frame.parentNode).toBe(null);
});

test("switching to another editor keeps the widgets of the first one", () => {
  const { sarea, editor, container, frame } = makeTile();

  expect(sarea.area).not.toBe(editor);
  expect(noteframes).toContain(frame);
  expect(container.parentNode).toBe(editor.shadow);

  sarea.switchEditor(EditorA);
  expect(sarea.area).toBe(editor);
  expect(container.parentNode).toBe(editor.shadow);

  sarea.remove();
});
