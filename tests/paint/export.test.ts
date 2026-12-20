import { afterEach, describe, expect, test } from "vitest";
import { FilePath, type ContextLike } from "path.ux";

import { PaintAppState } from "../../paint/core/appstate";
import { ToolPaths } from "../../paint/core/toolpaths";
import type { PaintDocument } from "../../paint/model/document";
import { setExportBackend } from "../../paint/render/export";

// paint.export_png with its backend replaced: what it hands on, and what it leaves alone

afterEach(() => setExportBackend());

function setup() {
  const state = new PaintAppState();
  const ctx = state.ctx as unknown as ContextLike;
  const calls: { encoded?: PaintDocument; saved?: Uint8Array; name?: string } = {};
  return { state, ctx, calls };
}

describe("paint.export_png", () => {
  test("encodes the document, saves the bytes, and stays off the undo stack", async () => {
    const { state, ctx, calls } = setup();
    const bytes = new Uint8Array([137, 80, 78, 71]);
    setExportBackend({
      encode: (doc) => {
        calls.encoded = doc;
        return Promise.resolve(bytes);
      },
      save: (data, name) => {
        calls.saved = data;
        calls.name = name;
        return Promise.resolve("picture.png");
      },
    });

    await state.api.execTool(ctx, ToolPaths.EXPORT_PNG);

    expect(calls.encoded).toBe(state.doc);
    expect(calls.saved).toBe(bytes);
    expect(calls.name).toBe("untitled.png");
    expect(state.toolstack.length).toBe(0);
    expect(state.currentFileRef).toBeUndefined();
  });

  test("offers the open file's name with the PNG extension", async () => {
    const { state, ctx, calls } = setup();
    setExportBackend({
      encode: () => Promise.resolve(new Uint8Array()),
      save: (_data, name) => {
        calls.name = name;
        return Promise.resolve(name);
      },
    });

    state.currentFileRef = new FilePath("C:/art/my.sketch.pxpaint", "my.sketch.pxpaint");
    await state.api.execTool(ctx, ToolPaths.EXPORT_PNG);
    expect(calls.name).toBe("my.sketch.png");
  });

  test("a failed encode is caught and nothing is saved", async () => {
    const { state, ctx, calls } = setup();
    setExportBackend({
      encode: () => Promise.reject(new Error("no canvas")),
      save: (data) => {
        calls.saved = data;
        return Promise.resolve("picture.png");
      },
    });

    await state.api.execTool(ctx, ToolPaths.EXPORT_PNG);
    expect(calls.saved).toBeUndefined();
  });
});
