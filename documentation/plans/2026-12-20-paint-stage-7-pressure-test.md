# Pressure test: paint's mobile rules (stage 7)

- Plan under test: [2026-12-20-paint-stage-7-mobile-rules.md](2026-12-20-paint-stage-7-mobile-rules.md),
  uncommitted, read against master 45d6e89d on 2026-12-20.
- Method: every file, function, spec, project, view and command the plan names was read. No
  Playwright run, no code change.
- Findings are ranked by severity. Each one gives the evidence and a proposed change to the plan.
- Short version: the transform predictions are right. The gaps are in what the gate can see, in
  where waivers live, and in how little touch evidence the plan collects.

## What held up

- `toTouch`, `transformText`, `TouchOptions` and the five actions are as described
  (scripts/uxmodel/transform.ts:11-22, 135-232).
- `TOUCH` lacks `key:*`, `hover` and `wheel` and assumes the left button with no modifiers
  (scripts/uxmodel/library.ts:17-21). The pointer events are the seven listed
  (scripts/uxmodel/machine.ts:123).
- The rule counts are right: 12 house rules (house_rules.ts), seven trace rules
  (uxmodel_rules.ts:178-226), four route rules, two trace rules, seven `enabled` rules and
  `paint.target-size` from the review (uxmodel_rules.ts:93-170), eleven custom rules
  (uxmodel_rules.ts:292-302), and 16 route waivers and 8 key waivers (uxmodel_rules.ts:237-270).
- The predicted moves are what the code does:
  - both `min-target` rules become `changed`, so `touch.min-target` is not added;
  - `house.no-dead-bindings` and `house.no-borrowed-keys` are dropped;
  - the two `consistent-chords` rules and the three hotkey-only route rules become `judgement`;
  - every custom rule becomes `judgement`;
  - `house.unique-keys` and the `enabled` rules fall through to the default branch;
  - no trace rule names an event that touch lacks;
  - `touch.toolbar-fits` and `touch.quiet-press` are added.
- The 16 route waivers come back as judgements. The 8 key waivers are not logged because their
  rule was dropped (transform.ts:147-158).
- `TraceState` holds no open scopes (scripts/uxmodel/trace.ts:41-67). `sameShape` exists
  (scripts/uxmodel/same_shape.ts:27). `measuredSizes` exists (scripts/uxadapter/sizes.ts:38).
  `side.chrome` exists (scripts/uxadapter/side.ts:78-81).
- `gotoApp` adds `?mobile=1` on `Mobile Chrome` (playwright/paint/spec_traces.ts:122-126), and
  `chooseMobile` honours it (paint/core/shell.ts:5-14). The `Mobile Chrome` `testMatch` lists 14
  phone specs (playwright.config.ts:52-56).
- The slider-name clipping is CSS `text-overflow` (scripts/widgets/numslider/trigger.ts), so a
  `scrollWidth` against `clientWidth` test can see it.

## High

### H1. The gate never runs the desktop rule set

- **Evidence.** The two desktop model specs in the gate do not run `paintDesktopRules`.
  - `uxmodel_schema.spec.ts` writes only paint.schema.txt (line 32).
  - `uxmodel_snapshots.spec.ts` writes paint.sizes.txt and paint.findings.txt (lines 36-37) from
    `runRules`, which is the house rules plus the `Selection` rules (uxmodel_run.ts:33-40).
  - `paintDesktopRules` runs only in `uxmodel_trace_run.spec.ts`, which writes
    paint.trace_findings.txt and paint.review_findings.txt (lines 21-49), and in the review and
    pin specs. `uxmodel_trace_run.spec.ts` is skipped unless `UXMODEL_TRACE_RUN=1` (line 22), and
    it reads traces that an earlier `UXMODEL_RECORD_SPECS=1` run wrote.
- **Consequences.**
  - Step 3 changes `ROUTE_WAIVERS` and how `paintDesktopRules` is built. No desktop view in the
    gate can show the effect of that change.
  - "The desktop does not change by accident" (plan lines 109-110) names three views and leaves
    out the two views that the desktop rule set writes.
  - The criterion in step 9, "the desktop rule set passes on the desktop reading", has no command
    behind it.
  - Line 94-95 also says the schema spec writes the "sizes and findings views". It does not.
- **Proposed change.**
  - Add paint.review_findings.txt and paint.trace_findings.txt to the list of views that must not
    change by accident.
  - Add the two-pass pipeline to the gate at the end of each step, at step 9 and at step 11:
    first the paint suite on `chromium` with `UXMODEL_RECORD_SPECS=1`, then
    `UXMODEL_TRACE_RUN=1 pnpm exec playwright test playwright/paint/uxmodel_trace_run.spec.ts --project=chromium`.
    Name documentation/uxrecorder.md as the procedure.
  - Correct the description of the schema spec.

### H2. The new touch specs will also run on `chromium`

- **Evidence.**
  - The `chromium` project has no `testMatch` (playwright.config.ts:38-41), so it runs every
    spec, the phone specs included. The stage 6 record says phone_probes.spec.ts runs "in the
    chromium and Mobile Chrome projects" (2026-12-18-paint-mobile-shell-record.md:32).
  - `gotoApp` adds `?mobile=1` only on `Mobile Chrome`. On `chromium`, uxmodel_touch.spec.ts
    would load the reader page without the flag. `chooseMobile` then decides from
    `(pointer: coarse)`, which depends on `test.use({ hasTouch, isMobile })`.
  - The result would be one of two faults. The desktop shell is measured into the touch views,
    or both projects write and compare the same view files. Under `UPDATE_VIEWS=1` that means two
    writers to one file.
  - The step gate's "whole paint suite on chromium" would hit this on its first run.
- **Proposed change.**
  - uxmodel_touch.spec.ts and uxmodel_touch_sessions.spec.ts skip themselves unless
    `test.info().project.name === MOBILE_PROJECT`. Alternatively, add a `testIgnore` for them on
    `chromium`.
  - Either way, pass `?mobile=1` explicitly in the URL, as the phone specs do
    (phone_shell.spec.ts:37).
  - The plan should also say that the `chromium` paint run already covers the phone specs, so a
    builder does not read a phone-spec failure there as a desktop regression.

### H3. Waivers live on the model, so a touch-only waiver with its own reason cannot sit beside the desktop one

- **Evidence.**
  - `waiveRoutes` puts `ROUTE_WAIVERS` and `KEY_WAIVERS` on the model (uxmodel_rules.ts:273-277),
    and `readSchema` calls it on every reading (uxmodel_run.ts:26-30).
  - `check` reads `model.waivers` (check.ts:416, 470). The `waivers` field of a `RuleSet` is used
    only by `toTouch`'s log.
  - `Model.waive` treats a second waiver for the same rule and subject as a conflict to settle,
    with the headline "two different waivers name the rule …" (model.ts:676-685).
  - The plan's step 3 asks for a waiver with `profiles: ["touch"]` "where the reason differs"
    (line 371-372). That second waiver for the same subject is exactly the conflict above.
- **Proposed change.** Choose one of these and write it into step 3:
  - each subject gets one waiver with `profiles: ["desktop", "touch"]` and a reason that covers
    both shells; or
  - `readSchema` takes the shell, and a phone reading applies a touch waiver list instead of the
    desktop one.
  - In both cases, step 3 then runs the H1 pipeline so that the desktop sees the change.
- **What already works.** A desktop waiver with no `profiles` stays silent under the moved set:
  it neither waives anything nor is reported stale, because `judgedFor` is false when `movedFrom`
  is set (check.ts:536-540). Letting the four nudge waivers lapse needs no code.

### H4. Too little touch trace evidence, so "no violated finding" is nearly free

- **Evidence.**
  - Custom rules over a trace return nothing when there is no trace. `settled(undefined)` is
    empty (uxmodel_rules_custom.ts:186-187), and `brushSettingsUndoAlike` loops over `trace ?? []`.
  - Results drawn from missing evidence become `unverified` (check_custom.ts:166-178).
  - Step 7 records only scroll, cancel and second-finger sessions. On the phone, the nine trace
    rules (the seven trace rules, `paint.refusal-clears` and `paint.new-keeps-unsaved-work`) and
    the trace-tier custom rules get almost no input.
  - Step 9's "touch sessions conform to the same machine tables" would rest on `touchCancel`
    sessions alone. Strokes, shape drags, the marking menu, sliders and pinch would never be
    recorded through to their release.
  - The recording route that could supply this evidence is desktop-only:
    - `gotoApp`'s recording branch loads `READER_PAGE` with no flag (spec_traces.ts:127-146);
    - it caches one module-level `schema` for every spec;
    - `MAPPED` has only the two desktop pages (spec_traces.ts:18).
- **Proposed change.**
  - Add a step, or extend step 7, so that the 14 phone specs are recorded on `Mobile Chrome`.
    The recording branch then loads the reader with `?mobile=1` and caches a schema for each
    project. The traces are run as a touch counterpart of uxmodel_trace_run.spec.ts with
    `paintTouchRules`, into a view such as paint.touch-trace-run.txt.
  - The plan's own question (line 316-318, whether phone traces feed the desktop set) becomes a
    requirement: traces are kept apart by project.
  - Tighten "Done when": every trace rule of the touch set has at least one `observed` finding on
    touch, or a log entry saying why it cannot.

### H5. Step 9's test, and possibly the routes cross-check, read files that git ignores

- **Evidence.**
  - The schema JSON is written to paint/artifacts/uxmodel/paint.schema.json
    (uxmodel_schema.spec.ts:31), and `artifacts/` is ignored by git (paint/CLAUDE.md, Folders).
  - A vitest test that reads it fails on a clean checkout, or depends on an earlier Playwright run.
    That breaks "every commit on master passes `pnpm run test`" (root CLAUDE.md, Git history).
  - The routes cross-check in step 6 needs the phone model's routes, so it has the same problem if
    it is written as a vitest test beside tests/paint/touch_routes.test.ts.
- **Proposed change.**
  - Make both comparisons Playwright specs that read the two models in the same run. One option
    is a reader page with the desktop shell and one with `?mobile=1`, compared with `sameShape`.
  - Alternatively, compare the committed text views (paint.schema.txt and paint.touch-schema.txt)
    section by section in vitest.
  - State which, and run it on `Mobile Chrome` only.

## Medium

### M1. The DropBox fault is already fixed; step 1 and question 14 are stale

- **Evidence.** a1023480 ("L7: a finger's press on a button arms it, and its release acts") fixed
  the `DropBox` scroll fault.
  - It is recorded at 2026-12-18-paint-mobile-shell-record.md:21-31.
  - It is pinned by phone_probes.spec.ts and tests/buttonPressArms.test.ts.
  - `DropBox` extends `OldButton` (scripts/menu/dropbox.ts:18).
  - b9f8d21d then did the same for `IconButton`.
- **Proposed change.**
  - Change "What exists today" (line 64) and step 1 (lines 346-347) to say the fault is fixed and
    pinned.
  - Reword question 14 to cover a widget the scroll sessions find that is not on the `Button`
    path, or drop the question.
  - `touch.scroll-runs-nothing` still has value as the model's statement of these fixes.

### M2. The open-scope change touches more than trace.ts

- **Evidence.** `TraceState` is filled by the recorder in scripts/uxadapter/recorder_state.ts
  (lines 42-67, with `present` built from the snapshot). It is written to JSON in
  scripts/uxmodel/json_trace.ts (lines 15-34) and compared in trace_values.ts.
- **What else is unknown.** The touch sheets reuse the `paint_properties` and `paint_layers` areas
  (properties_editor.ts:41, layers_editor.ts:53). Whether opening a sheet shows up in a snapshot's
  `openScopes` at all, or only as `phone.sheet`, which is listed unbound, is not established.
- **Proposed change.**
  - Name recorder_state.ts, json_trace.ts and trace_values.ts in step 7, and list the change as an
    adapter change as well as a checker change.
  - Step 4 checks that opening a sheet appears in `openScopes`, or in a term the trace already
    holds. If it appears in neither, `touch.scroll-runs-nothing` cannot see a sheet that opens on
    a scroll; record that in the language record.

### M3. `touch.target-spacing` as written fails the shell's own nested controls and is stricter than WCAG

- **Evidence.**
  - WCAG 2.5.8 draws a circle of 24 px diameter on each undersized target and asks that it not
    intersect another target or its circle. The analogue at 44 px is a circle of radius 22. The
    plan asks for "no other control within 44 px of its centre" (line 278), a radius of 44, twice
    as strict.
  - "Two pressable controls … do not overlap" fails every nested control:
    - the main bar's tiles hold an `iconbutton` (main_bar.ts:177, 216);
    - the tile itself takes clicks (tile.ts:79);
    - a Layers row holds its eye toggle.
- **Proposed change.**
  - Use the WCAG circle method at a 22 px radius.
  - Exempt a control drawn entirely inside another whose press it shares, or define overlap only
    between controls that are not nested.
  - Update owner question 12 to match.

### M4. `touch.canvas-pick-slop` at 22 px will fail today, and the measurement already exists

- **Evidence.**
  - The reader page already measures each shape's press target (`shapeTargets`,
    paint/uxmodel/page.ts:77-132).
  - The snapshot spec pins the result at 12 px: `PICK_TOLERANCE` is 6 px on each side, at any zoom
    (uxmodel_snapshots.spec.ts:625-632, citing canvas_editor.ts:38, 263).
  - A 22 px slop is therefore a certain violation, and raising `PICK_TOLERANCE` moves the desktop
    pin and paint.sizes.txt.
- **Proposed change.**
  - Measure the slop with `shapeTargets` in the touch spec rather than with presses.
  - Predict the violation in the plan.
  - Have step 8 make the tolerance depend on the shell (from paint/core/theme.ts), so the desktop
    pin is untouched, or log the desktop change on purpose.
  - Add language question 20 to the language record's seed for this rule.

### M5. Question numbers point at two different lists

- **Evidence.**
  - The plan writes "(question 2)", "(question 9)", "(question 11)" and "(question 12)" meaning
    its own owner questions (lines 244, 315, 185, 279).
  - The language record is told to cite "numbers from the questions file". In that file, 9 is
    Migration, 11 is the fixture tier and 12 is tool-button disabling
    (2026-12-03-ux-model-language-questions.md:26, 39, 40).
- **Missing references.** These language questions bear directly on this stage and are not cited:
  - 13, state with no datapath (the command sheet's pins, `phone.sheet`);
  - 14, uncovered handlers (the callback controls);
  - 24, rules that count controls (`touch.toolbar-fits`);
  - 26, rules that conflict.
- **Question 26 in detail.** It records that the prototype's toolbar limit and "Select All the
  same way in both editors" could not both be met by the obvious fix. That is the pair
  `touch.toolbar-fits` plus `touch.select-all-same-place`.
- **Proposed change.**
  - Number the owner questions O1 to O14 and the language ones L1 to L37.
  - Seed the language record with L13, L14, L24 and L26.
  - Note the L26 risk under owner question 5.

### M6. `touch.toolbar-fits` counts across every state of a scope, not one drawn row

- **Evidence.**
  - Every `tool(...)` button gets the role `tool-button` (scripts/uxadapter/build_controls.ts:79-83).
  - `checkMaxControls` counts by scope over the whole model, and narrows only by presence
    conditions (check_nodes.ts:68-110).
  - More's footer adds four nudge `tool` buttons (shape_actions.ts:180-189).
  - If the action bar, More and the picker share a scope, the count is well over 5, whatever the
    action bar holds. That undercuts the rationale of owner question 2.
- **Proposed change.**
  - Step 5 lists the per-scope `tool-button` counts in paint.touch-findings.txt and predicts them.
  - Owner question 2 asks which scopes the limit should apply to, and cites L24.

### M7. The help picker has no lookup the page can call

- **Evidence.**
  - The picker is a modal tool started by a press (scripts/screen/tooltip_viewer.ts:138-190).
  - Its lookup is `pickDescribed(x, y)` (tooltip_viewer.ts:19, 265-269). The `pathux` barrel does
    not export it, and paint/CLAUDE.md rule 10 treats a deep import as a library fault.
  - phone_help.spec.ts drives the picker with real touches instead (lines 13-23).
- **Proposed change.** Choose one of these for step 6:
  - drive touches as phone_help.spec.ts does, which is slow over every control; or
  - export `pickDescribed` and its text lookup as a library commit. The barrel rule in the root
    CLAUDE.md applies, so this is a deliberate public addition and needs the owner's approval.

### M8. "Phone states in read.ts" would shift the desktop state indices

- **Evidence.**
  - `paintStates` is one array, and its "two canvases" state calls `splitArea` (read.ts:32-51).
  - The snapshot spec enters the states by index, against a hard-coded list of four names
    (uxmodel_snapshots.spec.ts:281-286).
  - `paintDeclarations` is a constant object (declarations.ts:531), and `readApp` takes one
    `declare` (read_app.ts:51), so "merges them only when the touch shell is running" needs code
    that chooses.
- **Proposed change.**
  - Add a separate `phoneStates`, `enterPhoneState` and `paintDeclarationsFor(shell)`, and choose
    between them in `readPaintModel` by `state.mobile`.
  - Leave `paintStates` untouched so the desktop views cannot move.

### M9. Custom rules "kept as written" that are predictably not

- **`paint.typed-value-steps`** reads key events by design: `END_KEYS` and `"key "` inputs
  (uxmodel_rules_custom.ts:276, 311, 347). On Android a soft keyboard often sends `Unidentified`
  keys, so the rule may never fire. Settle it now (owner question 6) rather than leaving it to the
  builder's reading.
- **`paint.blur-hides-color`** hard-codes `paint_properties/prop:tools.brushes[n].color` (line
  634). It speaks on the phone only in a state with the Properties sheet open on the brush tab and
  a blur brush active. Add that state to step 4, or it is silently empty.
- **`paint.distinct-names`** sees only controls with a meta tag, through `side.text`. It is
  partial until step 4's openers land, which is worth one line in step 3.

### M10. Gate cost

- **Evidence.**
  - Every commit runs build, typecheck, the unit tests, the snapshot spec (its own timeout is 600
    s, uxmodel_snapshots.spec.ts:259), the schema spec, and from step 5 one or two touch specs.
  - Step 8 is one commit per change.
  - Each step also ends with two full paint suites, and after H1, the record-and-run pipeline as
    well.
- **Proposed change.** Keep every check, but say which run when:
  - every commit runs the unit gate and the specs whose views the commit can move;
  - a commit that touches paint/core/theme.ts, layout or a library widget also runs both desktop
    model specs;
  - the full suites and the H1 pipeline run at each step's end.
  - This is the owner's call; ask it as a question.

### M11. Step 4 changes the shell before the starting score exists

- **Evidence.**
  - Meta tags on the callback controls (step 4) change what the model reads, so step 5's
    "starting score" already includes them.
  - The log form requires a finding for each change (lines 133-143).
- **Proposed change.**
  - Log step 4's changes as kind "model description" with "Finding: none, step 4 describes the
    shell".
  - Say in step 5 that the starting score is of the described shell.

## Low

- **L1. `house.every-command-is-visible` never counted a hotkey.**
  - Evidence: its `anyOf` is `["menu", "button"]` (house_rules.ts:17-22), so line 296-297 is
    wrong. The rules that lose the hotkey under `TOUCH` are the `Selection` action routes, whose
    `anyOf` is hotkey, menu or button (library.ts:44-53). The transform keeps them with the note
    "names a hotkey, which the touch profile stops counting".
  - Proposed change: say so, and predict those findings for both claims, `paint_canvas` and
    `paint_layers` (paint.schema.txt:525, 531).
- **L2. The paint model has no guarantees.**
  - Evidence: paint.schema.txt has no guarantee line. `rulesFor` adds `model.guarantees`
    (check.ts:83), which is empty here.
  - Proposed change: drop "and the guarantees" from lines 38 and 176, or say that the list is
    empty.
- **L3. The plan is 34,767 bytes.**
  - Evidence: folding step 0's verdicts into it will pass the 35 KB limit.
  - Proposed change: link this file and put only the verdict list in the plan.
- **L4. `paint.target-size` and `house.min-target` measure the same thing.**
  - Evidence: the plan proposes dropping `house.min-target`. `checkMinTarget` with the measured
    sizes reports each control under each rule, as the plan says.
  - Proposed change: none. The settlement is sound, and the log entry should say the transform
    produced two identical rules.
- **L5. `touch.chrome-follows-owner` counts chrome; it does not identify it.**
  - Evidence: `side.chrome` holds per-state counts by sort (controls.ts:161-186, side.ts:78-81),
    and only for the states `readApp` enters.
  - Proposed change: the before and after states must both be `readApp` states, for example
    "Layers sheet open" and then "Layers sheet closed again". Say so in step 4. The stage 6
    border fault changes a count, so the rule can catch it.
- **L6. The viewport for question 10.**
  - Evidence: Pixel 5's viewport is already 393 × 727, so the `test.use` is redundant but
    harmless.
  - Proposed change: a 360 × 640 state needs its own page or `setViewportSize` and a rebuilt
    layout. Name which.

## Owner questions: are they the right ones?

- **Q1 (44 px), Q4, Q6, Q11 and Q13:** right, and the recommendations are sound. Q6 should add
  `typed-value-steps` (M9).
- **Q2:** rest the recommendation on the per-scope counts (M6), not on the action bar.
- **Q3:** sound. The transform's `touch.quiet-press` would flag every gesture that starts on the
  press, as stage 4's D2 found.
- **Q5:** note the L26 conflict with the toolbar limit (M5).
- **Q7:** sound. The bound-value waivers need a touch route to name, and H3 decides how they are
  written.
- **Q8:** sound as framed.
- **Q9:** the change is in uxadapter as well (M2).
- **Q12:** correct the radius and the nesting (M3).
- **Q14:** stale (M1).
- **Missing questions:**
  - which gate tier runs per commit (M10);
  - whether `pickDescribed` may join the public API (M7);
  - whether paint's pick tolerance may differ by shell (M4);
  - whether phone specs are recorded for trace evidence, which changes `gotoApp` (H4).
