import { describe, expect, test } from "vitest";
import { chooseMobile } from "../../paint/core/shell";

// Paint picks its touch shell once at start: the page's mobile flag, then a coarse pointer

describe("paint's choice of shell", () => {
  test("the mobile flag wins over the pointer", () => {
    expect(chooseMobile("?mobile=1", () => false)).toBe(true);
    expect(chooseMobile("?mobile=0", () => true)).toBe(false);
  });

  test("with no flag, a coarse pointer picks the touch shell", () => {
    expect(chooseMobile("", () => true)).toBe(true);
    expect(chooseMobile("?other=1", () => false)).toBe(false);
  });
});
