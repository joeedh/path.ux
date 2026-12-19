# How the stage 6 builder used the UX model and its rules

Status: analysis of one transcript, written 2026-12-19. Nothing here changes code.

- **Transcript:** `paint/artifacts/transcripts/stage-6-build-stages-1-6.jsonl` (4006 lines, git-ignored). The agent built stages 1 to 6 of [the touch shell plan](2026-12-18-paint-mobile-shell.md) in `C:\dev\path.ux-paint-stage-6`, from 04:09 to 07:52 on 2026-12-19, then took two phone faults from the owner until the file ends (l. 3800 to 4006).
- **Why it matters:** [the integration plan](2026-12-04-paint-app-integration.md) says the thing under test is whether the UX model is useful as a tool during frontend development, and that stage 7 is the stage the owner most wants to analyse. Stage 6 is the build that stage 7 will have to describe, so this is the baseline: what a builder does with the model when the model is not part of its job.
- **Line numbers** below are lines of the JSONL file ("l. 3620").

## Short answer

- The agent never designed against the model. The prompt (l. 1) does not mention it, and the plan's "The UX model" section (plan lines 367-374) says the desktop model must not change and that describing the touch shell is stage 7.
- The model and its rules reached the agent only as failing tests, twice, and once as a reminder in the eslint output:
  - the golden views and the notification table went stale because stage 5 added the datapath `phone.sheet` (l. 3460-3780);
  - the app's raw-listener table failed after stage 5 added a raw `click` listener (l. 2373-2389);
  - `pathux/no-raw-input-listeners` warnings shaped up-front comments on three listeners (below).
- No app code changed because of a model finding or a rule finding. The only edits were to golden views, two test tables and the plan.
- Nothing was spawned for UX modelling or review. No file under `scripts/uxmodel/`, `tests/uxmodel/`, `paint/uxmodel/` or `playwright/paint/uxmodel_*` was read. The one model document touched was a three-line grep of `documentation/uxadapter.md` (l. 723).
- About 23 of the 909 distinct tool calls (2.5%) went to UX-model work. Every one was reactive.
- Both phone faults the owner found afterwards could in principle have been seen by machinery that exists, but not by any rule that exists today, and not without describing the touch shell first.

## How to read the transcript

- The file holds 1165 `tool_use` blocks, of which 909 are distinct. After each of four context compactions (l. 758, 1604, 2494, 3484) the file replays the last stretch of work, so identical calls appear twice. Counts below use the distinct calls.
- The agent's thinking blocks are empty in the file. What follows about intent comes from its visible text and its commands, and is inference where it says so.
- I did not run anything. I read the worktree (`9ebc9be1`) and the repository only to check what the transcript shows.
- Tool mix of the distinct calls: Bash 550, Read 109, Edit 86, PowerShell 62, Grep 56, Write 37, Monitor 4, Glob 2, Skill 1 (frontend-design), ToolSearch 1.

## 1. Did it consult the model or rules while designing and building?

**The agent did not consult the model. It made one three-line lookup, on another matter.**

- **What the agent was told to read.** It read the plan at l. 29 and `paint/CLAUDE.md` at l. 34, 38 and again by system reminder at l. 179.
  - `paint/CLAUDE.md` says the old reading ban on `scripts/uxmodel/` ended on 2026-12-05 and "whoever works on the app from then on reads the model".
  - The agent's own compaction summary (l. 3484) records only the ban on `example/` and `simple_example/` from that file. The sentence about reading the model did not make it into the summary, and no later call read anything under the model's folders.
- **The one lookup.** The plan's ground rules say "paint's sizes view is unchanged" (plan line 23). At l. 717 and 720 the agent grepped for "sizes view" and found nothing in `playwright/`. At l. 723 it grepped `documentation/uxadapter.md` for "sizes" with two lines of context. It was working out what the term meant. The follow-up was not a run of the sizes view; the next time the view appears is l. 3626, after a failing suite. The same three calls are replayed at l. 843-847.
- **The helper grep.** At l. 1472 the agent grepped `playwright/paint/uxmodel_canvases.ts` for `canvasViews`. That was looking for spec helpers for its own phone spec, not for the model.
- **Rule definitions, views, meta tags, machine tables, the trace recorder:** not read at any point. A search of every Read, Glob and Grep call for `uxmodel`, `uxadapter`, `uxrecorder`, `rules`, `meta`, `recorder` and `views` finds only l. 723 and 847.
- **The moments where the model first appears in the agent's own words**, all after a failure:
  - l. 3620: "the UX-model view files are stale because the stage 5 `phone.sheet` state added a term. I'll regenerate them and review the diff."
  - l. 3685: "The regenerated schema now lists `phone.sheet`, so the notification table needs a row for it."
  - l. 3708: "A row with a stand-in main bar records `phone.sheet` honestly: it is polled and never notified."
  - l. 2384 (raw listeners): "The check box's click listener needs an entry in the raw listener table, like the shape row's."
- **The plan's instruction that every touch control carries a meta tag** (plan lines 370-373) was never checked. The agent never mentions meta tags in an Edit, Write or text block. Controls built with `tile.tool(path, ...)` get a `PathToolMeta` from the library as a side effect (`paint/editors/phone/main_bar.ts:210`, `sheets.ts:309`), and `tile.check(path, ...)` binds a datapath (`tool_picker.ts:215`). The rest are plain callbacks, listed under question 7.

## 2. Did it run the rule checker or UX lint, and what changed?

**The rule checker ran only inside four whole-suite Playwright runs. It reported stale views once, at stage 6.**

- **What "the checker" is here.** The checker runs inside Playwright specs: `uxmodel_snapshots.spec.ts` (the first run of the desktop rule set on 49 snapshots), `uxmodel_schema.spec.ts` (the schema, sizes and findings views), the recorder and trace specs, and `gesture_tables.spec.ts`. The rule set is `playwright/paint/uxmodel_rules.ts` (`paintDesktopRules`). There is no separate command. Golden views live in `tests/uxadapter/views/` and regenerate with `UPDATE_VIEWS=1`.
- **The agent's gate** (`gate.ps1`, written at l. 428) was `pnpm run typecheck`, `lint:eslint:check`, `lint:prose`, `pnpm run test` and, for some commits, `test:tracked`. None of those runs a rule over the app. `pnpm run test` compares the notification table to the frozen `paint.schema.txt`, so it passed against a stale schema.
- **Whole-suite Playwright runs, which include the uxmodel specs on the chromium project:**
  - baseline, l. 190 (04:12);
  - stage 4 gate, l. 1584 and 1659 (05:06; 472 passed; the agent read the tail of the output, l. 1818, which lists only phone specs among the failures, and counted 9 failing tests per project, l. 1821);
  - stage 6 gate, l. 3416 (07:08; 659 passed, 19 failed);
  - the follow-up L7 run, l. 3900, still running when the file ends.
  - Stages 2, 3 and 5 got only targeted specs: `menus` and `layers` for stage 2 (l. 727), none for stage 3, `phone_sheets` and `menus` for stage 5 (l. 2135-2429). The plan's ground rule asks for the desktop suite and the sizes view at every commit. The stage 2 refactor of `paint/editors/menu.ts`, which the model reads, was therefore checked against the model only indirectly, by the stage 4 pass.
- **What the stage 6 run reported** (l. 3460):
  - `uxmodel_schema.spec.ts:392` and `uxmodel_snapshots.spec.ts:258` failed with "tests/uxadapter/views/paint.findings.txt is stale; rerun with UPDATE_VIEWS=1" (l. 3465).
  - `uxmodel_read_unchanged`, `uxmodel_recorder_edges` and `gesture_tables` failed under load and passed alone (l. 3465, 3798).
  - The schema diff at l. 3514 shows the cause: one new line, `state phone.sheet: string (unbound)`.
- **What the agent did about it:**
  - Regenerated both views with one command (l. 3621) and read the diff (l. 3626). The findings view gained `observed | house.valid-state | phone.sheet | fits string` and the observed count went from 127 to 128. The agent took that as benign. The reasoning is not written down, and nothing asks whether the new term was meant.
  - Restored `paint.sizes.txt`, which differed only in line endings (l. 3631).
  - Added a `phone.sheet` row to `tests/paint/notification.test.ts` (l. 3709, fixed for typecheck at l. 3767) and regenerated `paint.notification.txt` (l. 3736). Result: "notified by: -; has to be polled: raw".
  - Recorded the finding in the plan and the final report (l. 3781, 3798).
- **The stage 5 regression.** Stage 5's commit `f9972cb0` added `phone.sheet` (the plan asked for it, plan lines 60 and 118) and passed its gate with stale views. It broke the desktop Playwright suite for one stage. The plan asks for both "the desktop model must not change" (line 369) and a datapath that the model reads automatically (lines 60 and 118).
- **The raw-listener lint.**
  - The agent knew the rule up front. Its summary lists "A raw listener needs a `// raw-listener: <reason>` comment" (l. 3484), and it wrote such comments on `paint/editors/phone/tile.ts:78`, `tool_picker.ts:63` and `tool_picker.ts:231`.
  - It missed one: the touch check box in `paint/editors/layers/layer_list.ts` (`_makeCheck`), a raw `click` listener added at l. 1592. The lint only warns, and the gate looks for errors, so the warning did not stop the gate. `tests/paint/raw_listeners.test.ts` failed at l. 2373, and the agent added a table entry saying "not covered: the touch shell's check box toggles an undescribed item:Shape/*, as the row's Shift+click does" (l. 2388). That reason is copied from the Shift+click entry, not checked against the model.
- **Other lint rules** (`pathux/valid-datapath`, `pathux/valid-theme-key`) never appear in any output the agent read. `pnpm run gen:paths:paint` was never run, though `phone.sheet` is a new datapath and `eslint.config.js:124` reads `generated/paint/api-paths.json`.
- **Did any rule change app code?** No. The model's views, the notification table and the raw-listener table were edited to match the app. The app changed for other reasons.

## 3. Did it describe new controls in the model?

**No. Nothing in `paint/uxmodel/`, `playwright/paint/uxmodel_*`, `scripts/uxmodel/` or `scripts/uxadapter/` was edited.**

- `git diff --stat master..HEAD` on those paths shows only three view files (`paint.findings.txt`, `paint.schema.txt`, `paint.notification.txt`), five inserted lines, all from the regeneration above.
- **Meta tags, `PathToolMeta`, machine tables on modal ops, notification rows, regenerated views:**
  - Meta tags: only as a library side effect of `tool()` and `check()` (question 1).
  - `PathToolMeta` written by hand: never.
  - Machine tables: the agent added no modal op in stages 1 to 6. Stage 6's tool picker and context row bind datapaths and run no gesture.
  - Notification table: one row, after a failure.
  - Views: regenerated, after a failure.
- **Prompted by a failing test, or up front?** Everything came after a failure. The plan deferred description to stage 7, so up-front work was not asked for. The one place the plan did ask for something model-shaped, "every touch control carries a meta tag", has no check in the run.
- **Test code that is model-adjacent but not the model:** `tests/paint/shell_boundary.test.ts` (l. 1521, rewritten at l. 1630) fails if paint code outside a short list asks which shell is running. The plan asked for it (plan lines 99-112). It is a house guard in the same spirit as the model's rules, but it reads source text and does not touch the model.
- **A compounding effect for stage 7.** The phone specs import `gotoApp` from `./spec_traces` (`phone_probes`, `phone_sheets`, `phone_shell`, `phone_tools`). Under `UXMODEL_RECORD_SPECS=1` every spec in `playwright/paint/` is recorded for the trace run. Nobody ran it, so these specs were not recorded. If stage 7 runs the trace run, the phone specs will feed the desktop rule set unless the trace run filters by project or file. I did not check whether it does.

## 4. What the model and rules missed, and could they in principle have caught it?

**Short answer: both phone faults are within reach of machinery that exists, but each needs a description and a rule that do not exist yet.**

### The dropdown that opens its menu when a scroll starts on it (owner, l. 3800)

- **What happened.** The stage 1 probe found that `Button` ran its action on pointerdown and fixed it for `Button` ("a press arms, a release acts", L7). `DropBox` runs `_onpress` on pointerdown and opens its menu there, so a scroll that starts on it still opens the menu.
- **How the agent found its fault.** By a scripted gesture it wrote itself (`phone_probes.spec.ts`, l. 213-). It tested a column of zoom buttons. It never tested a `DropBox`, and nothing told it to.
- **Parts of the model that could describe the dropdown fault:**
  - The recorder hears `pointerdown`, `pointermove`, `pointerup` and `pointercancel` (`scripts/uxadapter/recorder.ts:379-391`; the list is in `documentation/uxrecorder.md:81`). A scripted touch scroll over a dropdown would be recorded.
  - Snapshots carry `openScopes`, and menu-bar dropboxes are scopes (`documentation/uxadapter.md:247`).
  - A touch profile and a rule transform exist (`scripts/uxmodel/library.ts:17`, `scripts/uxmodel/transform.ts:206`). The language plan (3.8) lists `quiet-press` among the rules added for touch.
  - The model knows every control and its route, so a rule could run over all dropdowns, not just the one an author thought of.
- **What stops it today:**
  - `TraceState` (`scripts/uxmodel/trace.ts:41`) holds terms, enabled commands, focus, owner, presence, instances and pending answers. It does not hold open scopes, so "a menu opened during this input" is not something a trace rule can read. A state term for "a menu is open" would fix that.
  - `trace.quiet-press` (`scripts/uxmodel/library.ts:81`) is keyed on a machine step (`at: { step: { on: "press" } }`). A dropdown has no machine, so the rule does not apply to it.
  - No recorded session scrolls a touch from a dropdown. The scripted sessions exist for the stroke and the review findings.
  - Stage 7 is the plan's place for touch rules, and the touch shell was not in the model.
- **My reading.** A rule of the form "under touch, a press that ends in cancel changes no term, for every control" would have caught this class of fault for `DropBox`, and for any later widget with the same habit. It needs the menu-open term, a gesture session per control kind, and the touch shell's states. All three are plausible additions, none exist.

### The stray screen border after a sheet closes (owner, l. 3925)

- **What happened.** Hidden sheet areas kept their `screenborder-x` elements drawn (the coordinator probed `[0,190,380,8]` and two side borders). The agent made `ScreenBorder.setCSS` hide borders that belong only to sheets (l. 3969) and added a test that counts visible borders after each open and close (l. 3996-4001).
- **Parts of the model that could describe the stray border:**
  - The adapter already counts visible borders: `scripts/uxadapter/read_app.ts:193-201` counts `SCREENBORDER-X` elements that pass `checkVisibility()` and puts them in `side.chrome` per scope and state (`documentation/uxadapter.md:43-44`).
  - `side.chrome` is recorded and never judged. `scripts/uxadapter/build.ts:441` says why: "the layout is not a term".
- **What stops it today:**
  - The states the model reads are desktop states (`playwright/paint/uxmodel_states.ts`). There is no "sheet open" or "sheet closed" state, because the touch shell is not described.
  - No rule reads `side.chrome`. A `custom` rule can be handed side tables the way `paintDesktopRules(model, text)` is handed the text table.
- **My reading.** The agent's own regression test (borders after open and close equal the baseline) is that rule, written as a Playwright assertion. With a "sheet closed" state and a one-line `custom` rule over `side.chrome`, the model could have said it from stage 5's first snapshot. The cause, a hidden area's borders, is a layout fault in `FrameManager_mesh.ts` that the model would only see through its drawn effect.

### Things the model could never see here

- **The slider names cut to "Ra…" and "Stre…"** (the agent saw this in a screenshot, l. 3325, and asked the owner in its report). `documentation/uxadapter.md:249` says sizes are the shorter side of each control's rectangle. Clipped text is not a fact in the model, and a 44 px target rule would be satisfied.
- **The sheet scroll that was lost when a sheet showed again, the tap on a menu row that closed the menu without running it, and the popup clamp** (l. 2135-2300). These were found by the agent's own Playwright probes and fixed in the library. They are behaviours of widgets, not of declared routes.
- **A stale view at stage 5.** The stale golden view was the model working as designed. It was caught one stage late because the gate does not run the Playwright specs that compare it.

## 5. Subagents for UX modelling or review

- **None.** The transcript has no `Agent` tool call. The tools used were Bash, Read, Edit, PowerShell, Grep, Write, Monitor, Glob, ToolSearch and one `Skill` call for `frontend-design`.
- **The plan's review step was not part of this run.** The plan was pressure-tested before the run (plan line 3 and the table at lines 395-410). No fresh-context review of the built code or of the model appears in the file.
- **The relayed owner messages** at l. 3800 and 3925 came from the coordinator, who had probed the phone and the live page. They were not a UX model run.

## 6. Cost

- **By count:** about 23 of 909 distinct tool calls (2.5%) were UX-model or model-adjacent lint work.
  - 3 greps about the sizes view (l. 717-723);
  - 3 calls on the raw-listener table (l. 2378-2388);
  - 5 calls on the stale views (rerun l. 3464, details l. 3513, regeneration l. 3621, diff l. 3626, restore l. 3631);
  - about 12 on the notification row (l. 3677-3767: reading the test and `context.ts`, the edit, the regeneration, the typecheck fix).
  - The four whole-suite Playwright runs are not counted here: they ran for the whole desktop suite, with the model's specs a small share of the 659 to 700 tests.
- **By time:** the active model work ran from about 07:22 (the first rerun of the failures) to 07:51 (commit of the clamp fix, with the notification row typechecked at 07:50), roughly half an hour on the clock, of which about nine minutes was waiting for the gate (l. 3741-3753). The run before the final report was 3 hours 43 minutes, so the model took under a tenth of it.
- **The same failing run also held** the gallery popup regression (the stage 5 clamp fix) and a phone sheet test whose tap target moved, which the agent dealt with in the same window. The views were the cheapest of the three.
- **What ate the run instead:** phone probes and library faults for touch (the probe, L7, menu taps, sheet scroll, popup clamp, `IconCheck`, the `==` selector), screenshot comparisons against mockups, and the gate and Playwright waits.

## 7. What was awkward or impossible to express

- **Controls that run a callback, not a tool, are invisible to the route model.** The stage 6 shell has several:
  - the Tool tile, `paint/editors/phone/main_bar.ts:159` (`() => this.picker.toggle()`);
  - the two sheet tiles, `main_bar.ts:195`;
  - the sheet's chevron and close, `sheets.ts:195` and `:199`;
  - the More tile, `sheets.ts:324`;
  - the Commands button, `top_bar.ts:103`, a disabled placeholder with an empty callback.
  - Each carries its meaning in a description string ("Opens the tool picker, or closes it") that no rule reads. The plan's "every touch control carries a meta tag" cannot be true of these as written.
- **`phone.sheet` is state with no user.** The schema lists it as "(unbound)", and the findings view records `house.valid-state ... fits string` as observed. A datapath added for tests to read looks the same to the model as one added for a widget.
- **The notification row is a stand-in.** `PhoneMainBar` cannot be built in the vitest environment, so the row replaces it with `Object.create(PhoneMainBar.prototype)` and a bare `_sheets` object (l. 3709, 3767). The row then writes that object directly (`run: ... .open = "layers"`), so "polled, never notified" follows from the test and not from `PhoneSheets.open()`, which the row never calls. The agent's grep for `notifyChange` under `paint/editors/phone/` found none, which supports the answer, but the row would pass either way. The fixture also assumes `fx.state.screen` exists (typecheck error TS18048, l. 3758), which shows it was built for document and tool state rather than UI state.
- **The check box and shape rows stay "undescribed".** The agent's reason for the table entry (l. 2388) repeats the existing one: a family cannot narrow to the shapes of open layers.
- **Menu rows that are objects are unreadable to the model** (plan lines 371-373, `scripts/uxadapter/menus.ts:51-53`). Stage 2 kept the rows as strings and put notes in a side table (`COMMAND_NOTES`), which stage 8 will first read, so this run did not exercise it.
- **Golden-view friction.** Regeneration dirtied three files, and one (`paint.sizes.txt`) differed only in line endings from the repository's CRLF (git's "LF will be replaced by CRLF" warnings, l. 3622). Playwright also rewrote twelve tracked screenshots, unrelated to the model (l. 3622-3626). The agent had to restore both by hand.
- **Nobody could say what a regenerated view should show.** The agent judged the diff by size. The model has no statement of intent for `phone.sheet`, so "observed" findings are accepted because they are observed.

## What this suggests for stage 7 and the write-up

These are my reading of the evidence, not findings the transcript states.

- **A builder follows the model only where a test makes it.** Putting "reads the model" in `paint/CLAUDE.md` did not carry into the agent's summary or its habits. If the owner wants to learn whether the model helps during development, the next run has to ask for it in the prompt and in the gate, and the analysis should compare it with this baseline.
- **The gate does not include the model.** `pnpm run test` and the lint pass against stale golden views; only the whole Playwright suite fails. Stage 5 landed a model change unseen for that reason. Two changes would each have moved the failure to the commit that caused it: adding `uxmodel_schema` and `uxmodel_snapshots` to the per-commit gate (or moving the stale-view check into vitest).
- **A model-view failure asks for regeneration, not for a judgement.** The failure message names the command. Nothing prompts the builder to say whether the new term, finding or border count was intended.
- **The first stage 7 additions are already visible from this run:**
  - a state for each open sheet and for the tool picker, and a way to say that a menu is open;
  - a touch session per control kind that scrolls from it;
  - a judged border count in `side.chrome`;
  - model entries for the callback controls above.
- **The two owner faults are the clearest evidence of the model's possible worth.** Both are a class of fault (a press that acts before it is sure, and drawn chrome that outlives its owner) that a rule can state once for every control. The stage 1 probe covered one control kind; the model's inventory covers all of them.

## Open points

- I did not read the baseline run's result (l. 191), which is in a task output outside the transcript. Whether any uxmodel spec failed at baseline is not shown.
- I could not see the agent's reasoning, only its text and commands. Where I say it "took the diff as benign" I mean it moved on after reading five changed lines.
- The follow-up work after l. 3800 was still in progress when the file ends, so the L7 follow-up commit, the border commit and the full-suite result for them are not in the file.
