import { expect, openApp, screenPasses, test } from "./app";
import { dragField, modelValue, pageErrors, stackTop } from "./field_drag";

// F27: a drag on a shape's number field reaches the shape at every move, not only the first.
// The fold of each later move fired the shape's change callback on a copied property with no
// shape, which threw. Run `pnpm run build` first

type ShapeWindow = {
  C: {
    api: { execTool(ctx: unknown, path: string): Promise<unknown> };
    doc: { activeShape: number };
  };
};

for (const field of ["x1", "y1", "x2", "y2", "strokeWidth"]) {
  test(`doc.shapes[id].${field}: a drag follows the slider at each move, as one undo step`, async ({
    page,
  }) => {
    const errors = pageErrors(page);
    await openApp(page);
    const id = await page.evaluate(async () => {
      const C = (window as unknown as ShapeWindow).C;
      await C.api.execTool(C, "toolmode.set(mode='SHAPE')");
      await C.api.execTool(C, "layer.add(type='VECTOR')");
      await C.api.execTool(C, "shape.add(x1=100 y1=100 x2=300 y2=250)");
      return C.doc.activeShape;
    });
    await screenPasses(page);
    const path = `doc.shapes[${id}].${field}`;
    const start = await modelValue(page, path);
    const before = await stackTop(page);
    const { middle, end } = await dragField(page, path);
    expect(middle.slider).not.toBe(start);
    expect(middle.model).toBeCloseTo(middle.slider, 5);
    expect(end.slider).not.toBe(middle.slider);
    expect(end.model).toBeCloseTo(end.slider, 5);
    expect((await stackTop(page)) - before).toBe(1);
    expect(errors).toEqual([]);
  });
}
