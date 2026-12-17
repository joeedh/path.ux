import { beforeAll, describe, expect, test } from "vitest";
import { _setModalAreaClass } from "../scripts/path-controller/util/simple_events";
import { UIBase } from "../scripts/core/ui_base";
import { CSSFont } from "../scripts/core/cssfont";
import type { Label } from "../scripts/core/ui";
// registers every widget
import "../scripts/pathux";

// A disabled widget keeps its layout size: the theme's disabled record may dim it, but the css
// keys that size its box stay as they were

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
});

function make<T extends UIBase>(tag: string) {
  const widget = UIBase.createElement(tag) as unknown as T;
  document.body.appendChild(widget);
  widget.checkInit();
  return widget;
}

describe("a disabled widget keeps its layout size", () => {
  test("the disabled record's border and padding stay out of the element's css", () => {
    const slider = make<UIBase>("numslider-x");
    const record = slider.getDefault("disabled") as Record<string, unknown>;
    // the default theme's record, which the slider inherits from button, carries a border
    expect(record["border-width"]).toBe(1);
    expect(record["border-style"]).toBe("solid");

    const size = () => [slider.style.width, slider.style.height];
    const before = size();
    slider.disabled = true;
    slider.flushUpdate();

    expect(slider.style.borderStyle).toBe("");
    expect(slider.style.borderWidth).toBe("");
    // a widget drawn on a canvas still reads the border through getDefault
    expect(slider.getDefault("border-width")).toBe(1);
    expect(size()).toEqual(before);

    slider.disabled = false;
    slider.flushUpdate();
    expect(size()).toEqual(before);
  });

  test("the disabled record's colour still reaches the element", () => {
    const slider = make<UIBase>("numslider-x");
    slider.disabled = true;
    slider.flushUpdate();
    expect(slider.style.borderColor).not.toBe("");
  });

  test("a disabled label keeps its font's face and size, and takes the disabled colour", () => {
    const label = make<Label>("label-x");
    label.text = "Name";
    const enabled = label.font as CSSFont;
    // a disabled font of another size and weight, which the label must not take
    const dimmed = new CSSFont({ font: "serif", size: 30, weight: "bold", color: "rgb(1, 2, 3)" });
    label.overrideDefault("DefaultText", dimmed);
    expect(dimmed.size).not.toBe(enabled.size);

    label.disabled = true;
    label.flushUpdate();

    const font = label.font as CSSFont;
    expect(font.size).toBe(enabled.size);
    expect(font.font).toBe(enabled.font);
    expect(font.weight).toBe(enabled.weight);
    expect(font.color).toBe(dimmed.color);

    label.disabled = false;
    label.flushUpdate();
    expect(label.font).toBe(enabled);
  });
});
