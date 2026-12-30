import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { UIBase, iconmanager } from "../../scripts/core/ui_base";
import type { Container } from "../../scripts/core/ui";
import "../../scripts/pathux";
import {
  _setModalAreaClass,
  modalstack,
  popModalLight,
} from "../../scripts/path-controller/util/simple_events";
import { Vector2 } from "../../scripts/path-controller/util/vectormath";
import {
  AreaMoveAttachTool,
  AreaResizeTool,
  SplitTool,
} from "../../scripts/screen/FrameManager_ops";
import type { Screen } from "../../scripts/screen/FrameManager";
import { PanelManager, type IPanelHost, type PanelDef } from "../../scripts/screen/dock_panels";
import type { IContextBase } from "../../scripts/core/context_base";
import { PanZoomPanHandler, type PanZoomContainer } from "../../scripts/widgets/ui_panzoom";

// A screen drag, a dock drag or a pan that the browser cancels leaves the layout or the view as
// the press found it

beforeAll(() => {
  _setModalAreaClass({ lock() {}, unlock() {} });

  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

afterEach(() => {
  while (modalstack.length > 0) {
    popModalLight(modalstack[modalstack.length - 1]);
  }
  document.body.innerHTML = "";
});

function cancel(pointerId = 1) {
  window.dispatchEvent(new PointerEvent("pointercancel", { pointerId }));
}

function escape() {
  const e = new KeyboardEvent("keydown", { key: "Escape" });
  Object.defineProperty(e, "keyCode", { value: 27 });
  window.dispatchEvent(e);
}

/** A pointer event with the `x` and `y` happy-dom leaves out. */
function pointer(type: string, x: number, y = x, pointerId = 1) {
  const e = new PointerEvent(type, { clientX: x, clientY: y, pointerId, bubbles: true });
  Object.defineProperties(e, { x: { value: x }, y: { value: y } });
  return e;
}

/**
 * A stand-in screen: one area whose left border is a vertical edge from v1 to v2. Moving that
 * border moves both verts, as the real screen's `moveBorder` does.
 */
function fakeScreen() {
  const v1 = Object.assign(new Vector2([100, 0]), { _id: 1, borders: [] as unknown[] });
  const v2 = Object.assign(new Vector2([100, 200]), { _id: 2, borders: [] as unknown[] });
  const border = {
    _id  : 3,
    dead : false,
    horiz: false,
    outer: false,
    v1,
    v2,
    sareas     : [] as unknown[],
    otherVertex: (v: unknown) => (v === v1 ? v2 : v1),
  };
  v1.borders.push(border);
  v2.borders.push(border);

  const sarea = {
    pos            : new Vector2([100, 0]),
    size           : new Vector2([100, 200]),
    _borders       : [border],
    _side          : () => 0,
    loadFromPosSize: () => {},
    loadFromVerts  : () => {},
  };
  border.sareas.push(sarea);

  const host = document.createElement("div");
  document.body.appendChild(host);
  const screen = Object.assign(host, {
    ctx                 : undefined,
    size                : new Vector2([400, 200]),
    pos                 : new Vector2([0, 0]),
    sareas              : [sarea],
    screenverts         : [v1, v2],
    isBorderMovable     : () => true,
    moveBorder: (b: typeof border, df: number) => {
      b.v1[0] += df;
      b.v2[0] += df;
    },
    loadFromVerts       : () => {},
    setCSS              : () => {},
    snapScreenVerts     : () => {},
    solveAreaConstraints: () => {},
    regenBorders        : () => {},
    updateDebugBoxes    : () => {},
    _fireResizeCB       : () => {},
    _updateAll          : () => {},
    splitArea: () => {
      throw new Error("a cancelled split must not split");
    },
  });
  return { screen: screen as unknown as Screen, border, sarea, v1, v2 };
}

describe("the screen tools", () => {
  test("a cancelled border drag puts the borders back", () => {
    for (const end of [cancel, escape]) {
      const { screen, border, v1, v2 } = fakeScreen();
      const tool = new AreaResizeTool(screen, border as never, [100, 50]);
      tool.start(screen.ctx);

      window.dispatchEvent(pointer("pointermove", 140, 50));
      expect(v1[0]).toBe(140);

      end();
      expect(modalstack.length).toBe(0);
      expect([v1[0], v2[0]]).toEqual([100, 100]);
    }
  });

  test("a cancelled split splits nothing", () => {
    const { screen } = fakeScreen();
    const tool = new SplitTool(screen);
    tool.start(screen.ctx);
    cancel();
    expect(tool.cancelled).toBe(true);
    expect(modalstack.length).toBe(0);
  });

  test("a cancelled area move, which keeps its pointer, puts the area back", () => {
    for (const end of [() => cancel(4), escape]) {
      const { screen, sarea } = fakeScreen();
      const tool = new AreaMoveAttachTool(screen, sarea as never, [150, 50]);
      document.body.setPointerCapture = () => {};
      document.body.releasePointerCapture = () => {};
      tool.start(screen.ctx, {
        elem    : document.body,
        pointers: [{ pointerId: 4, pointerType: "touch", x: 150, y: 50 }],
      });
      expect(modalstack.at(-1)?.pointer?.pointerId).toBe(4);

      for (const x of [150, 190]) {
        document.body.dispatchEvent(pointer("pointermove", x, 50, 4));
      }
      expect(sarea.pos[0]).toBe(140);

      end();
      expect(modalstack.length).toBe(0);
      expect([sarea.pos[0], sarea.pos[1]]).toEqual([100, 0]);
    }
  });
});

describe("the pan-zoom container", () => {
  test("a pan goes back on a cancel and on Escape", () => {
    for (const end of [cancel, escape]) {
      const pz = UIBase.createElement("panzoom-x") as unknown as PanZoomContainer;
      document.body.appendChild(pz);
      pz.setTransform(1, [10, 20]);

      const pan = new PanZoomPanHandler(pz, pointer("pointerdown", 0));
      pan.start({ screen: document.body } as never);
      window.dispatchEvent(pointer("pointermove", 30, 40));
      expect([pz.transform.pan[0], pz.transform.pan[1]]).toEqual([40, 60]);

      end();
      expect(pan.running).toBe(false);
      expect([pz.transform.pan[0], pz.transform.pan[1]]).toEqual([10, 20]);
    }
  });
});

function def(id: string, dock: PanelDef["dock"]): PanelDef {
  return {
    id,
    title: id.toUpperCase(),
    dock,
    build(container) {
      container.label(id + " contents");
    },
  };
}

function makeManager() {
  const root = UIBase.createElement("colframe-x") as Container;
  document.body.appendChild(root);
  root.checkInit();
  const host: IPanelHost = {
    ctx                  : undefined as unknown as IContextBase,
    panelLayoutEditable  : true,
    getBoundingClientRect: () => root.getBoundingClientRect(),
  };
  const pm = new PanelManager(host);
  pm.panel(def("tools", "left"));
  pm.panel(def("props", "right"));
  pm.build(root);
  pm.applyDefaultLayout();
  return pm;
}

type Private = {
  _startFrameDrag(frame: Container, panel: unknown, e: PointerEvent): void;
  _startGripDrag(r: unknown, e: PointerEvent): void;
};

describe("dock panels", () => {
  test("a cancelled panel drag leaves the layout and no ghost", () => {
    const pm = makeManager();
    const before = document.body.children.length;
    pm._beginPanelDrag(pm.panels.get("tools")!, pointer("pointerdown", 5));
    expect(document.body.children.length).toBeGreaterThan(before);

    cancel();
    expect(modalstack.length).toBe(0);
    expect(document.body.children.length).toBe(before);
    expect(pm.regions.left.order).toEqual(["tools"]);
  });

  test("a cancelled float frame drag puts the frame back", () => {
    for (const end of [cancel, escape]) {
      const pm = makeManager();
      pm.floatPanel("props", { pos: [50, 60] });
      const frame = pm.floating.get("props")!.frame;
      const start = [frame.style.left, frame.style.top];

      (pm as unknown as Private)._startFrameDrag(
        frame,
        pm.panels.get("props"),
        pointer("pointerdown", 0)
      );
      window.dispatchEvent(pointer("pointermove", 30));
      expect(frame.style.left).not.toBe(start[0]);

      end();
      expect(modalstack.length).toBe(0);
      expect([frame.style.left, frame.style.top]).toEqual(start);
    }
  });

  test("a cancelled region resize puts the size back", () => {
    const pm = makeManager();
    const r = pm.regions.left;
    const size = r.size;

    (pm as unknown as Private)._startGripDrag(r, pointer("pointerdown", 0));
    window.dispatchEvent(pointer("pointermove", 50));
    expect(r.size).not.toBe(size);

    cancel();
    expect(modalstack.length).toBe(0);
    expect(r.size).toBe(size);
  });

  test("a cancelled press on a panel's title disarms it", () => {
    const pm = makeManager();
    const title = pm.panels.get("tools")!.titleframe;
    title.setPointerCapture = () => {};
    title.releasePointerCapture = () => {};

    title.dispatchEvent(pointer("pointerdown", 0));
    title.dispatchEvent(pointer("pointercancel", 0));
    title.dispatchEvent(pointer("pointermove", 100));

    expect(modalstack.length).toBe(0);
  });
});
