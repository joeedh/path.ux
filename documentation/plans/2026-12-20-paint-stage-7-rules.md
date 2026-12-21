# Paint's mobile rules (stage 7): the rule set

Status: reference for [the stage 7 plan](2026-12-20-paint-stage-7-mobile-rules.md), written
2026-12-20 and revised the same day after [the pressure test](2026-12-20-paint-stage-7-pressure-test.md).
The plan's steps say when each part is built. Owner questions are numbered O1 to O18 and live in the
plan. Questions of the language are cited as LQ and a number, from
[the questions file](2026-12-03-ux-model-language-questions.md).

## The desktop rule set today

- `paintDesktopRules(model, text)` in playwright/paint/uxmodel_rules.ts holds:
  - the 12 house rules (scripts/uxmodel/mockapps/house_rules.ts);
  - the rules of the two `Selection` claims (`paint_canvas` and `paint_layers`), from `rulesFor`.
    The paint model declares no guarantees, so `rulesFor` adds none;
  - seven trace rules: `paint.quiet-press.start` and `.away` (decision D2 of stage 4),
    `trace.restoring-rows`, `trace.declared-writes`, `trace.quiet-refusal` and two slot rules;
  - the rules written from the UX review: four route rules, two trace rules, seven `enabled` rules
    and `paint.target-size` (24 px);
  - eleven `custom` rules from playwright/paint/uxmodel_rules_custom.ts.
- `waiveRoutes` puts 16 route waivers and 8 key waivers on the model as each schema is read
  (uxmodel_run.ts:26-30). The checker reads waivers from the model, not from the rule set.
- Where it runs today: only `uxmodel_trace_run.spec.ts` (with `UXMODEL_TRACE_RUN=1`, on traces an
  earlier `UXMODEL_RECORD_SPECS=1` run wrote) and the review and pin specs. Its views are
  paint.review_findings.txt and paint.trace_findings.txt. The snapshot spec runs a smaller set
  (`runRules`: house rules and `Selection` rules) into paint.findings.txt.

## How each desktop rule moves

The expected result of `toTouch`, read from transform.ts and confirmed by the pressure test. Step 2
of the plan confirms it again on the app.

### Kept as written

- `house.every-command-is-visible` names menu and button, and never counted a hotkey. Its 16
  waivers come back as judgements (below).
- The `Selection` claims' action routes name hotkey, menu or button (library.ts:44-53). The
  transform keeps them with the note "names a hotkey, which the touch profile stops counting". They
  are where the loss of hotkeys shows: predict findings on Select All and Select None for both
  `paint_canvas` and `paint_layers` unless a menu row or button reaches them.
- `house.surfaces-declared`, `house.valid-state` and the other `Selection` rules do not depend on
  the input.
- `house.controls-follow-commands`: dim controls follow `canRun` in both shells.
- `house.press-covered` is kept, but the language's pressure test (record C6) found it can hold
  under touch with nothing to test. Read its findings by hand.
- `house.machines-sound`: the touch profile makes Escape rows inert, so a held state with no
  `cancel` exit shows up here.
- `house.unique-keys` is kept by the transform's default branch, though it speaks only of keys. It
  is harmless while the keymaps stay declared (O11). Log it as a quirk of the transform.
- `paint.shape-commands-in-menus` names menu only. On touch the command sheet's rows carry the menu
  row's meta tag.
- The seven trace rules, `paint.refusal-clears` and `paint.new-keeps-unsaved-work` name no event
  that touch lacks.
- The seven `paint.paint-mode-hides-shape-edits` rules are decided against `requires`, which the
  shell does not change.

### Changed by the fixed recipe

- `house.min-target` grows from 20 to 44, and `paint.target-size` from 24 to 44. The transform
  thus produces two identical rules that report each control twice. Proposed: keep
  `paint.target-size` and drop `house.min-target` from the touch set. The log entry says the
  transform made the duplicate.

### Dropped

- `house.no-dead-bindings` and `house.no-borrowed-keys`. The 8 key waivers go with the first and are
  not logged.

### Handed to a person, with a proposed decision for each

The owner accepted each proposal below on 2026-12-20 (O3 to O8).

- **`house.select-all-key` and `house.select-none-key`** become `consistent-via`, which asks for
  much less (LQ23).
  - Proposed: keep `consistent-via`, and add `touch.select-all-same-place`. It asks that Select All
    and Select None be reached from the same container in every editor that claims `Selection`
    (today the command sheet and More).
  - LQ26 records that in the prototype this kind of rule and the toolbar limit could not both be
    met by the obvious fix. Here that pair is `touch.select-all-same-place` and
    `touch.toolbar-fits`. Watch for it in step 8.
- **`paint.tool-keys-over-properties`, `paint.tool-keys-over-menu-bar` and
  `paint.canvas-keys-over-layers`** ask for a hotkey and nothing else.
  - Proposed: drop them. They are about where the pointer rests while a key is pressed, and a
    finger does not rest anywhere. The route rules already ask for a route to each command.
- **`paint.distinct-names`** is a custom rule. Proposed: keep it, fed the texts of the touch shell's
  controls. It sees only controls that carry a meta tag (`side.text`), so it is partial until the
  openers get tags in step 6 of the plan.
- **`paint.hotkey-text`** is a custom rule. Proposed: drop it. It asks that rows show their key, and
  the command sheet need not.
- **`paint.tooltip-names-hotkey`** is a custom rule. Proposed: drop it, since a tooltip needs hover.
  `touch.help-everywhere` takes its place, because the help picker does the tooltip's job on touch.
- **`paint.bound-keys-held`** is a custom rule about keys alone. Proposed: drop it.
- **`paint.typed-value-steps`** reads key events by design (`END_KEYS` and inputs that start with
  `"key "`, uxmodel_rules_custom.ts:276, 311, 347). Playwright's typing sends named keys, so the rule
  can fire in the touch sessions. A real Android soft keyboard often sends `Unidentified` keys.
  - Proposed: keep it, fed by touch sessions that type into a number field. Record the soft
    keyboard's keys in the language record under LQ22.
- **`paint.blur-hides-color`** names `paint_properties/prop:tools.brushes[n].color`. Proposed: keep
  it, and give the phone reading a state with the Properties sheet on the brush tab and a blur
  brush active (plan step 4), so it is not silently empty.
- **`paint.refusal-text`, `selection-steps`, `brush-settings-undo-alike`, `removals-undoable` and
  `new-brush-copies-the-active`** are custom rules. Proposed: keep them as written, after the builder
  reads each one's code and confirms it reads no key event and no hover. A rule that does is logged
  and settled on its own.
- **The 16 route waivers** were judged for the desktop.
  - Proposed: renew the four gesture waivers (`paint.stroke`, `shape.add`, `shape.select`,
    `shape.translate`) and the bound-value waivers (`toolmode.set`, `toolmode.set_shape_tool`,
    `brush.step_radius`).
  - Let the four nudge waivers lapse, since More gives each nudge a button. A desktop waiver with no
    `profiles` is silent under the moved set (check.ts:536-540), so lapsing needs no code.
- **`touch.quiet-press`**, which the transform adds, clashes with stage 4's decision D2.
  - Proposed: leave it out. Keep the D2 pair (`paint.quiet-press.start` and `.away`), and add
    `touch.press-restores-on-cancel`, which asks that a machine whose press changes state have a
    row on `cancel` that restores.
  - Without this, every correct gesture that starts its op on the press fails, as stage 4 found for
    the stroke.

### How a renewed waiver is written

- Waivers live on the model, and `Model.waive` treats a second waiver for the same rule and subject
  as a conflict (model.ts:676-685). A desktop waiver and a touch waiver with different reasons for
  one subject cannot sit side by side.
- So each renewed subject gets one waiver with `profiles: ["desktop", "touch"]` and one reason that
  names the control in each shell. For example, `toolmode.set` is reached through the canvas
  header's mode buttons on the desktop and through the tool picker and the marking menu on touch.
- Changing `ROUTE_WAIVERS` changes what the desktop rule set reads, so the step that does it runs
  the desktop trace pipeline (plan, "The gate").

### Added by the transformation

- `touch.toolbar-fits` allows at most 5 tool buttons in one scope.
  - Every `tool(...)` button has the role `tool-button` (build_controls.ts:79-83), and
    `checkMaxControls` counts over every state of a scope, narrowed only by present conditions.
  - If the action bar, More's nudges and the picker share a scope, the count is well above 5. Step 5
    lists the counts per scope. The owner decided (O2, 2026-12-20) that the limit applies to the bars that are always drawn, counted per state (LQ24).
- `touch.quiet-press` is covered by the last item of the list above.

## Touch-only rules

- Each rule is its own commit, with a unit test of the rule on a fixture under tests/uxadapter/ or
  tests/uxmodel/, then its run on the app.
- New custom rules go in playwright/paint/uxmodel_rules_touch_custom.ts. Each rule's `why` states
  the number it uses and where the number comes from.

### How the host measures

- One new spec, playwright/paint/uxmodel_touch.spec.ts, is added to the `Mobile Chrome` project's
  `testMatch` in the commit that creates it.
- The `chromium` project has no `testMatch` and runs every spec. The spec therefore skips itself
  unless `test.info().project.name` is the mobile project (`MOBILE_PROJECT` in spec_traces.ts), and
  loads the reader page with an explicit `?mobile=1`, as phone_shell.spec.ts does.
- The Pixel 5 device of `Mobile Chrome` is 393 × 727 already. A second `test.describe` with
  `test.use({ viewport: { width: 360, height: 640 } })` gets a fresh page at that size for the size,
  spacing and clipping rules (O10).
- It takes snapshots in the phone states of plan step 4, places the measured sizes in the schema
  with `measuredSizes`, reads the side tables below in the page, and runs `paintTouchRules`.
- It writes these views under tests/uxadapter/views/:
  - paint.touch-schema.txt holds the schema as the touch shell reads it;
  - paint.touch-sizes.txt holds sizes per control and state, and the controls a press at their
    centre does not reach, in the same form as paint.sizes.txt;
  - paint.touch-findings.txt holds every finding of the touch set, grouped by status, and the count
    of `tool-button` controls per scope.
- On the first state it checks five sizes against Playwright's `boundingBox`, as the desktop spec
  does, so the adapter and the browser agree on a phone too.
- The spec reads the side tables and hands them to custom rules, as `ControlTexts` is handed over
  today. They are not model facts, and the language record says so.

### The rules

- **`paint.target-size`** (moved, 44): every pressable control is at least 44 CSS px on its shorter
  side. Measured from the snapshots' sizes; a list box by its smallest drawn row.
- **`touch.target-spacing`** uses WCAG 2.5.8's method at 44 px (O12).
  - A control under 44 px on either side gets a circle of radius 22 px at the centre of its
    rectangle. The circle must not intersect another control's rectangle or another such circle.
  - Two controls that are not nested must not overlap. A control drawn entirely inside another whose
    press it shares (a tile's icon button, a Layers row's eye toggle) is exempt from both tests
    against its container.
  - Measured from a side table of each drawn control's rectangle per state, taken with the same
    `getBoundingClientRect` the sizes use, plus each control's nearest described ancestor.
- **`touch.reached-at-centre`**: a control drawn in a state is reached by a press at its centre,
  unless it sits in a scroller and is scrolled out. Measured by the "not reached" list that the
  sizes view already makes with `elementFromPoint`.
- **`touch.canvas-pick-slop`**: a shape's press target is at least 44 px across, so a one-pixel line
  can be pressed (LQ20).
  - Measured with the reader page's `shapeTargets` (paint/uxmodel/page.ts:77-132), which the desktop
    snapshot spec already reads.
  - Predicted to fail: `PICK_TOLERANCE` is 6 px on each side (canvas_editor.ts:52), so a line's
    target is 12 px, and the desktop spec pins 12 (uxmodel_snapshots.spec.ts:625-632).
  - The owner decided the tolerance may differ by shell (O17, 2026-12-20). Step 9 moves it into
    paint/core/theme.ts with a `_mobile` value of 22, so the desktop pin and paint.sizes.txt stay
    as they are. A size written into an
    editor is a fault under paint/CLAUDE.md in any case.
- **`touch.names-not-clipped`**: a control's visible name is not cut short. Measured from a side
  table of each label's `scrollWidth` against `clientWidth`. The slider trigger cuts with CSS
  `text-overflow` (scripts/widgets/numslider/trigger.ts), which this test sees.
- **`touch.help-everywhere`**: the help picker finds text at the centre of every control, and at a
  point on its label.
  - The picker's lookup is `pickDescribed(x, y)` in scripts/screen/tooltip_viewer.ts, which the
    `pathux` barrel does not export today. The owner approved exporting it (O16, 2026-12-20), so the
    spec calls it at each point rather than driving real touches.
- **`touch.chrome-follows-owner`**: after a sheet, a picker or a popup closes, the drawn chrome is
  what it was before it opened.
  - Measured from `side.chrome` (scripts/uxadapter/read_app.ts:193-201), which counts chrome by sort
    and only in the states `readApp` enters.
  - So the phone states include pairs such as "Layers sheet open" then "Layers sheet closed again".
    The stage 6 border fault changed a count, so the rule would have caught it.
- **`touch.select-all-same-place`** and **`touch.press-restores-on-cancel`** are described under the
  settlements above. The first reads the model's routes, the second the machine tables.

### Measured by touch sessions

- A second spec, playwright/paint/uxmodel_touch_sessions.spec.ts, also runs on `Mobile Chrome` only,
  with the same skip and explicit `?mobile=1`. It records traces with the recorder and drives touch
  through CDP (`Input.dispatchTouchEvent`). It writes paint.touch-trace-findings.txt.
- **Scroll against press.** For each control kind in the touch inventory (one control per family,
  and each lone node), a session puts a finger down on the control, moves 40 px along its
  scroller's axis, and lifts. Rule `touch.scroll-runs-nothing` asks that such an input change no
  term and open no scope.
  - The `DropBox` fault from stage 6 is fixed and pinned (L7, a1023480; phone_probes.spec.ts and
    tests/buttonPressArms.test.ts), and b9f8d21d fixed `IconButton`. The rule states those fixes for
    every control, so a later widget with the same habit is caught.
- **Losing the pointer.** For each machine with a held state (stroke, shape drag, box select,
  marking menu, slider drag, pinch), a session enters the held state and sends `touchCancel`. The
  library's `trace.restoring-rows` judges it.
- **A second finger.** A session lays a second finger on the canvas during a stroke. The language
  cannot name that event, so the spec asserts the result directly and the language record says so.
- **Gestures to the end.** Sessions also finish each gesture normally: a stroke, a shape drag, a box
  select, a marking menu pick, a slider drag, a pinch, and typing a value into a number field. These
  feed the trace rules and the trace-tier custom rules, which return nothing without a trace.
- **Open scopes in the trace.** `touch.scroll-runs-nothing` needs to read whether a scope opened.
  - `TraceState` (scripts/uxmodel/trace.ts) gains the open scopes. The recorder fills it in
    scripts/uxadapter/recorder_state.ts, scripts/uxmodel/json_trace.ts writes it, and
    trace_values.ts compares it. This is a checker and adapter change in its own commit (O9).
  - The touch sheets reuse the `paint_properties` and `paint_layers` areas. Plan step 4 checks
    whether opening a sheet appears in `openScopes` or only in `phone.sheet`. If it appears in
    neither, the rule cannot see a sheet that opens on a scroll, and the language record says so.

### Recorded phone specs

- The 14 phone specs drive the shell far more than the sessions above. Recording them gives the
  touch rule set the same kind of evidence the desktop rule set has. The owner decided they are
  recorded (O18, 2026-12-20).
- Today `gotoApp`'s recording branch loads the reader with no flag, caches one schema for every
  spec, and `MAPPED` has only the two desktop pages (spec_traces.ts:18, 127-146).
- The change: on `Mobile Chrome` the branch loads the reader with `?mobile=1`, caches a schema per
  project, and writes traces under a folder per project inside `SPEC_TRACE_DIR`, so phone traces
  never feed the desktop rule set.
- A new `uxmodel_touch_trace_run.spec.ts`, the touch counterpart of uxmodel_trace_run.spec.ts, runs
  `paintTouchRules` on those traces with `UXMODEL_TRACE_RUN=1` and writes
  paint.touch-trace-run.txt.

### Routes without keys

- The route rules above, checked under `TOUCH`, are the model's check.
- tests/paint/touch_routes.test.ts and phone_commands.spec.ts already hold routes.ts to every key and
  menu row. A test in the two-shell spec (plan step 10) compares the model's routes with routes.ts,
  in the browser, since the phone model is not in the repository as JSON.
  - A command with a route in routes.ts and none in the model is a fault in the description.
  - A command with a route in the model and none in routes.ts is a gap in routes.ts.
