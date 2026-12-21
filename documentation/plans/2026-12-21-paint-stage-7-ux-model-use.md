# How the stage 7 builder used the UX model and its rules

Status: analysis of one transcript, written 2026-12-21. Nothing here changes code. It is the counterpart of [the stage 6 baseline](2026-12-19-paint-stage-6-ux-model-use.md) and uses the same layout.

- **Transcript:** `paint/artifacts/transcripts/stage7-build-agent.jsonl` (2990 lines, 26 MB). One build agent worked in `C:\dev\path.ux-paint-stage-7` from 04:21 to 14:03 UTC on 2026-12-21 (9 h 42 min), then handed back (l. 2989).
- **Output of the stage:** 38 commits, `6c5d7f22..ad71f3a6`, and the records `2026-12-20-paint-stage-7-log.md`, `-log-2.md` (M0 to M58), `-unsaid.md`, `-mobile-rules.md`, `-rules.md`.
- **Line numbers** are lines of the JSONL file. Commit times in git are UTC-8, so 21:16 in git is 05:16 UTC in the transcript.
- **Labels:** "Judgement" marks my opinion, "Inference" marks a step beyond the evidence. Everything else was checked against the transcript or a commit.

## Short answer

- **The model was used this time, and it found most of what changed in the app.** Of 9 faults whose fix changed the app or a library default, 6 were reported first by a rule, 3 were found by the agent (1 by reading code, 2 in screenshots). No reviewer or test found an app fault first.
- **The rules found real faults that nobody was looking for.** The clearest case is a sheet that was empty for about 50 ms after it opened. A recorded run of 70 existing phone specs reported it at l. 2114, and the fix was two lines at l. 2172, a minute later.
- **Most of the rule findings do not need the model's reasoning.** Targets under 44 px, a missing help text, two commands with one help text and a pick area of 36 px could each be found by a plain Playwright assertion over the same list of controls (judgement). What the model supplied was the list: 124 controls, 16 states, two screen sizes.
- **The model was not free.** Of 93 starting findings, 31 led to a change in the app. 58 led to a change in the model description or the measuring, and 4 to a waiver. About 3.5 k lines of rules, adapter, specs and tests were written for about 460 lines of app and library change.
- **Waiting for checks took 68% of the wall time** (397 of 582 min), by my classification. Fixing the app took about 25 min of active work.
- **The rules were wrong or silent in ways that only a fresh reviewer caught.** Three rules skipped 38 of 124 controls without saying so (found by the reviewer, l. 2778). The agent's log said the rules held "for every control" until then.
- **Against stage 6:** the brief and the gate made the difference. Stage 6 had 0 app changes from the model and 23 of 909 calls on it. Stage 7 had 9 faults and 8 commits from rule findings. That is not like for like, because stage 7's brief made the model the job (section 6).

## How to read the transcript

- The file has 855 `tool_use` blocks. **728 are distinct** (127 are replays after context compactions). The agent's context was compacted 7 times (l. 176, 377, 607, 1036, 1440, 2052, 2572).
- Tool mix of the distinct calls: Bash 701, Read 19, PowerShell 3, ToolSearch 1, TaskStop 1, Skill 1 (frontend-design), Agent 1 (the review), SubagentHandback 1. The agent read and edited through Bash heredocs and small Python scripts, so the tool name says nothing about the kind of work. I classified calls from the command text.
- Thinking blocks are empty in the file. Intent comes from the visible text, the commands and the records.

## 1. Who found each change to the app or the library

### What counts

- A change counts if the fix altered what a user or another app sees. The 10 commits are M43 to M52. The library changes M44 and M47 are counted with the app change they enable. M29 (a barrel export) and M27 (meta tags on the openers, "nothing the user sees changes") are not behaviour changes.
- Tooling changes (adapter, rules, views) are in section 3.

### The table

| #   | Commit and log entry           | Change                                               | First found by      | Evidence                                                                                                             |
| --- | ------------------------------ | ---------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | `699236fc` M43                 | A sheet fills its fields in the frame it opens in    | rule                | `conformance.presence`, 27 violated results in the recorded phone specs (M42); l. 2114, fix l. 2172, probe saw 50 ms |
| 2   | `95b27f05` M44, `bb984ab0` M45 | Up and Down no longer share a help text              | rule                | `paint.distinct-names`, 8 findings in the first touch score (M26)                                                    |
| 3   | `a3e3bd50` M46                 | A finger picks a shape from 22 px (was 6)            | rule                | `touch.canvas-pick-slop`, 1 finding at 36 px (M35). The plan had predicted it at 12 px (plan l. 356)                 |
| 4   | `90327fb1` M47, `484d6cd7` M48 | Every control of the sheets takes a 44 px press      | rule                | `paint.target-size` 26 findings, `touch.target-spacing` 10 findings (M30)                                            |
| 5   | `2f6015c4` M49                 | A blur brush shows no Color on a phone               | rule, already known | `paint.blur-hides-color`, the same finding the desktop has had since stage 4 (U32)                                   |
| 6   | `3e1d3ef2` M50                 | The help picker answers on every control             | rule                | `touch.help-everywhere`, 15 findings (M33)                                                                           |
| 7   | `c0d7b4c2` M51                 | The triangle in a layer's row is 44 px wide (was 20) | agent, reading code | M51 note: found while reading `layer_list.ts` for M50. No rule reads it                                              |
| 8   | `1f6aba41` M52                 | A panel's title is 44 px high and folds the panel    | agent, screenshot   | M52; before and after pictures read at l. 2495-2555, fix l. 2611-2647                                                |
| 9   | `1f6aba41` M52                 | The Type list's name is no longer cut                | agent, screenshot   | M52; l. 2679 "the real fault is that the light field behind the name is as narrow as the box minus its height"       |

### Counts

| First found by             |                                     Faults |               Commits |
| -------------------------- | -----------------------------------------: | --------------------: |
| A rule                     | 6 (one of them already known from stage 4) |                     8 |
| The agent, reading code    |                                          1 |                     1 |
| The agent, in a screenshot |                                          2 | 1 (shared with row 8) |
| A reviewer                 |                                          0 |                     0 |
| A test                     |                                          0 |                     0 |
| The owner or coordinator   |                         0 inside the stage |                     0 |

- The owner decided after the stage that the desktop follows the phone on the blur brush (M59, commit `d08ebbeb`, outside the range). That is a decision, not a fault found.
- The reviewer's findings changed the rules and the log, not the shell (M55 to M57). When the skipped controls were measured, all 38 passed (M55; I did not re-run it).
- Tests caught the agent's own first forms of M42 and M24 (a changed desktop view, a failed spec), and both were corrected before the commit.

### Would a plain assertion or a screenshot have found each rule-found fault as easily? (judgement)

- **Row 1, sheet empty for 50 ms.** No. A screenshot after settling shows a full sheet. A plain assertion needs someone to suspect the first frame and count fields in the frame of the press. The agent wrote exactly that test afterwards (`phone_sheets.spec.ts`), but only because the rule reported it. This is the strongest case for the model, since it came from 70 existing specs with no new test.
- **Row 2, shared help text.** Yes, with about ten lines: "no two command rows share a description". A screenshot cannot show it, since the text appears only in the help picker.
- **Row 3, pick area.** About the same effort by assertion, but it needs a probe at several distances, which the reader page already had. A screenshot cannot show it.
- **Row 4, sizes and spacing.** Sizes: a loop over bounding boxes finds the same 26. A screenshot at 393 px would not show 28 px against 44 px reliably. Spacing needs each control's neighbours, which is still a short loop. The model's contribution was the list of controls in 16 states, including controls that are only present in some states.
- **Row 5, Color on a blur brush.** Yes, by screenshot or by a one-line assertion. The rule had reported it since stage 4, so on the phone it added nothing new.
- **Row 6, help picker.** An assertion needs the picker's lookup at each control's centre. It is a loop, but only the model's list of controls says where to loop. A screenshot cannot show it.
- Taken together: no rule-found fault depended on routes, machines, kinds or invariants. What found them was the control list, the measuring and the traces (judgement).

## 2. Faults that the rules missed, and why

- **The triangle (row 7).** It is a part of a list's row, with no command, datapath or opener, so the reader gives it no node (`unsaid` N9). Found by reading code. Judgement: a rule that read every clickable element (and not only the model's controls) would have caught it.
- **The panel title (row 8).** The reader counts a panel's title among the parts of the screen and gives it no node, so no size rule saw a 20 px title (M52 finding, N9).
- **The cut name in the Type list (row 9).** `touch.names-not-clipped` reported no violation for 124 controls at two sizes. The fault was a painted field narrower than its text. Inference: the rule measures the width of text elements and not of the field behind them, so it could not see this. M52 does not say why.
- **The 38 controls nobody tested.** Three rules (`touch.target-spacing`, `touch.help-everywhere`, `touch.reached-at-centre`) filtered on controls in view. Each skipped control produced no finding, not even "unverified". The reviewer found this (l. 2778, finding 1).
  - It also found that M48 had cleared one violation by pushing its control out of reach: `tools.brushes[n].type` lost its spacing finding and had none afterwards.
  - When the controls were measured (M55, `7c6ca640`), all 38 passed, so the shell was fine. The agent's earlier text said the rules held "for every control" (M48, M50).
- **Cases the model could not state at all**, kept in the language record: two-finger gestures (N1), Android's Back (N2), soft-keyboard typing (N3), where a popup sits (N5), a limit counted per row (N11), the slider panel that belongs to no scope (N16).
- **The 5-button limit.** The rule passes only because the two bottom rows are counted as two scopes; together they show 6 (M26). The reviewer found that the log did not raise it (l. 2778, finding 2). The agent asked the owner in its report, and the owner confirmed the per-row reading later (M59).
- **A rule that cannot say no.** `touch.scroll-runs-nothing` is the rule that would have caught stage 6's dropdown fault. It found nothing, on 24 controls and then 45. Inference: either no such fault is left (stage 6 fixed `Button`) or the rule is weak. I cannot tell which.

## 3. False and useless findings, and what led to what

### Of the 93 starting findings (M26 and M27)

| Cause                                                                                  | Count | What changed                           |
| -------------------------------------------------------------------------------------- | ----: | -------------------------------------- |
| No control was known to open a sheet, a popup or the picker                            |    49 | Model: openers got meta tags (M27)     |
| Tiles and choices measured at 28 px, though a press passes to the 48-72 px tile inside |     9 | Measuring: declarations (M27)          |
| Controls really under 44 px                                                            |    22 | App (M48)                              |
| Two commands showing one help text                                                     |     8 | App (M45), with a library change (M44) |
| The pan rows need the middle button or Space                                           |     4 | Waiver for touch (M53)                 |
| Color shown for a blur brush                                                           |     1 | App (M49)                              |

- **31 of 93 (33%) led to a change in the app. 58 (62%) led to a change in the model or the measuring. 4 (4%) led to a waiver.** These come from M26, M27 and M48, and the sum checks (49+31+8+4+1 = 93; 93 - 49 - 9 + 4 new menu rows = 39, as M27 says).
- **All findings that appeared, about 152:** the 93, 4 menu rows from M27, 28 from the new rules at the end of step 7, and 27 presence results. About 88 (58%) led to an app change. Without the 27 presence results, which have one cause, it is 61 of 125 (49%). These totals are mine and overlap by cause.

### New rules by outcome

- 9 new rules: 3 led to app change (`touch.target-spacing`, `touch.help-everywhere`, `touch.canvas-pick-slop`), 1 gave a false finding, and 5 found nothing (`reached-at-centre`, `names-not-clipped`, `select-all-same-place`, `press-restores-on-cancel`, `scroll-runs-nothing`).
- The false finding is `touch.chrome-follows-owner`: 14 screen borders after a sheet closed against 10 before. The reader's count used `checkVisibility()`, which does not see `visibility: hidden`. M39 (`98a3c33c`) changed the adapter. Stage 6's owner-found stray border had already been fixed in the library, so the rule's first report was an error in the reader.

### Rules that were corrected, settled or waived

- **Settled by hand (M3 to M23):** 7 dropped, 10 kept, 1 left out (`touch.quiet-press`), 1 replaced (`touch.toolbar-fits`). 12 route waivers renewed for both shells, 4 lapsed.
- **Waivers (M53):** 4 pan rows, touch only. `pinch.spec.ts` holds the two-finger route.
- **Weakened by the agent, then narrowed after review:**
  - M42 let `paint.brush-settings-undo-alike` leave open any change made by a key whose taker was unknown. The settlement was credited to O6, which does not cover it (reviewer, finding 3).
  - M56 narrowed it to a key that goes into a text box outside the model, and the Return after it. The owner confirmed this later (M59).
- **Timing noise:** the trace run added a line caused only by a slow machine (M28); the rule's result did not change.
- **The first reading measured nothing (M26).** The reader page had no viewport tag, `body` clipped at height 0, every control counted as scrolled away, and the rules were silent. The spec now fails if a press reaches no control.
- **Silent exemptions** are the largest kind of useless result: the 38 controls above, and 73 unverified results that never reach a decision.

## 4. Cost

### Method and confidence

- **Tool calls:** 728 distinct. I classified each by the paths and words in its command text (regular expressions, then spot checks of the unclassified ones).
- **Wall time:** each call gets the time until the next distinct call. Time spent in `sleep` loops and log tails is "waiting". Foreground checks are "run". Confidence: calls to within about 10 points; minutes to within about 15 minutes per category. Background runs overlap other work, so waiting is a lower bound on time lost to checks.
- **Total:** 582 min (04:21 to 14:03 UTC).

### By kind of work

| Kind                                        | Calls | Min | Share of time |
| ------------------------------------------- | ----: | --: | ------------: |
| Waiting (sleep loops, log tails)            |   147 | 321 |           55% |
| Running checks in the foreground            |   109 |  76 |           13% |
| Model, rules, adapter: reading and editing  |   248 |  88 |           15% |
| App: reading, editing, screenshots          |    89 |  25 |            4% |
| Records: log, plans, debugging notes        |    60 |  26 |            4% |
| Other (git, scratch copies, process checks) |    75 |  46 |            8% |

- Reading the model's code accounts for 157 of the 248 calls. The first 100 calls (04:21 to 04:41) were mostly reading the plan, the adapter and the rule set.

### By phase

| Phase (steps)                                | Calls | Min | Waiting and running |
| -------------------------------------------- | ----: | --: | ------------------: |
| 1-3 baseline, move the rules, settle them    |   240 |  95 |                  43 |
| 4-6 describe the shell, measure, tag openers |   146 |  80 |                  36 |
| 7 the 8 touch-only rules                     |    64 |  85 |                  67 |
| 8 traces and sessions                        |    72 |  72 |                  51 |
| 9 changing the shell                         |   134 | 147 |                 115 |
| 10-12 two shells, review, fixes, records     |    72 | 103 |                  84 |

- **Building the model, rules and adapter (steps 1 to 8):** 522 calls, 332 min (57%).
- **Fixing the app (step 9):** 134 calls, 147 min, of which 115 min was waiting or running. App edits and reads were 36 calls and about 13 min in that phase.
- **Checks in total:** about 30 gate runs, about 13 desktop rule runs (the recording run alone took 12.6 min at l. 2268, plus a trace run of about 2 min) and the touch sessions (4 of the 8 minutes they may take, M55).
- **Size of the work:** about 3.5 k lines of added rules, adapter, specs and unit tests (487 library, 703 `paint/uxmodel`, 1725 Playwright rules and specs, 586 unit tests) against about 460 added lines in the app and library widgets. Golden views added 2595 lines. Judgement: the first run of a rule set pays for the tooling, so this ratio would be lower on a second app.
- **Brief against gate:** each of the 38 commits has a "Checker" line in the log. The gate ran the two desktop specs on every run (`gate.sh`, l. 751). In five places one gate run served two commits (M28/M29 and four others, "one gate run served this commit and the next"), so I count those as covered by one run.

## 5. What the desktop rule set gave the phone, and what was new

### Free

- **The model's terms, commands, machines, keymaps and Selection claims.** M54: equal in both shells except two commands (`paint.discard_and_new()`, `paint.keep_unsaved()`). One module, `paint/uxmodel/declarations.ts`, describes both, with `declarations_phone.ts` for the phone's parts. The answer to "does one model serve both" is "partial" (M54).
- **Moving the rules.** M2: the transformation took the desktop rule set and kept 34 rules, changed 2, dropped 2, handed 32 to a person and added 2. After the hand settlement (M3 to M23) the transform view lists 21 settlements and 20 judgements where it had 32. The 12 route waivers were renewed for both shells with a one-line reason each.
- **The machinery:** the schema, the sizes view, the golden views, the recorder and the trace run. The recording of the desktop suite as traces (M0: 456 pass) worked for the desktop once the pages that load `?mobile=1` were left out of it (M1). The phone's own recordings are new (M42).
- **The desktop stayed the same.** After every step the desktop rule run was reported with no view change beyond M3's 12 waived lines per view and M28's header line. The reviewer confirmed the schema and sizes views are byte-identical to the base (l. 2778).

### Written new

- **16 phone states** and the phone's declarations (`phone_states.ts`, `declarations_phone.ts`, 703 lines in `paint/uxmodel`).
- **Adapter changes** for bars, sheets, popups, openers and hidden areas (M24, `00bfb89c`), and the open scopes in a trace (M38).
- **Measuring** that no fact of the model holds: positions, the part a scroller shows, what covers a centre, cut text (`touch_measure.ts`).
- **9 touch-only rules.** The library's `touch.quiet-press` was left out, and `touch.press-restores-on-cancel` took its place.
- **17 touch sessions** through real touches, extended to 45 controls with a scroll (M40, M55) and 4 more sessions (M57).
- **Meta tags on the callback controls** that open something (M27), which stage 6 had named as missing.
- **Three library changes**, each keeping its old default: a barrel export (M29), `CommandInfo.description` (M44), the check box's `HitSize` (M47). The reviewer found no change to what another app sees by default.
- **16 language gaps** recorded as N1 to N16.

## 6. Comparison with the stage 6 baseline

| Measure                         | Stage 6           | Stage 7                                          |
| ------------------------------- | ----------------- | ------------------------------------------------ |
| Brief mentions the model        | No                | Yes: "use the model when you design each change" |
| Gate includes the checker       | No                | Yes: every commit                                |
| Distinct tool calls             | 909               | 728                                              |
| Wall time                       | 3 h 43 min build  | 9 h 42 min                                       |
| Calls on the model              | 23 (2.5%)         | about 248 (34%), because building it was the job |
| App change from a rule          | 0                 | 6 faults, 8 commits                              |
| Fresh reviewer                  | None              | One (l. 2753, 6 min, 36 tool calls)              |
| Model description edited        | Only golden views | 16 states, openers, adapter                      |
| Instruction survived compaction | No                | Yes, all 7 summaries (l. 176 to 2572)            |

- **What changed because the model was in the brief and the gate:** the checker ran on every commit, the golden views changed only with an explanation, and the agent used the findings as its work list. Step 9 of the plan says to "take the violated findings one at a time" (plan step 9). The plan text, not only the brief, drove this.
- **Stage 6's four suggested additions were all made:** a state for each open sheet and the picker (16 states), a way to say a menu is open (`openScopes`, M38), a judged border count (M34, M39) and entries for the callback controls (M27).
- **Stage 6's owner-found faults against stage 7's rules:**
  - The dropdown that acts on a scroll: `touch.scroll-runs-nothing` found nothing on 45 controls.
  - The stray border after a sheet closes: `touch.chrome-follows-owner` reported a false violation first, and holds after M39.
  - Cut slider names: `touch.names-not-clipped` holds on 124 controls, but missed a cut name in the Type list (row 9). Judgement: no rule found a stage 6 fault that was still present.
- **Why it is not like for like:** stage 7's job included building the touch rules, the plan was pressure-tested, a reviewer ran, and the agent reads the model at the start of the run. The two stages had different tasks.

## 7. What was awkward

- **Flakes under load.** About 7 of the 13 desktop rule runs had 1 to 4 failures that all passed alone (M3, M25, M27, M28, M38, M42, M58). The phrase "5 s limit" appears on 8 lines of the logs, mostly for `notification.test.ts`. A drag test in `typed_values.spec.ts` failed in 3 recording runs and in none of 52 alone, cause unknown (final report, l. 2989). The agent reran each file alone, as the brief demanded, which cost about 5 to 10 min per case.
- **Golden views.** The gate rewrote the touch views with `UPDATE_VIEWS=1` (`gt.sh`, l. 1393), so a stale touch view never failed. The agent read the diff and explained it in the log. There were 35 `UPDATE_VIEWS` calls and 84 calls on view diffs. Twice the views differed only in line endings and were restored (l. 2402, l. 2652).
- **Rule runs were slow.** A desktop rule run is about 15 min. Two runs at the start were lost to port 5061, which Chromium refuses as unsafe (M0).
- **First forms rejected.** M24, M42 and M52 each had a first form that the checker or a screenshot showed to be wrong, and the agent dropped it. M52's first form made the list as wide as its column, and the sizes view showed 256 px in one state and 376 px in another.
- **Silent success** happened twice: M26 (viewport) and M55 (38 controls). Neither showed up as a failure.
- **Reviewer value.** The review used 6 min of wall time and found the hole in the rules, a settlement credited to the wrong decision, five trace rules with no decided result, and wrong counts in the log (M27 said "5 tiles", the diff shows 3). It was the only thing that checked the rules themselves.

## 8. What the evidence supports for ordinary frontend work

### Supported

- **With the model in the brief and the gate, a builder uses it.** Every commit ran the checker, and the findings drove step 9.
- **The model's list of controls and states turns a handful of manual checks into a sweep.** 124 controls over 16 states and two screen sizes were measured on every gate run, and the check cost the builder no extra work once written.
- **A rule can find a fault in timing that no one looked for** (row 1).
- **Fixes were small once found** (M43 was 2 lines of app code, M51 was 7).
- **The checker protected the desktop.** All desktop views stayed unchanged except as logged, and the agent's own bad first forms were caught by it.

### Not supported

- **That it is cheap to start.** The tooling was 7 times the size of the app change, and 68% of the time went to waiting for checks. Inference: a second app could reuse the rules, but this run did not test that.
- **That rules find most faults.** 6 of 9 here, and the 3 missed ones were visual or about parts of a list row. Counts of 9 are too small for a rate.
- **That the model beat a plain assertion or a screenshot.** I have no counterfactual run. My judgement is that only the first row (timing) would not have been found otherwise.
- **That passing means checked.** The reviewer found 38 untested controls behind a pass. Any ordinary use needs a "tested n of m" line in each rule's output. This is my recommendation, not a finding.
- **That the measure transfers to a team.** This is one builder, one app, one run, and the first run of the rule set. The plan was written by the people who built the model.
- **That the findings were mostly model findings.** 36 of the 88 app-driven results were sizes and spacing, which a bounding-box check would give. Judgement: the model-specific value was in presence in traces, the help picker's reach, and distinct help text.

## Open points

- I could not see the agent's reasoning, only text, commands and records. "Found by a rule" means the first mention of the fault in the transcript or record is a rule result. For rows 7 to 9 the log says "none from the rules".
- I did not run the checks, so I cannot confirm M55's claim that all 38 controls pass, or the counts after M55, beyond the header line of the committed view (`violated 0, unverified 73, waived 16, proved 191, observed 618`).
- The timestamps of lines in the replayed stretches after a compaction may not be the time of the original call. I used first occurrences only.
- Time attribution to "waiting" for the checker against the general gate (typecheck, eslint, prose, vitest) is not split. The desktop rule run is the part tied to the model; the rest of the gate would run without it.
- The owner's reaction to the stage is not in the transcript. Whether the owner found faults the rules missed after the hand-back is unknown.
