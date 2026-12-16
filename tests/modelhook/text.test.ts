import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import cconst from "../../scripts/config/const";
import { UIBase } from "../../scripts/core/ui_base";
import type { Label } from "../../scripts/core/ui";
import { keymap } from "../../scripts/path-controller/util/events";
import type { NumSlider, NumSliderWithTextBox } from "../../scripts/widgets/ui_numsliders";
import type { TextBox } from "../../scripts/widgets/ui_textbox";
import type { VectorPanel } from "../../scripts/widgets/ui_widgets2";
import {
  FakeModel,
  captureModal,
  ev,
  giveRect,
  key,
  mount,
  moveTo,
  open,
  refresh,
  settle,
  stubDom,
  type,
  type Root,
} from "./support";

// Numbers on a mounted path are shown and typed in the model's own text. The fake keeps meters,
// shows centimeters with three decimals and reads a bare number as centimeters

const START = 0.0123456;
const SHOWN = "1.235 cm";

let model: FakeModel;
let ctx: Root;

beforeAll(stubDom);

beforeEach(() => {
  model = new FakeModel();
  ({ ctx } = open(model));
});

afterEach(() => {
  expect(ctx.toolstack.length).toBe(0);
  document.body.innerHTML = "";
});

type Field = { box: TextBox<never>; path: string; get: () => number; shows: () => string };

const x = () => model.values.x as number;

/** Every widget a number can be typed into, with its text field open on `START`. */
const fields: Record<string, () => Promise<Field>> = {
  "a text box": async () => {
    const box = await mount<TextBox<never>>(ctx, "textbox-x", "doc.x", { realtime: "false" });
    return { box, path: "x", get: x, shows: () => box.text };
  },
  "a realtime text box": async () => {
    const box = await mount<TextBox<never>>(ctx, "textbox-x", "doc.x", { realtime: "true" });
    return { box, path: "x", get: x, shows: () => box.text };
  },
  "a slider's text box": async () => {
    const slider = await mount<NumSliderWithTextBox<never>>(ctx, "numslider-textbox-x", "doc.x");
    slider.realtime = false;
    const box = slider._textbox as TextBox<never>;
    return { box, path: "x", get: x, shows: () => box.text };
  },
  "a realtime slider's text box": async () => {
    const slider = await mount<NumSliderWithTextBox<never>>(ctx, "numslider-textbox-x", "doc.x");
    slider.realtime = true;
    const box = slider._textbox as TextBox<never>;
    return { box, path: "x", get: x, shows: () => box.text };
  },
  "a simple slider's text box": async () => {
    const slider = await mount<NumSliderWithTextBox<never>>(ctx, "numslider-simple-x", "doc.x");
    const box = slider._textbox as TextBox<never>;
    return { box, path: "x", get: x, shows: () => box.text };
  },
  "a slider that swaps in a text box": async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    slider.swapWithTextbox();
    const box = slider.previousSibling as unknown as TextBox<never>;
    return { box, path: "x", get: x, shows: () => slider._genLabel() };
  },
  "a vector's text box": async () => {
    model.values.loc = [1, START, 3];
    const panel = await mount<VectorPanel<never>>(ctx, "vector-panel-x", "doc.loc");
    const slider = panel.sliders[1] as unknown as NumSliderWithTextBox<never>;
    const box = slider._textbox as TextBox<never>;
    const get = () => (model.values.loc as number[])[1];
    return { box, path: "loc", get, shows: () => box.text };
  },
};

function pressOutside() {
  document.body.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, composed: true, button: 0, isPrimary: true })
  );
}

for (const name in fields) {
  describe(name, () => {
    let field: Field;
    let dom: HTMLInputElement;

    beforeEach(async () => {
      field = await fields[name]();
      dom = field.box.dom;
      model.clear();
      dom.focus();
    });

    test("shows the model's text and takes it back in its units", async () => {
      expect(dom.value).toBe(SHOWN);
      await type(dom, "2 cm");
      dom.blur();
      await settle();
      expect(field.get()).toBeCloseTo(0.02, 12);
      expect(field.shows()).toContain("2.000 cm");
      expect(model.runs.length).toBe(1);
    });

    test("reads a bare number as the model does", async () => {
      await type(dom, "3");
      dom.blur();
      await settle();
      expect(field.get()).toBeCloseTo(0.03, 12);
    });

    test("writes nothing for text the model can't read", async () => {
      await type(dom, "2 furlongs");
      key(dom, keymap.Enter);
      await settle();
      expect(model.writes).toEqual([]);
      expect(field.get()).toBe(START);
    });

    test("a visit writes nothing", async () => {
      key(dom, keymap.Enter);
      await settle();
      expect(model.writes).toEqual([]);
      expect(field.get()).toBe(START);
    });

    test("a press outside ends an edit with one undo run", async () => {
      await type(dom, "2 cm");
      pressOutside();
      await settle();
      expect(field.get()).toBeCloseTo(0.02, 12);
      expect(model.runs.length).toBe(1);
      expect(field.box.shadow.activeElement).toBeNull();
    });

    test("a press outside after a visit writes nothing", async () => {
      pressOutside();
      await settle();
      expect(model.writes).toEqual([]);
      expect(field.get()).toBe(START);
    });

    test("a press outside drops text the model can't read", async () => {
      await type(dom, "2 furlongs");
      pressOutside();
      await settle();
      expect(field.box.shadow.activeElement).toBeNull();
      // the box shows the model's value again when the error flash ends
      await vi.waitFor(
        async () => {
          await refresh(field.box);
          // a slider's label puts its name before the number
          expect(field.shows()).toContain(SHOWN);
        },
        { timeout: 4000 }
      );
      expect(model.writes).toEqual([]);
    });

    test("a visit doesn't write over a change made meanwhile", async () => {
      model.values.x = 5;
      model.values.loc = [1, 5, 3];
      ctx.api.notifyChange(`doc.${field.path}`);
      dom.blur();
      await settle();
      expect(model.writes).toEqual([]);
      expect(field.get()).toBe(5);
    });

    test("text the widget rewrote during typing isn't read back rounded", async () => {
      await type(dom, "4.56789 cm");
      for (let w = field.box as unknown as UIBase<never> | undefined; w; w = w.parentWidget) {
        await refresh(w);
      }
      dom.blur();
      await settle();
      expect(field.get()).toBeCloseTo(0.0456789, 12);
    });

    test("asks the model about the path it shows", async () => {
      const asked = new Set<string>();
      model.parseNumber = (_ctx, path) => {
        asked.add(path);
        return 0.02;
      };
      await type(dom, "2");
      dom.blur();
      await settle();
      expect([...asked]).toEqual([field.path === "loc" ? "loc[1]" : "x"]);
    });

    test("Escape after typing leaves the number as it was", async () => {
      field.box.revertOnAbort = true;
      await type(dom, "4", "42 cm");
      key(dom, keymap.Escape);
      await settle();
      expect(field.get()).toBe(START);
      expect(field.shows()).toContain(SHOWN);
    });

    test("text typed back to what it was is the number it was", async () => {
      await type(dom, "4 cm", SHOWN);
      dom.blur();
      await settle();
      expect(field.get()).toBe(START);
    });
  });
}

describe("what path.ux still formats", () => {
  test("an integer in another radix", async () => {
    model.extra.radix = 16;
    const box = await mount<TextBox<never>>(ctx, "textbox-x", "doc.count");
    const slider = await mount<NumSliderWithTextBox<never>>(
      ctx,
      "numslider-textbox-x",
      "doc.count"
    );
    expect((slider._textbox as TextBox<never>).text).toBe("3h");
    box.dom.focus();
    model.clear();
    // path.ux reads the digits; the model would refuse this text
    await type(box.dom, "5h");
    box.dom.blur();
    await settle();
    expect(model.values.count).toBe(5);
  });

  test("a path that isn't mounted", async () => {
    const box = await mount<TextBox<never>>(ctx, "textbox-x", "x", { realtime: "true" });
    const before = box.text;
    expect(before).not.toContain("cm");
    expect(box._numberEdit).toBeUndefined();
    await settle();
  });

  test("every number, when the model has no text of its own", async () => {
    model.formatNumber = undefined as never;
    model.parseNumber = undefined as never;
    const slider = await mount<NumSliderWithTextBox<never>>(ctx, "numslider-textbox-x", "doc.x");
    const box = slider._textbox as TextBox<never>;
    expect(box.text).not.toContain("cm");
    box.dom.focus();
    await type(box.dom, "0.5");
    box.dom.blur();
    await settle();
    expect(model.values.x).toBe(0.5);
  });
});

describe("rounding", () => {
  test("a drag isn't rounded to a property's decimal places", async () => {
    Object.assign(model.extra, { decimalPlaces: 2, decimalPlacesSet: true });
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    giveRect(slider);
    const modal = captureModal(slider);
    slider.setValue(0.0125);
    expect(model.values.x).toBe(0.0125);
    slider.dragStart(ev({ x: 100, y: 100 }) as PointerEvent);
    await moveTo(slider, modal, [130]);
    modal.handlers!.on_keydown(ev({ keyCode: keymap.Escape }));
    expect(model.values.x).toBe(0.0125);
  });
});

describe("the clipboard", () => {
  const { setClipboardData, getClipboardData } = cconst;
  afterEach(() => Object.assign(cconst, { setClipboardData, getClipboardData }));

  test("a copied number pastes as the same number", async () => {
    let clip = "";
    cconst.setClipboardData = ((_n: string, _m: string, data: string) => (clip = data)) as never;
    cconst.getClipboardData = (() => clip) as never;
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    slider.clipboardCopy();
    expect(clip).toBe("0.0123456 m");
    slider.setValue(5);
    slider.clipboardPaste();
    expect(model.values.x).toBe(START);

    clip = "2 cm";
    slider.clipboardPaste();
    expect(model.values.x).toBe(0.02);
  });
});

test("a slider's swapped-in box doesn't ask the model to read text it drops", async () => {
  const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
  slider.swapWithTextbox();
  const box = slider.previousSibling as unknown as TextBox<never>;
  await type(box.dom, "2 cm");
  let asked = 0;
  model.parseNumber = () => {
    asked++;
    return 1;
  };
  box.onend!(false);
  await settle();
  expect(asked).toBe(0);
  expect(model.writes).toEqual([]);
});

test("a press back into a slider's swapped-in box leaves its edit one write", async () => {
  const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
  slider.swapWithTextbox();
  const box = slider.previousSibling as unknown as TextBox<never>;
  await type(box.dom, "2");
  box.dom.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await type(box.dom, "2 c", "2 cm");
  expect(model.writes).toEqual([]);
  key(box.dom, keymap.Enter);
  await settle();
  expect(model.writes).toEqual(["x 0.02"]);
});

describe("labels", () => {
  test("ask the model once for a number that stays", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    expect(slider._genLabel()).toContain(SHOWN);
    model.clear();
    for (let i = 0; i < 5; i++) {
      slider._genLabel();
      await refresh(slider);
    }
    expect(model.calls.formatNumber ?? 0).toBe(0);
    slider.setValue(0.5);
    for (let i = 0; i < 5; i++) {
      slider._genLabel();
    }
    expect(model.calls.formatNumber).toBe(1);
  });

  test("ask again when the structure changed, as the scene's units may have", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    model.formatNumber = (_ctx, _path, value) => `${value} in`;
    expect(slider._genLabel()).toContain(SHOWN);
    ctx.api.notifyChange();
    expect(slider._genLabel()).toContain(`${START} in`);
  });

  test("ask again after a change to another path, which the text may depend on", async () => {
    const slider = await mount<NumSlider<never>>(ctx, "numslider-x", "doc.x");
    model.formatNumber = (_ctx, _path, value) => `${value} in`;
    ctx.api.notifyChange("doc.title");
    expect(slider._genLabel()).toContain(`${START} in`);
  });

  test("a path label formats a number and a vector's component", async () => {
    for (const [path, text] of [
      ["doc.x", SHOWN],
      ["doc.loc[1]", "200.000 cm"],
    ]) {
      const label = await mount<Label<never>>(ctx, "label-x", path);
      await refresh(label as unknown as UIBase<never>);
      expect((label as unknown as { dom: HTMLElement }).dom.innerText).toContain(text);
    }
  });
});

/** Shows the model's numbers in other units from here on, and says so as a host does. */
function changeUnits() {
  model.formatNumber = (_ctx, _path, value) => `${value.toFixed(4)} m`;
  ctx.api.notifyChange();
}

describe("a change of the model's units", () => {
  const inMeters = `${START.toFixed(4)} m`;

  for (const name in fields) {
    // this one is only there while it is typed into
    test.skipIf(name === "a slider that swaps in a text box")(`reaches ${name}`, async () => {
      const field = await fields[name]();
      const root = (field.box.parentWidget?.parentWidget ?? field.box) as UIBase<never>;
      changeUnits();
      await refresh(field.box.parentWidget ?? field.box);
      await refresh(root);
      expect(field.box.text).toBe(inMeters);
      expect(model.writes).toEqual([]);
      expect(field.get()).toBe(START);
    });
  }

  test("leaves a field alone while it has the focus, and reaches it afterwards", async () => {
    const { box } = await fields["a text box"]();
    box.dom.focus();
    changeUnits();
    await refresh(box);
    expect(box.text).toBe(SHOWN);
    box.dom.blur();
    await refresh(box);
    expect(box.text).toBe(inMeters);
    expect(model.writes).toEqual([]);
  });

  test("reaches path labels, of a number and of a vector's component", async () => {
    for (const [path, text] of [
      ["doc.x", inMeters],
      ["doc.loc[1]", "2.0000 m"],
    ]) {
      model.formatNumber = FakeModel.prototype.formatNumber;
      const label = await mount<Label<never>>(ctx, "label-x", path);
      await refresh(label as unknown as UIBase<never>);
      changeUnits();
      await refresh(label as unknown as UIBase<never>);
      expect((label as unknown as { dom: HTMLElement }).dom.innerText).toContain(text);
    }
  });
});
