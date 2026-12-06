// Review 7, item 9: the none search judged by an evaluator written in the test from the
// definition of unset, and compared state by state with the library's evaluator
import { describe, expect, it } from "vitest";
import { libraryJudge, searchNone } from "../pressure-review6/searchNone";
import { independentJudge } from "./noneJudge";

describe("review 7 item 9: the none search with an independent judge", () => {
  it("finds no wrong answer, and no state the two evaluators decide differently", () => {
    // with null read as a value rather than unset, the evaluators differed on 2407 predicates
    const report = searchNone(3000, 99, independentJudge, libraryJudge);
    expect(report.wrong).toEqual([]);
    expect(report.judgesDisagree).toEqual([]);
    expect(report.generated - report.skipped).toBe(2736);
    expect(report.impliesUnknown).toBe(10);
    expect(report.satUnknown).toBe(0);
  }, 600_000);
});
