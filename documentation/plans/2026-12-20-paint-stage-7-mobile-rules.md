# Plan: paint's mobile rules (stage 7)

Status: **written 2026-12-20 and pressure-tested the same day. Built 2026-12-21, and on master since
that day.** Every step below has
its own status line, and the builder updates it as the work goes.

- Parent: stage 7 of [the integration plan](2026-12-04-paint-app-integration.md).
- The rule set, the predicted transformation, the touch-only rules and how each is measured are in
  [the companion file](2026-12-20-paint-stage-7-rules.md). This file holds the steps, the gate, the
  records and the owner questions.
- Builds on [the touch shell plan](2026-12-18-paint-mobile-shell.md) (stage 6), its
  [record](2026-12-18-paint-mobile-shell-record.md) and
  [the analysis of how its builder used the model](2026-12-19-paint-stage-6-ux-model-use.md).
- The language: [3.8 Input profiles](2026-12-03-ux-model-language-core-2.md). Questions of the
  language are cited as LQ and a number, from
  [the questions file](2026-12-03-ux-model-language-questions.md). Owner questions are O1 to O18,
  at the end of this file.
- The prototype's touch test: "The mobile test" in [the prototype plan](2026-12-03-ux-model-prototype.md).
- [The pressure test](2026-12-20-paint-stage-7-pressure-test.md), with what it changed listed at the
  end of this file.

## What stage 7 asks for

- Move the paint app's desktop rule set to touch with the prototype's transformation, and settle by
  hand each rule the transformation hands to a person.
- Add the rules that only matter on touch, with sizes that the host measures on a phone.
- Change the touch shell until the rules pass. Keep a log in the repository of each change and the
  finding that asked for it.
- Check whether one model serves both shells.
- Record what the language could not say.

## What exists today (read on 2026-12-20, master 45d6e89d)

- **The transformation** is `toTouch(rules, { minTarget, maxToolButtons })` in
  scripts/uxmodel/transform.ts. It sorts each rule into `kept`, `changed`, `dropped`, `judgement`
  or `added`, logs a reason for each, and puts the `TOUCH` profile on the result.
  tests/uxmodel/mobile.test.ts runs it on the prototype's mock app.
- **The `TOUCH` profile** (scripts/uxmodel/library.ts:17) lacks `key:*`, `hover` and `wheel`. The
  pointer events a machine can name are `press`, `release`, `move`, `hold`, `cancel`, `hover` and
  `wheel` (scripts/uxmodel/machine.ts:123). No event names a second finger or Back.
- **The desktop rule set** (`paintDesktopRules`) runs only in the trace run, which needs an earlier
  recording run (the companion file, "The desktop rule set today"). The snapshot spec runs a smaller
  set into paint.findings.txt.
- **The model reads only the desktop.** paint/uxmodel/read.ts has one list of four desktop states,
  and `paintDeclarations` (paint/uxmodel/declarations.ts:531) declares no scope of the touch shell.
- **The `uxmodel_*` specs run on `chromium`.** The `Mobile Chrome` project lists 14 phone specs and
  no model spec. `chromium` has no `testMatch`, so it runs every spec, the phone specs included.
- **Sizes** are the shorter side of each drawn control's `getBoundingClientRect`
  (scripts/uxadapter/snapshot.ts:390-406), placed in the schema by `measuredSizes`
  (scripts/uxadapter/sizes.ts).
- **Controls the model cannot see.** These touch controls run plain callbacks and carry no meta tag:
  the Tool tile and the two sheet tiles (main_bar.ts), a sheet's chevron and close (sheets.ts), More,
  Edit in Properties, the Commands button (top_bar.ts), and the command sheet's stars, chips and
  search.
- **`TraceState`** (scripts/uxmodel/trace.ts:41) holds no open scopes. `phone.sheet` is a read-only
  datapath that the schema lists as unbound.
- **Fixed since stage 6's analysis:** a scroll that starts on a `DropBox` no longer opens it (L7,
  a1023480), nor on an `IconButton` (b9f8d21d). Both are pinned by specs.
- **Stage 6 faults that a touch rule could state:** a screen border left drawn after its sheet
  closed, slider names cut to "Ra…", and a help picker that showed nothing on a tile's word.

## Ground rules

- **Worktree.** Branch `paint-stage-7`, in a worktree beside the repo at `../path.ux-paint-stage-7`.
  Land by rebase and `git merge --ff-only`, as the root CLAUDE.md says.
- Never run `git stash` in any form. Never initialise submodules recursively. Never edit
  C:/dev/coredcc or C:/dev/UberTopo.
- **Read before designing.** scripts/uxmodel/, scripts/uxadapter/, paint/uxmodel/,
  tests/uxmodel/mobile.test.ts, playwright/paint/uxmodel_rules.ts, uxmodel_rules_custom.ts,
  documentation/uxadapter.md, documentation/uxrecorder.md, this plan and its companion file. A
  builder whose context is compacted carries the ground rules and the gate into its summary.
- **Files stay under 35 KB.** Touch rules go in playwright/paint/uxmodel_rules_touch.ts and
  uxmodel_rules_touch_custom.ts. The touch shell's declarations go in
  paint/uxmodel/declarations_phone.ts.
- **Comments.** Temporary comments carry `CLAUDENOTE:` and are gone by step 12.
- **paint/CLAUDE.md applies**: commands are ToolOps with toolpaths, drags are modal ToolOps,
  colours and sizes come from paint/core/theme.ts, and the library is imported as `"path.ux"`.
- **Screenshots.** A screenshot taken to check the shell is pushed to the artifact viewer with the
  `push-artifact` skill, and the log entry links it.

### The gate

The owner decided the gate on 2026-12-20 (O15). It depends on what a commit touches. Playwright runs
one at a time, never two at once, and `pnpm run build` comes before any Playwright run.

- **The UX model checker runs on every commit, desktop and touch.** The checker is the `uxmodel_*`
  Playwright specs:
  - on `chromium`: `uxmodel_schema.spec.ts` (writes paint.schema.txt) and
    `uxmodel_snapshots.spec.ts` (writes paint.sizes.txt and paint.findings.txt);
  - on `Mobile Chrome`, once they exist: uxmodel_touch.spec.ts, uxmodel_touch_sessions.spec.ts and
    uxmodel_two_shells.spec.ts.
- **Every log entry reports the checker.** The build agent writes in each entry what the checker
  found on that commit and what it changed because of it, including "nothing found, nothing
  changed".
- **A commit that changes only the app's own code** (paint/, tests/paint/, playwright/paint/ and the
  stage 7 documents) runs:
  - `pnpm run typecheck`, which covers paint;
  - `pnpm run lint:eslint:check`;
  - `pnpm run lint:prose`, which must report exactly 5 findings. It exits 1 at those 5, the accepted
    state, so `pnpm run lint:check` fails by design and its output is read for the count;
  - the app's unit tests, `pnpm exec vitest run tests/paint`;
  - the UX model checker, as above;
  - the playwright/paint specs for what the commit touched (a phone spec on `Mobile Chrome`, a
    desktop spec on `chromium`).
- **A commit that touches the library** (scripts/, tests outside tests/paint/, buildtools/) runs the
  full gate:
  - `pnpm run typecheck`, `pnpm run test`, `pnpm run lint:eslint:check`, and `pnpm run lint:prose`
    at exactly 5;
  - `pnpm run test:tracked` when it touches scripts/path-controller/toolsys/, pathwatch.ts, or
    widget code that runs tools;
  - the UX model checker, and the playwright/paint specs for what the commit touched.
- **The desktop rule run** runs at the end of each step, and on any commit that changes the rule set
  or its waivers (step 3 is one). It is too slow for every commit:
  - `UXMODEL_RECORD_SPECS=1 pnpm exec playwright test playwright/paint --project=chromium`;
  - `UXMODEL_TRACE_RUN=1 pnpm exec playwright test playwright/paint/uxmodel_trace_run.spec.ts --project=chromium`,
    which runs the desktop rule set into paint.review_findings.txt and paint.trace_findings.txt
    (procedure in documentation/uxrecorder.md);
  - from step 8 on, the same two runs on `Mobile Chrome`, the second with
    uxmodel_touch_trace_run.spec.ts.
  - It takes about 17 minutes: 858 s to record the paint suite on `chromium` with 4 workers, then
    158 s for the trace run (timed on master, 2026-12-20).
  - **Until step 8, phone pages are left unrecorded.** Under `UXMODEL_RECORD_SPECS=1` today, 69
    `chromium` tests fail: every test that loads `?mobile=1` (phone_*, marking_menu, slider_popup,
    tabs, help_picker), because the recording branch of `gotoApp` refuses any page but the two
    desktop ones. Step 1 makes that branch load a `?mobile=1` page without recording it. Step 8
    replaces this with the phone path (O18), and from then on those tests are recorded on
    `Mobile Chrome`.
- **Timings** (each check alone, master, 2026-12-20): typecheck 9 s, eslint 10 s, lint:prose 2 s,
  build 2 s, `uxmodel_schema.spec.ts` 33 s, `uxmodel_snapshots.spec.ts` 56 s, every playwright/paint
  spec on `Mobile Chrome` with 4 workers 72 s, `pnpm run test` about 4 minutes, `test:tracked` about
  4.3 minutes. An app-only commit therefore costs about 2 to 3 minutes, a library commit about 7 to
  12, and the desktop rule run about 17.
- The `chromium` run includes the phone specs. A phone spec that fails there is not a desktop
  regression; check it on `Mobile Chrome` first. Specs that fail under load are run alone before
  they are called faults.
- **Views.** A view changed on purpose is regenerated with `UPDATE_VIEWS=1` in the same commit, and
  its diff is read first. The commit message says why each changed line changed. A line-ending-only
  difference is restored, not committed.
- **The desktop does not change by accident.** paint.schema.txt, paint.sizes.txt,
  paint.findings.txt, paint.review_findings.txt and paint.trace_findings.txt change only where a log
  entry names the change.

### Library faults

- A fault in path.ux is fixed in path.ux in its own commit and listed in section 9 of
  [the implementation plan](2026-12-04-paint-app-implementation.md). The app does not work around it.
- A fix that changes behaviour other apps may rely on waits for the owner's approval. So does a name
  added to the `pathux` barrel, except `pickDescribed`, which the owner approved (O16). The builder
  stops, writes the fault and the proposed fix into the log, and asks.
- Changes under scripts/uxmodel/ and scripts/uxadapter/ are checker and adapter work. They are their
  own commits, and are listed in the language record rather than in section 9.
- scripts/path-controller is a submodule. Commit there on a branch named `paint-stage-7`, then bump
  the gitlink. Never move its default branch without asking.

## The two records

### The change log

- **Path:** documentation/plans/2026-12-20-paint-stage-7-log.md, created in step 1.
- **At the top:** the current counts from the touch findings views (violated, unverified, holds),
  updated with each entry.
- **One entry per change**, numbered M1, M2, …, in this form:

```md
### M7. The Layers sheet's eye toggle grows to 44 px

- Finding: `paint.target-size | paint_layers/visible:Layer/* | 20 pixels on its shorter side, under 44`
  (paint.touch-findings.txt, before this commit)
- Kind: shell change
- Change: paint/core/theme.ts, `paintlayers` record, `_mobile` toggle size
- Commit: <sha>
- After: the finding holds; no desktop view changed
- Checker: desktop specs found nothing new; touch specs cleared this finding, changed nothing else
- Notes: none
```

- **Checker** says what the UX model checker found on the commit and what changed because of it,
  on both shells, even when the answer is "nothing".
- **Kind** is one of: shell change, model description, rule settlement, waiver, library fix,
  checker or adapter change, no change.
- A change made to describe the shell rather than to fix a finding says "Finding: none, the step
  describes the shell".
- A finding that is not acted on still gets an entry, of kind "no change", with the reason.
- The finding is quoted from the view as it stood before the commit, so the entry can be checked
  against the history.

### The language record

- **Path:** documentation/plans/2026-12-20-paint-stage-7-unsaid.md, created in step 1.
- **One entry per thing the language could not say**, with what the shell does, how the plan holds it
  instead (a spec, a custom rule over a side table, nothing), and the language question it bears on
  (LQ and a number, or "new").
- Seeded in step 1 with what is known now:
  - a gesture with two fingers (pinch, and a second finger that ends a stroke): no event in 3.6
    names it;
  - Android's Back, and the order in which open things close;
  - a profile that has typing while it lacks hotkeys, and a soft keyboard that sends `Unidentified`
    keys (LQ22);
  - text cut short inside a control, and the other facts held only in side tables;
  - a popup that must leave what it acts on in view;
  - a marking menu frozen while open, and the hold time;
  - controls that open a container and run no command (LQ14);
  - state with no datapath, such as the command sheet's pins, and `phone.sheet` (LQ13);
  - targets on the canvas that are not nodes (LQ20);
  - consistency across editors without keys (LQ23), counting controls (LQ24), and rules that
    conflict (LQ26).
- Stage 8 folds this file into the language plan and the task list.

## Steps

### Step 0. Pressure test this plan

Status: **done 2026-12-20.** Findings in [the pressure test](2026-12-20-paint-stage-7-pressure-test.md);
the verdicts are under "Pressure test" at the end of this file.

### Step 1. Set up and take a baseline

Status: **done 2026-12-20** (log entries M0 and M1).

- Start from a master that holds the coordinator's regeneration of paint.trace_findings.txt and
  paint.review_findings.txt. Both had drifted unseen: they still showed `layer.move(dir=1)` at
  19.31 px, which is 20.58 px today, so `house.min-target` no longer fires there. That commit lands
  before stage 7 starts, so the baseline begins from clean views.
- Make the worktree. Run the full gate and the desktop rule run once on master's state, and the
  paint suite on `Mobile Chrome`. Write the results into the log as entry M0: pass counts, known
  flaky specs, the lint:prose count, and the state of the five desktop views.
- The baseline's desktop rule run is expected to fail 69 tests, all of them `chromium` tests that
  load `?mobile=1` and that the recording branch refuses. M0 lists them. Any other failure is a
  finding.
- Then the first commit of the stage: the recording branch of `gotoApp` (playwright/paint/spec_traces.ts)
  loads a `?mobile=1` page without recording it, so the desktop rule run passes. It is test code only
  and is logged as M1. Step 8 replaces it.
- Create the log and the language record with their seeds.

### Step 2. Run the transformation on the desktop reading

Status: **done 2026-12-20** (log entry M2).

- New file playwright/paint/uxmodel_rules_touch.ts with
  `paintTouchMoved(model, text) = toTouch(paintDesktopRules(model, text), TOUCH_OPTIONS)` and
  `TOUCH_OPTIONS = { minTarget: 44, maxToolButtons: 5 }` (O1, O2).
- A new test in uxmodel_trace_run.spec.ts (where `paintDesktopRules` already runs) writes two views
  from the desktop reading, as tests/uxmodel/mobile.test.ts does for the mock:
  - tests/uxadapter/views/paint.touch-transform.txt holds `transformText(log)` and
    `rulesText(rules)`;
  - tests/uxadapter/views/paint.touch-before.txt holds the violated findings of the moved set on the
    desktop app's snapshots and traces.
- Compare the log with "How each desktop rule moves" in the companion file. Each difference is a log
  entry, and either the prediction or the code is wrong.
- Nothing in the shell changes in this step.

### Step 3. Settle the rules the transformation hands to a person

Status: **done 2026-12-20** (log entries M3 to M23).

- Add `paintTouchRules(model, text, side)` to uxmodel_rules_touch.ts. It takes the moved set and
  applies the settlements proposed in the companion file, each with a `why` that names the decision
  and its date.
- Renewed waivers follow "How a renewed waiver is written" in the companion file: one waiver per
  subject in `ROUTE_WAIVERS`, with `profiles: ["desktop", "touch"]` and a reason that names the
  control in each shell.
- Run the desktop rule run before the commit, since the desktop rule set reads these waivers.
  paint.review_findings.txt and paint.trace_findings.txt must not change.
- paint.touch-transform.txt gains a section "settled by hand" listing each settlement.
- One log entry of kind "rule settlement" per settled rule.

### Step 4. Describe the touch shell in the model

Status: **done 2026-12-20** (log entries M24 and M25).

No shell code changes in this step. Its log entries are of kind "model description".

- **Phone states.** A separate `phoneStates` list and `enterPhoneState(ctx, i)` in
  paint/uxmodel/read.ts. `paintStates` stays as it is, since the snapshot spec enters it by index.
  `readPaintModel` picks the list by whether the touch shell is running. The states:
  - paint mode; shape mode; a shape selected (the action bar); More open;
  - the tool picker open;
  - the Properties sheet open on each tab, and on the brush tab with a blur brush active;
  - the Layers sheet open, then closed again (a pair for `touch.chrome-follows-owner`);
  - the command sheet open; the question before New.
  - There is no "two canvases" state, since the fixed layout cannot split. A state the reader cannot
    reach is measured by a phone spec instead and logged.
- **Declarations.** `paintDeclarationsFor(shell)` in paint/uxmodel/declarations.ts returns
  `paintDeclarations` for the desktop and merges paint/uxmodel/declarations_phone.ts for touch, since
  `readApp` takes one `declare`. The phone part declares scopes for the top bar, the main bar, the
  picker, More and the command sheet, and families for command rows, tiles and picker rows.
- **Open scopes.** Check whether opening a sheet appears in a snapshot's `openScopes`, or only in
  `phone.sheet`. Log the answer; step 8 depends on it.
- **`phone.sheet`.** Decide whether the sheet tiles bind it or it stays read-only and unbound, and
  log the decision. The notification row in tests/paint/notification.test.ts stops relying on a
  stand-in object if `PhoneMainBar` can be built in vitest; otherwise log why not.
- **The desktop views do not change.** Run both desktop model specs and confirm it.

### Step 5. The measurement spec and the starting score

Status: **done 2026-12-20** (log entry M26).

- Write uxmodel_touch.spec.ts as described under "How the host measures" in the companion file:
  `Mobile Chrome` only, an explicit `?mobile=1`, the 360 × 640 describe, and the side tables.
- Run the moved and settled set of step 3 on the phone reading. Commit paint.touch-schema.txt,
  paint.touch-sizes.txt and paint.touch-findings.txt.
- This is the starting score of the shell as built and as step 4 described it. The log records its
  counts, and the `tool-button` count per scope that O2 needs.

### Step 6. Tag the openers

Status: **done 2026-12-20** (log entry M27).

- Give each callback control listed under "What exists today" a meta tag, using the form the menu
  bar's openers already have (`menu/open:menu.Edit` in paint.sizes.txt) if it fits a control that
  opens a sheet or a popup.
- If it does not fit, the new form is a library commit, and the gap goes in the language record.
- These are the first shell changes. Each is logged as "model description" with "Finding: none, the
  step describes the shell", and the views are regenerated.

### Step 7. Add the touch-only rules

Status: **done 2026-12-21** (log entries M28 to M37).

- First, the library commit that exports `pickDescribed` and its text lookup from scripts/pathux.ts
  (O16, decided), listed in section 9. The barrel rule in the root CLAUDE.md applies: check that no
  other name joins the public surface.
- Then one commit per rule, in this order: `touch.target-spacing`, `touch.reached-at-centre`,
  `touch.names-not-clipped`, `touch.help-everywhere`, `touch.chrome-follows-owner`,
  `touch.canvas-pick-slop`, `touch.select-all-same-place`, `touch.press-restores-on-cancel`.
- Each commit regenerates paint.touch-findings.txt. The log gets one entry per rule, with the count of
  findings it added.
- Nothing in the shell changes in this step. Fixes come in step 9.

### Step 8. Touch traces

Status: **done 2026-12-21** (log entries M38 to M42).

- The open-scope change to `TraceState`, the recorder (recorder_state.ts), the JSON form
  (json_trace.ts) and the comparison (trace_values.ts), with unit tests. One commit.
- uxmodel_touch_sessions.spec.ts with the scroll, cancel, second-finger and whole-gesture sessions,
  and its view paint.touch-trace-findings.txt. Rule `touch.scroll-runs-nothing`.
- The recording of the 14 phone specs on `Mobile Chrome` (O18, decided), as "Recorded phone specs"
  in the companion file describes: `gotoApp`'s recording branch gains a phone path that loads the
  reader with `?mobile=1`, caches a schema per project, and writes traces in a folder per project.
- uxmodel_touch_trace_run.spec.ts and its view paint.touch-trace-run.txt.
- Check that the desktop trace views do not change, which shows the phone traces stay apart.

### Step 9. Change the shell until the rules pass

Status: **done 2026-12-21** (log entries M43 to M53).

- Take the violated findings in the touch views one at a time. For each, decide:
  - the shell is wrong: change it (theme sizes, layout, widget use);
  - the description is wrong: change the declarations;
  - the rule is wrong or too blunt: settle it, with a reason, and ask the owner if the settlement
    lowers a demand;
  - the library is wrong: fix it in path.ux in its own commit, list it in section 9, and ask first if
    other apps may rely on the behaviour;
  - accepted: a waiver for touch, with its reason.
- Predicted: `touch.canvas-pick-slop` fails, since a line's target is 12 px. The fix (O17, decided)
  moves `PICK_TOLERANCE` into paint/core/theme.ts with 6 px on the desktop and a `_mobile` value of
  22 px, so the desktop pin stays at 12 px.
- One commit per change. Each commit gets its log entry before the next change starts.
- Use the frontend design skill (`frontend-design:frontend-design`) for any change to how the shell
  looks, and check paint/documentation/design.md first.
- A desktop view that changes is either intended and logged, or the change is undone.
- Done when no touch view has a violated finding.

### Step 10. One model, two shells

Status: **done 2026-12-21** (log entry M54). The answer is partial: a yes with two commands as exceptions.

- **The test.** A new spec, uxmodel_two_shells.spec.ts, on `Mobile Chrome` only, reads the model
  twice in one run: from the reader with `?mobile=0` (the desktop shell) and with `?mobile=1`. Both
  schemas are read back from JSON and compared in the spec, so no unit test reads a git-ignored file.
  - Must be equal: commands, terms and their types, kinds, machines and their rows, keymaps,
    `Selection` claims. Compared with `sameShape` (scripts/uxmodel/same_shape.ts).
  - May differ: scopes, nodes, families and surfaces, since each shell owns its chrome.
  - The same spec compares the phone model's routes with paint/editors/phone/routes.ts.
- **Yes** means all of these hold:
  - one declarations module (with its phone part) describes both shells, and no command, term or
    machine is declared twice;
  - the two schemas are equal on the list above;
  - the desktop rule set passes on the desktop reading, through the desktop rule run, with its
    views unchanged except where the log names an intended change;
  - the touch rule set passes on the phone reading;
  - recorded desktop traces and recorded touch traces both conform to the same machine tables.
- **No** means at least one of these:
  - a shell needs its own declaration of a command, term or machine;
  - a machine row must differ between shells;
  - a fix demanded by one rule set breaks the other, with no change that satisfies both.
- **Partial** is a yes with listed exceptions, each named with the log entry that forced it.
- The prototype's mock got a yes. Record the answer for paint in the log's summary and in the
  integration plan.

### Step 11. Records

Status: **done 2026-12-21** (log entry M58).

- The language record is complete: every gap the steps met has an entry.
- The integration plan's stage 7 gets its status, links to this plan, the log and the language
  record, and the answer of step 10.
- Section 9 of the implementation plan lists each library fix with its commit.
- documentation/debugging_touch.md gets an entry for any fault that took more than one try.
- todos.md: items found and not done.

### Step 12. Review and land

Status: **the part inside the worktree is done 2026-12-21** (log entries M55 to M58). Landed on
master 2026-12-21. The owner's last three answers are in M59.

- An agent with fresh context reads the log against the commits: does each entry's finding appear in
  the view before its commit, and is it gone after.
- Remove every `CLAUDENOTE:` comment.
- Rebase on master, run the full gate and the desktop rule run on both projects, and fast-forward
  master.
- The planning session copies the builder's transcript to paint/artifacts/transcripts/, since the
  owner wants to analyse this stage.

## Done when

- No touch view has a violated finding, and each unverified one has a log entry.
- Every trace rule of the touch set has at least one finding from a touch trace that is not
  `unverified`, or a log entry saying why none can exist.
- Every settlement in step 3 has the owner's confirmation, or the owner's other answer.
- The five desktop views are unchanged, or each change has a log entry.
- Step 10 has an answer with its evidence.
- The log, the language record, section 9 and the integration plan are up to date.

## Questions for the owner

### Decided by the owner (2026-12-20)

Each answer below follows the recommendation the question carried, unless it says otherwise.

1. **O1. Target size:** 44 CSS px. CSS pixels already follow `devicePixelRatio`, so no further dpi
   factor is applied.
2. **O2. Scopes for the limit of 5 tool buttons:** the bars that are always drawn (the top bar and
   the main bar with its context row), counted per state; not More, the picker or the sheets.
   Step 5's per-scope counts decide whether the bars need their own scopes or the rule a state
   filter (LQ24).
3. **O3. `touch.quiet-press` against D2:** D2 wins. `touch.quiet-press` is left out, the D2 pair is
   kept, and `touch.press-restores-on-cancel` is added.
4. **O4. The three rules about keys over Properties, the menu bar and Layers:** dropped for touch.
5. **O5. Select All and Select None in every editor:** keep `consistent-via` and add
   `touch.select-all-same-place`. Step 9 watches for the LQ26 conflict with the toolbar limit.
6. **O6. Key and tooltip rules:** `hotkey-text`, `tooltip-names-hotkey` and `bound-keys-held` are
   dropped for touch, `touch.help-everywhere` replaces the tooltip rule, and `typed-value-steps` is
   kept, fed by typing sessions.
7. **O7. Route waivers on touch:** the gesture and bound-value waivers are renewed as one waiver
   each for both profiles, with a reason naming the control in each shell. The four nudge waivers
   lapse on touch only; the desktop keeps them unchanged, and no code is needed, since the touch set
   ignores a waiver with no `profiles`.
8. **O8. A meta-tag form for controls that open something:** yes, if the menu bar's opener form does
   not fit, as a library commit that adds data and changes no behaviour.
9. **O9. Open scopes in `TraceState`:** yes, in scripts/uxmodel (trace.ts, json_trace.ts,
   trace_values.ts) and scripts/uxadapter (recorder_state.ts).
10. **O10. Viewports:** 393 × 727 for every rule, and 360 × 640 for the size, spacing and clipping
    rules.
11. **O11. Desktop keymaps on touch:** they stay declared.
12. **O12. Spacing:** WCAG 2.5.8's circle test at 44 px (a 22 px radius around each control under
    44 px), no overlap between controls that are not nested, and nested controls exempt against
    their container.
13. **O13. The touch model specs** join paint's gate after this stage.
14. **O14. A widget off the `Button` path that acts on the press of a scroll** may change to "a press
    arms, a release acts" for a finger only, with the owner's approval for each widget.

15. **O15.** The gate depends on what a commit touches. A commit that changes only the app's own
    code runs typecheck, eslint, lint:prose at 5, the app's unit tests and the UX model checker; a
    commit that touches the library runs the full gate as well. The UX model checker runs on every
    commit, and the desktop rule run at each step's end ("The gate").
16. **O16.** `pickDescribed` (scripts/screen/tooltip_viewer.ts) and its text lookup may be exported
    from the `pathux` entry point. It is a public-API addition in its own library commit, listed in
    section 9 (step 7).
17. **O17.** The canvas pick tolerance may differ by shell: 6 px on the desktop, 22 px on touch,
    from paint/core/theme.ts (step 9).
18. **O18.** The phone specs are recorded on `Mobile Chrome` for trace evidence, so `gotoApp`'s
    recording branch gains a phone path (step 8).

## Risks

- **The custom rules are most of the manual work.** The prototype handed 2 rules to a person; paint
  hands about 20 (rules and waivers). Step 3 can stall on the owner. The steps after it can start on
  the proposed decisions and be adjusted.
- **Gate time.** The desktop rule run records the whole paint suite on two projects. It runs at each
  step's end, not per commit (O15).
- **Golden views and line endings.** Stage 6 met views that differed only in CRLF. Restore those.
- **The side tables are not the model.** Rules over them are custom rules, so the transformation
  cannot move them back to the desktop.

## Pressure test

[The pressure test](2026-12-20-paint-stage-7-pressure-test.md) checked the plan against the code on
2026-12-20. Each finding was checked again against the code before it was taken.

- **Changed the plan:**
  - H1: the gate runs the desktop rule set through the record-and-trace pipeline at each step's end
    and in step 3; the two views it writes joined the list that must not change; the description of
    the schema spec was corrected.
  - H2: the touch specs skip on `chromium` and pass `?mobile=1` themselves; the gate says the
    `chromium` run includes phone specs.
  - H3: one waiver per subject for both profiles, since the model holds one waiver per rule and
    subject.
  - H4: whole-gesture sessions, recorded phone specs (O18), a touch trace run, and a done condition
    on trace evidence.
  - H5: the two-shell comparison and the routes cross-check are a `Mobile Chrome` spec that reads
    both models in one run.
  - M1: the stale `DropBox` check was dropped from step 1, and O14 now covers widgets off the
    `Button` path.
  - M2: step 8 names the recorder, JSON and comparison files; step 4 checks how a sheet shows in
    `openScopes`.
  - M3: the spacing rule uses WCAG's 22 px radius and exempts nested controls (O12).
  - M4: the pick slop is measured with `shapeTargets`, its failure is predicted, and O17 sets a
    tolerance per shell.
  - M5: owner questions are O1 to O18 and language questions LQ; LQ13, 14, 20, 23, 24 and 26 are cited.
  - M6: step 5 reports `tool-button` counts per scope, and O2 asks which scopes the limit covers.
  - M7: O16 exports `pickDescribed`.
  - M8: separate `phoneStates` and `paintDeclarationsFor(shell)`.
  - M9: `typed-value-steps` and `blur-hides-color` are settled in the companion file, and
    `distinct-names` is noted as partial until step 6.
  - M10: the gate has tiers, which the owner decided (O15).
  - M11: step 4 changes no shell code, step 5 takes the starting score, and the openers' tags moved
    to step 6 with their own log form.
  - L1, L2, L5, L6: corrected in the companion file. L3: the plan was split in two.
- **Taken without change:** L4 (the duplicate `min-target` settlement was already sound).
- **Rejected in part:**
  - M5 proposed labelling the language questions L1 to L37. "L" already names library changes in the
    stage 6 plan and the low findings of the pressure test, so the plan uses LQ instead.
  - M4 cites canvas_editor.ts:38 for `PICK_TOLERANCE`; it is declared at line 52. The finding stands.
  - Of H3's two options the plan takes the single waiver for both profiles, not a waiver list per
    shell, because it needs no change to `readSchema`.
