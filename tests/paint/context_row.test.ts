import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { iconmanager, setTheme, UIBase, type Container, type ContextLike } from "path.ux";

import cconst from "../../scripts/config/const";
import { PaintAppState } from "../../paint/core/appstate";
import { instancedTheme } from "../../paint/core/theme";
import { ToolModes } from "../../paint/model/toolsettings";
import { getToolMode } from "../../paint/toolmodes/toolmode";
import "../../paint/toolmodes/paint_mode";
import "../../paint/toolmodes/shape_mode";

// The phone's context row binds the paths the Properties editor binds. Each one it builds must
// resolve on the app's own data API, read live rather than from the generated catalog (PT8)

beforeAll(() => {
  setTheme(instancedTheme);
  // happy-dom has no 2D canvas, which the sliders and the swatch draw with
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(kind: string): unknown };
  proto.getContext = () =>
    new Proxy(
      {},
      {
        get: (_t, key) => (key === "measureText" ? () => ({ width: 10 }) : () => undefined),
        set: () => true,
      }
    );
  // no icon sheet loads here, so each gets a stand-in image
  const sheets = (iconmanager as unknown as { iconsheets: { image: unknown }[] }).iconsheets;
  for (const sheet of sheets) {
    sheet.image ||= { src: "" };
  }
});

afterEach(() => {
  cconst.mobile = "auto";
});

/** Every datapath bound under `root`, through shadow roots. */
function boundPaths(root: Element): string[] {
  const out: string[] = [];
  const walk = (node: Element | ShadowRoot) => {
    for (const el of Array.from(node.children)) {
      const path = el.getAttribute("datapath");
      if (path) {
        out.push(path);
      }
      walk(el);
      if (el.shadowRoot) {
        walk(el.shadowRoot);
      }
    }
  };
  walk(root);
  if (root.shadowRoot) {
    walk(root.shadowRoot);
  }
  return [...new Set(out)];
}

/** The context row `mode` builds on a phone, and the state it reads. */
function buildRow(mode: number) {
  cconst.mobile = true;
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const row = UIBase.createElement("rowframe-x") as unknown as Container<ContextLike>;
  row.ctx = ctx as never;
  document.body.appendChild(row as unknown as Node);
  getToolMode(mode)!.buildContextRow(row);
  return { state, ctx, row };
}

describe("the context row's paths", () => {
  test("paint mode binds the active brush's radius, strength and colour, by its id", () => {
    const { ctx, row, state } = buildRow(ToolModes.PAINT);
    const id = state.tools.brush.id;
    const paths = boundPaths(row as unknown as Element);
    for (const field of ["radius", "strength", "color"]) {
      expect(paths).toContain(`tools.brushes[${id}].${field}`);
    }
    for (const path of paths) {
      expect(ctx.api.resolvePath(ctx, path)?.prop, path).toBeDefined();
    }
  });

  test("shape mode binds the new shape's fill and stroke, with their switches", () => {
    const { ctx, row } = buildRow(ToolModes.SHAPE);
    const paths = boundPaths(row as unknown as Element);
    for (const path of [
      "tools.useFill",
      "tools.fill",
      "tools.useStroke",
      "tools.stroke",
      "tools.strokeWidth",
    ]) {
      expect(paths).toContain(path);
    }
    for (const path of paths) {
      expect(ctx.api.resolvePath(ctx, path)?.prop, path).toBeDefined();
    }
  });
});
