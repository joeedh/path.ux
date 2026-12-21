# Paint stage 7: the change log

Each change made in [stage 7](2026-12-20-paint-stage-7-mobile-rules.md), with the finding that asked
for it and what the UX model checker said of the commit.

- What the language could not say is in
  [the language record](2026-12-20-paint-stage-7-unsaid.md).
- "Desktop specs" are uxmodel_schema.spec.ts and uxmodel_snapshots.spec.ts on `chromium`. "Touch
  specs" are uxmodel_touch.spec.ts and, once they exist, uxmodel_touch_sessions.spec.ts and
  uxmodel_two_shells.spec.ts on `Mobile Chrome`.
- An entry names its commit by the commit's subject line, since a commit cannot hold its own hash.

## Counts

No touch view exists yet.

## Entries

### M0. The baseline

- Finding: none, the step takes a baseline of master 6c5d7f22
- Kind: no change
- Change: none
- Commit: none
- Results:
  - `pnpm run typecheck` and `pnpm run lint:eslint:check` pass. `pnpm run lint:prose` reports 5
    findings, the accepted count.
  - `pnpm run test`: 4309 pass, 1 skipped, 2 fail. Both failures ran past the 5 s limit
    ("curve is disabled, shows the value, and writes nothing" in tests/readOnlyWidgets.test.ts and
    "the table of who notifies whom matches the golden view" in tests/paint/notification.test.ts).
    Each file passes when it runs alone, so load caused them.
  - `pnpm run test:tracked`: 4148 pass, 1 skipped.
  - The paint suite on `Mobile Chrome`: 72 pass.
  - The desktop specs: 2 files, 3 tests, all pass.
  - The recording run: 456 pass, 3 skipped, 70 fail. 69 of them are the expected ones, which load
    `?mobile=1`: marking_menu 8, phone_actions 8, phone_back 5, phone_commands 8, phone_files 1,
    phone_help 1, phone_probes 5, phone_sheets 10, phone_shell 6, phone_tools 9, slider_popup 4,
    tabs 3, help_picker 1.
  - The other failure is "a tool a test's code runs at once after a key is the code's, not the
    key's" in uxmodel_recorder_edges.spec.ts, which reached its 30 s limit. It passes alone, so it
    is a flake under load.
  - The trace run passes. The five desktop views are unchanged.
- Checker: found nothing that the committed views do not hold
- Notes: two runs were thrown away first. They used port 5061, which Chromium refuses as unsafe.

### M1. A recorded run loads the phone's pages

- Finding: the recording run fails every test that loads `?mobile=1`, "a recorded test asked for
  http://localhost:5077/paint/index.html?mobile=1" (M0)
- Kind: checker or adapter change
- Change: the recording branch of `gotoApp` in playwright/paint/spec_traces.ts loads such a page and
  does not record it, since the desktop's schema does not describe the touch shell
- Commit: "Record the paint suite past its phone pages"
- After: 525 pass, 4 skipped, 1 fails; the trace run passes and changes no view
- Checker: the desktop specs found nothing new, nothing changed because of it
- Notes:
  - The one failure was "the desktop shell leaves the history alone" in phone_back.spec.ts, which
    loads `?mobile=0` and was the 69th refused page. The branch was widened to any address that
    names its shell, and phone_back.spec.ts and phone_shell.spec.ts then pass under
    `UXMODEL_RECORD_SPECS=1`.
  - Step 8 records the phone's pages on `Mobile Chrome`.

### M2. The desktop rule set is moved to touch

- Finding: none, the step runs the transformation
- Kind: checker or adapter change
- Change: `paintTouchMoved` in playwright/paint/uxmodel_rules_touch.ts, and a test in
  uxmodel_trace_run.spec.ts that writes paint.touch-transform.txt and paint.touch-before.txt
- Commit: "Move paint's desktop rule set to touch"
- After: 34 rules kept, 2 changed, 2 dropped, 32 handed to a person and 2 added. On the desktop shell
  the moved set has 210 violated findings: 162 on target sizes (81 controls, each reported by two
  rules), 16 on the route waivers, 18 on keys over other editors, 5 on quiet presses, 4 on machines,
  3 on the profile, 1 on the toolbar limit and 1 on the blur brush's color
- Checker: the desktop specs and the two desktop trace views are unchanged, nothing changed because
  of it
- Notes, on "How each desktop rule moves" in the companion file. Its list was right except here:
  - The companion says the paint model declares no guarantees. It declares two invariants,
    `selection-on-active-layer` and `has-a-brush`, and both are kept.
  - `house.machines-sound` finds four handlers dead on touch, which the companion did not predict:
    `pan.move` and `pan.restore` in each canvas machine need the middle button or Space. Two fingers
    pan on touch, which no row can say (N1 in the language record). Step 9 judges them.
  - The library's `TOUCH` profile assumes facts of its own, `Pointer.button` and `Pointer.mods`. The
    checker compares facts by identity, so the profile said nothing of paint's `pointer.button`.
    `paintTouch` states the same assumptions about paint's facts (N13 in the language record).
  - The `profile:touch` findings come from desktop traces, which press the middle button and hold
    Space and Shift. No touch trace should have them.
  - Select All and Select None pass on the desktop, since the menu bar holds a row for each.
  - tests/paint/notification.test.ts ran past the 5 s limit in the unit run, and passes when run
    alone, as in M0.
