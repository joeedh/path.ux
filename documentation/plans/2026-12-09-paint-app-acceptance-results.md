# Paint app stage 4: the acceptance checks carried out

- The results of the 15 checks in section 7 of [the checks](2026-12-05-paint-app-stage-4-checks.md), one section for each row.
- A check passes when the thing was done and its result written down, whichever way the result went.
- Tests named here are in `playwright/paint/` unless a path says otherwise. The new ones are in `uxmodel_acceptance.spec.ts`.
- A test with "planted" in its name changes the app inside the test page only, and its trace is left out of the views.

## 2. A brush kept across a mode switch

- **The slot rule holds on a trace that leaves the mode and comes back: done.**
  - Test: "row 2: a recorded leave and return holds the brush and the shape tool". The session picks the second brush, then presses V, E, B, V, B over the canvas.
  - Result: `paint.brush-kept-by-paint-mode` is `observed`, compared at 2 inputs. `paint.tool-kept-by-shape-mode` is `observed`, compared at 1 input, with 1 more that had nothing to compare with (the first V).
- **A test build that resets the slot on the switch makes it `violated`: done, for both slots.**
  - Test: "row 2, planted: a mode switch that resets the brush on entering its mode", and the same for the tool. The plant wraps `toolmode.set` in the page.
  - Result: `violated` at the first return in each (B for the brush, V for the tool). The second return compares with the reset value and holds.
- **Review 60's case: done, and it goes against the language.**
  - Test: "row 2, planted: the brush reset after an undo wrote it in shape mode (review 60)". The session runs New Brush, V, Ctrl+Z and B, with the brush reset planted.
  - Result: `unverified`, with no input compared. The undo's declared write of the owned slot ends the comparison, so the planted reset goes unseen. This is the gap that the review-rules document records for `own` (section 6).
