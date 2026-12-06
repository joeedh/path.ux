// Review 9, item 8: sameShape ends on a cycle, and still tells two cycles apart by what differs
import { describe, expect, it } from "vitest";
import { sameShape } from "../../../scripts/uxmodel/same_shape";

type Loop = { name: string; next?: Loop };

describe("review 9 item 8: sameShape on a cycle", () => {
  it("takes two equal cycles as the same, and two that differ as different", () => {
    const a: Loop = { name: "a" };
    a.next = a;
    const b: Loop = { name: "a" };
    b.next = b;
    const c: Loop = { name: "c" };
    c.next = c;
    expect(sameShape(a, b)).toBe(true);
    expect(sameShape(a, c)).toBe(false);
    const list: unknown[] = [1];
    list.push(list);
    const other: unknown[] = [2];
    other.push(other);
    expect(sameShape(list, other)).toBe(false);
  });
});
