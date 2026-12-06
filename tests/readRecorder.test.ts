import { describe, expect, test } from "vitest";
import { ReadRecorder, canRunReads } from "../scripts/path-controller/toolsys/read_recorder";
import { ToolOp, type CanRunResult } from "../scripts/path-controller/toolsys/toolop";
import type { ContextLike } from "../scripts/path-controller/controller/controller_abstract";

class Layer {
  constructor(
    readonly id: number,
    public locked = false
  ) {}
}
class VectorLayer extends Layer {}

class Doc {
  layers: Layer[] = [new Layer(1), new VectorLayer(2, true)];
  activeLayer = 2;
  ids = new Set([1, 2]);

  get active() {
    return this.layers.find((layer) => layer.id === this.activeLayer);
  }
}

class Ctx {
  doc = new Doc();
  get facts() {
    return { locked: this.doc.active?.locked ?? false };
  }
}

describe("ReadRecorder", () => {
  test("records each read by the path its object was first reached at, through getters", async () => {
    const rec = new ReadRecorder();
    const { result, reads } = await rec.run(new Ctx(), (ctx) => ctx.doc.active?.locked);
    expect(result).toBe(true);
    expect([...reads].sort()).toEqual([
      "doc",
      "doc.active",
      "doc.activeLayer",
      "doc.layers",
      "doc.layers.length",
      "doc.layers[n]",
      "doc.layers[n].id",
      "doc.layers[n].locked",
    ]);
  });

  test("a getter is noted before its own reads, so a run's last read is the value fetched", async () => {
    const rec = new ReadRecorder();
    const { reads } = await rec.run(new Ctx(), (ctx) => ctx.facts.locked);
    expect(reads[0]).toBe("facts");
    expect(reads.at(-1)).toBe("facts.locked");
    expect(reads).toContain("doc.layers[n].locked");
    // a method read is dropped, and an await does not read `then`
    expect(reads.some((r) => r.endsWith("find") || r.endsWith("then"))).toBe(false);
  });

  test("lists the reads made inside each getter, a nested getter's included", async () => {
    const rec = new ReadRecorder();
    const { getters } = await rec.run(new Ctx(), (ctx) => ctx.facts.locked);
    const active = [
      "doc.activeLayer",
      "doc.layers",
      "doc.layers.length",
      "doc.layers[n]",
      "doc.layers[n].id",
    ];
    expect(Object.keys(getters).sort()).toEqual(["doc.active", "facts"]);
    expect([...getters["doc.active"]].sort()).toEqual(active);
    expect([...getters.facts].sort()).toEqual(
      ["doc", "doc.active", ...active, "doc.layers[n].locked"].sort()
    );
  });

  test("an instanceof test is a read of the object's kind", async () => {
    const rec = new ReadRecorder();
    const { result, reads } = await rec.run(
      new Ctx(),
      (ctx) => ctx.doc.layers[1] instanceof VectorLayer
    );
    expect(result).toBe(true);
    expect(reads).toContain("doc.layers[n]:kind");
  });

  test("an object keeps its first path, so a second route to it reads alike", async () => {
    const rec = new ReadRecorder();
    const ctx = new Ctx();
    await rec.run(ctx, (c) => c.doc.layers[1].id);
    const second = await rec.run(ctx, (c) => c.doc.active?.locked);
    expect(second.reads).toContain("doc.layers[n].locked");
  });

  test("a Set is read without a proxy, so its methods still work", async () => {
    const rec = new ReadRecorder();
    const { result, reads } = await rec.run(new Ctx(), (ctx) => ctx.doc.ids.has(2));
    expect(result).toBe(true);
    expect(reads).toContain("doc.ids");
  });

  test("ignored objects record no reads of their own", async () => {
    const rec = new ReadRecorder((obj) => obj instanceof Ctx);
    const { reads } = await rec.run(new Ctx(), (ctx) => ctx.doc.activeLayer);
    expect(reads).toEqual(["doc.activeLayer"]);
  });
});

describe("canRunReads", () => {
  test("returns the answer, whether the proxy changed it, and what canRun read", async () => {
    class LockOp extends ToolOp {
      static tooldef() {
        return { toolpath: "reads.lock", inputs: {}, outputs: {} };
      }
      static override canRun(ctx: ContextLike): CanRunResult {
        const doc = (ctx as unknown as Ctx).doc;
        return doc.active?.locked ? { reason: "locked" } : true;
      }
    }
    const out = await canRunReads(new ReadRecorder(), new Ctx() as never, LockOp as never);
    expect(out.answer).toBe("locked");
    expect(out.sameAnswer).toBe(true);
    expect(out.reads).toContain("doc.layers[n].locked");
  });

  test("an identity test against an object held outside the context changes the answer", async () => {
    const ctx = new Ctx();
    const held = ctx.doc.layers[1];
    class SameOp extends ToolOp {
      static tooldef() {
        return { toolpath: "reads.same", inputs: {}, outputs: {} };
      }
      static override canRun(c: ContextLike): CanRunResult {
        return (c as unknown as Ctx).doc.active === held ? true : { reason: "another layer" };
      }
    }
    const out = await canRunReads(new ReadRecorder(), ctx as never, SameOp as never);
    expect(out).toMatchObject({ answer: "", sameAnswer: false });
  });
});
