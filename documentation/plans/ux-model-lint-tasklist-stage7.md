# UX model lint: what stage 7 of the paint app left open

Group K of [the master task list](ux-model-lint-tasklist.md), written on 2026-12-21 in stage 8 of [the integration plan](2026-12-04-paint-app-integration.md).

- The tasks come from [the analysis of the stage 7 build](2026-12-21-paint-stage-7-ux-model-use.md), the stage 7 change log ([part one](2026-12-20-paint-stage-7-log.md), [part two](2026-12-20-paint-stage-7-log-2.md)) and [the language record](2026-12-20-paint-stage-7-unsaid.md).
- M and a number is an entry of the change log. N and a number is an entry of the language record.
- `[x]` is done and `[ ]` is open. **Owner** marks a decision that only the owner can make.

## Rules that pass without testing

- [ ] K1. Each rule reports how many subjects it tested out of how many it was given ("tested n of m"), and a subject it skips is `unverified`, not absent from the findings.
  - Three touch rules (`touch.target-spacing`, `touch.help-everywhere`, `touch.reached-at-centre`) kept only the controls in view, and skipped 38 of 124 controls without a word. The log said the rules held "for every control" until a reviewer found the gap (M55).
  - M48 cleared a spacing finding on `tools.brushes[n].type` by moving the control out of reach, after which no rule tested it.
  - M55 (`7c6ca640`) fixed the three rules by measuring the controls that are scrolled out of view, and all 38 passed. No rule kind reports a count yet.
- [ ] K2. Each touch rule that has never failed on paint is shown able to fail.
  - `touch.scroll-runs-nothing` has reported no violation, on 24 controls and then on 45. It is the rule that would have caught stage 6's dropdown fault, and nothing shows whether that fault is gone or the rule is too weak to see it.
  - A Playwright spec exercises it: playwright/paint/uxmodel_touch_sessions.spec.ts drags a finger on each control inside a scroller and judges the trace. No unit test does, and none tests `touch.toolbar-fits` (`scrollRunsNothing` and `toolbarFits` appear in no file under tests/). The other touch-only rules are tested in tests/paint/touch_rules.test.ts.
  - Four more rules found nothing on the app: `touch.reached-at-centre`, `touch.names-not-clipped`, `touch.select-all-same-place` and `touch.press-restores-on-cancel`.
  - Change: add unit tests in tests/paint/ for `scrollRunsNothing` and `toolbarFits`, each with a trace or a model on which the rule fails. Then add a probe to the sessions spec: a control that acts on a scroll, which the rule must report.
  - Done when both new unit tests fail with the rule's check removed, and the sessions spec's probe yields one violated `touch.scroll-runs-nothing` result.
- [ ] K3. `touch.names-not-clipped` measures the width of a control's text, and not of the field drawn behind the text.
  - It passed on 124 controls at two screen sizes while the Type list's name was cut. The builder found that fault in a screenshot: the light field behind the name was as narrow as the box minus its height (M52).
  - Change: the touch spec's side table also measures the box that draws a name's background, and the rule compares the text's width with that box.
  - Done when a unit test in tests/paint/touch_rules.test.ts with a name wider than its field fails the rule, and the Type list from before M52 (`1f6aba41`) would have been reported.

## Targets the model does not hold

- [ ] K4. The parts of a list row that take a press (the eye, the lock, the triangle and the check box) and a panel's title, as nodes or as measured targets, so that size and spacing rules read them (N9, question 20).
  - The builder found two such faults without a rule: the triangle in a layer's row was 20 px wide (M51, `c0d7b4c2`), and a panel's title was 20 px high (M52, `1f6aba41`).
  - todos.md has the same item for paint. J16 in the stage 4 file is the wider task.
- [ ] K5. The slider panel's controls as nodes, so that a number typed there has a field (N16, question 44).
  - The owner decided on 2026-12-21 that the panel makes one undo step of everything done in it (M59). The checker leaves that step open, through the settlement of `paint.brush-settings-undo-alike` in M56 (`15d48c65`).
  - Change: a way to declare a part that belongs to a kind of control and not to a scope (question 44), used for the slider panel in paint/uxmodel/declarations_phone.ts.
  - Done when the panel's ruler, buttons and text box appear in paint.touch-schema.txt, a typed radius reaches the trace with a field, and M56's settlement no longer needs `panelMayJoinSteps` for it.

## The gate and the trace pipeline

- [ ] K6. A stale touch view fails the gate.
  - The builder's gate script rewrote the touch views with `UPDATE_VIEWS=1` on every run, so a touch view that no longer matched never failed. The builder read each diff and explained it in the log. There were 35 calls with `UPDATE_VIEWS` and 84 calls on view diffs.
  - The script was a scratch file of the build and is not in the repository.
  - Change: commit a gate script for paint (O13 puts the touch model specs into paint's gate), and have it compare the touch views without `UPDATE_VIEWS`. Rewriting views stays a separate command that a person runs.
  - Done when a commit that changes the touch shell without updating a touch view fails the gate.
- [ ] K7. A trace run writes its schema every time.
  - playwright/paint/spec_traces.ts writes `spec-traces/<project>/schema.json` only when the file is missing, so a run after a change to the model read an old schema. The to-dos build after stage 7 found this, and its long-run script cleared the folder first. That script is not in the repository either.
  - Done when spec_traces.ts writes the schema at the start of each recording run, or refuses a schema that differs from the model's.
- [ ] K8. Rule runs that pass under load.
  - About 7 of the 13 desktop rule runs of stage 7 had 1 to 4 failures that passed when run alone (M3, M25, M27, M28, M38, M42, M58). Most were the 5 s limit of vitest files such as notification.test.ts, and 30 s limits in recorded specs.
  - Each rerun cost the builder 5 to 10 minutes. Waiting for checks took about 68% of the stage's wall time (the analysis, section 4).
  - Change: list the files that failed under load in documentation/debugging.md, and give each a longer limit or a fix for the wait it times out on. The drag test of typed_values.spec.ts is a todos.md item of its own.
  - Done when two desktop rule runs in a row, on a machine that is building at the same time, have no failure that passes alone.

## Open items the stage recorded

- [ ] K9. Grow the `trace` form as question 32 proposes, which is the decision of B12 (J44 in the stage 4 file is the same need).
  - It would let `trace.quiet-refusal` decide on touch, which it cannot do today because the recorder does not say what took a tap on a disabled control (M57).
- K10. Folded into K9.
- [ ] K11. `paint.quiet-press.start` and `.away` decide nothing on touch. They need a press that the app settles before the release, and in a finger's session the moves follow the press within the same frames (M40, M42). The sessions spec covers what they ask for with its cancelled gestures.
  - Change: either a touch session that holds the finger still until the app settles before it moves, or a settlement in the touch rule set that names the sessions spec as the evidence and drops the two rules on touch.
  - Done when each of the two rules has a decided result in paint.touch-trace-findings.txt, or has a settlement in paint.touch-transform.txt.
- [ ] K12. `doc.unsaved` and `lastRefusal` on tools that are not edits. The owner agreed the change on 2026-12-21. The todos.md item that starts "paint: `withAttemptWrites`" holds what to change.
