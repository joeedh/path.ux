import { afterEach, beforeAll, expect, test } from "vitest";

import "../scripts/pathux";
import { Check } from "../scripts/widgets/ui_widgets";

// The theme's checkbox HitSize is the least height and width that take a press. It is 0 by
// default, which leaves a check box the size of its box and its label

beforeAll(() => {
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

afterEach(() => {
  document.body.innerHTML = "";
});

function hitOf(size?: number) {
  const check = document.createElement("check-x") as Check;
  document.body.appendChild(check);
  if (size !== undefined) {
    check.overrideDefault("HitSize", size);
  }
  check.setCSS();
  const { minWidth, minHeight } =
    check.shadowRoot!.querySelector<HTMLElement>("span.checkx")!.style;
  return [minWidth, minHeight];
}

test("a check box takes the press on its box and label alone by default", () => {
  expect(hitOf()).toEqual(["", ""]);
});

test("HitSize gives the pressed part a least size", () => {
  expect(hitOf(44)).toEqual(["44px", "44px"]);
});
