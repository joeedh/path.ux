# Paint app stage 4: what the reviews found

- This belongs to [the stage 4 plan](2026-12-05-paint-app-stage-4.md). Each step is reviewed by an agent that did not see the work, and this file keeps the counts.
- The rule the reviews hold the checker to: `proved` and `violated` are never wrong, and a result the checker cannot decide is `unverified`.

## The app's hidden state (O5, O7)

One review, on 2026-12-05. It asked for fixes, and the branch landed after them.

- A tool record written at this version cannot be read by an older path.ux. Documented, not changed.
- A restored `_area_id` did not move the id generator. Fixed in the library.
- Three tests could not fail or were hidden by the polling of path watchers. Strengthened.

## Step 4.1, the language additions

Three reviews on 2026-12-05.

| Review | Verdict          | Findings | Wrong results on honest input | Where                                                         |
| ------ | ---------------- | -------- | ----------------------------- | ------------------------------------------------------------- |
| 1      | Land after fixes | 8        | 4                             | The JSON form, the value for none, the guard on term identity |
| 2      | Land after fixes | 9        | 1                             | The JSON reader, evidence keyed by term identity              |
| 3      | Land as is       | 9        | 4                             | Older code that the step did not touch                        |

- **Two causes lay under most of reviews 1 and 2.** The reader built a model by its own route and skipped what the model layer checks. Evidence is keyed by the identity of a term, and nothing checked that the evidence and the model held the same objects. Both were fixed at the cause.
- **A search that could not fail.** The first search for the value for none used the solver's own evaluator as its judge. With an independent judge, putting the old fault back makes the two evaluators disagree on 2407 predicates.
- **Review 3 found faults in the checker that landed before this stage.** A model problem withdrew nothing. Evidence that breaks a declared type left a proof standing. A keymap listed twice in the key order shadowed itself. An unset field and an absent field were spelled differently. Their fixes follow the landing, with a table of what each static proof assumes and which evidence withdraws it.
- The third reviewer expects a fourth review to find more, where a proof rests on something no evidence checks. The planning session chose the table of assumptions over a fourth review. Steps 4.4 and 4.8 sort every finding on the real app by where the fault lies, which is the check on what the reviews missed.

## The follow-up to step 4.1

Four reviews on 2026-12-05, each limited to the commits since the one before. Each said land after fixes. The last fix was checked by the reviewer that asked for it.

| Review | On                            | Findings | Wrong on an honest app |
| ------ | ----------------------------- | -------- | ---------------------- |
| 1      | 13 commits of the follow-up   | 8        | 4 withdrawals          |
| 2      | Narrower withdrawal, presence | 13       | 4 wrong `proved`       |
| 3      | The fixes for review 2        | 6        | 1 wrong `violated`     |
| 4      | The fixes for review 3        | 3        | 1 wrong `violated`     |

- **Review 1:** withdrawals that fire on a well-formed app. A repeated toolbar button after a JSON round trip, a route through a command palette, a custom rule's lookup by the host's own term, and one contradicted `requires` withdrawing results that read no precondition.
- **Review 2:** the new presence condition proved routes it should not have: through a family whose set is empty, through a menu whose opener is absent, and through a gesture surface that is never present. A second declaration that added a condition replaced the first silently.
- **Review 3:** a menu row was called unreachable because its opener is absent where the row exists, though the menu can stay open across the change. `max-controls` did not count a family's members.
- **Review 4:** the planning session had asked for route rules to read a command's `requires`. That gave one question two answers, and the request was withdrawn.
- **What the rounds showed:** each fix to presence was right about the case it was written for and wrong about a neighbour. The reviews stopped finding faults in the withdrawal code after review 2.
- **Left as it is, each pinned by a test:** a rule's reads are recorded once for the rule and not for each result, so evidence against one declaration can withdraw a neighbour's result in the same rule. A machine on a surface in a popup whose opener is conditional is doubted even where it certainly runs. The touch mock app breaks its own `items-exist` invariant in long sessions.

## Step 4.2, the adapter

Two reviews on 2026-12-05. Both said land after fixes, and the branch landed after the second set.

| Review | Findings | What they were                                                                                                             |
| ------ | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1      | 11       | Six false statements about the app, a declaration check that read names only, and tests that read the adapter's own output |
| 2      | 8        | No new false statement. Facts that rest on something unstated, and checks that rest on the driven states                   |

- **The six false statements:** the mode keymaps always live, the document's size writable, `layer.set_active(id=*)` as a command, a disclosure control on every layer, 37 tools called unreachable, and the brush list writing one term.
- **Why the first tests missed them:** keys, chains and writes were compared only with the golden view, which the adapter writes. The spec now holds tables written by hand from the app's source, and drives one real input on each of the 15 controls that write.
- **What review 2 changed:** every control in a scope was treated as present at once, and terms that determine each other were declared independent. The adapter now says less where it cannot say the truth.

## Step 4.3, the hand-written model

One review on 2026-12-05. Verdict: land after fixes. The fixes were checked by the planning session.

- **What held:** all 24 closed `requires` agreed with `canRun` in the 17 states the builder drove and in six more the reviewer drove.
- **Two invariants were false.** A file with no layers loads, and so does a file with no brushes. Each invariant's reason had said that this was not checked.
- **The claims failed the checker's own rules, and no test ran those rules.** `Selection` bound "all" to every shape of the document, `Clipboard` left a required slot unbound, and `Mode` with no slot brought no rule.
- **No driven state lacked an active layer,** so two errors the reviewer planted in the tables passed.
- **The lesson for step 4.4:** a statement written by hand is checked only in the states someone thought to drive. Loading a file reaches states that no command does.

## The checker round from the first run

Two reviews on 2026-12-06 by one reviewer: the round, then its fix.

- **The round** fixed two faults the paint app's first run found, and added `controls-follow-commands` and a pending answer for a command.
- **The review found three wrong `violated` on honest input.** A member of a family was compared with the family's one answer, a control in a closed popup was compared, and the solver's side still read a member's id as text.
- **The fix was verified** against the reviewer's probes, with eleven more of its own.

## Step 4.4, snapshots and the first run

One review on 2026-12-06. Verdict: land after fixes. The second part of the step, a rerun on the fixed checker, was checked by the planning session.

- **Two snapshot facts were false.** A hidden control on a closed tab page was recorded present, and three sliders were recorded enabled while their inner parts were disabled.
- **Two rows of the sort blamed the wrong place.** Nudging a shape was called a fault of the app, though a drag commits the same command. Six violations on paste came from a rule the run generated, which stated something false about a command that answers later.
- **Two of three planted errors were caught only by a golden file.** The spec now compares presence and five sizes with what Playwright reads on its own, and the snapshot reader has unit tests.
- **What held:** in six probed states every command's recorded answer matched a direct call of its `canRun`, and the reviewer pressed four of the ten buttons while their command refused.

## Step 4.5, instances and the settled mark

Three reviews on 2026-12-06 by one reviewer, the second and third limited to the fixes.

- **Review 1, land after fixes, 8 findings.** Two were a wrong `violated` on an honest app: with two instanced scopes one instance's command answers overwrote another's, and a key handed by the fallback to another editor's instance was held against the model. The honest-session test could not fail.
- **Review 2, land after fixes.** All eight were fixed. One new wrong `violated`: a term defined over instance state could be declared shared. Two cautions were too broad, and one of them hid a true violation with one canvas open.
- **Review 3, land as is.** It found no way around the recording of what a rule written as code reads.
- **What held in all three:** a model with no instanced scope gave findings identical to `master`.
- **The lesson:** each wrong result came from a declaration that reads instance state from outside the instance. The table of which instance each declaration reads was written after review 2, and it should have come first.

## Step 4.6, the library's hooks

Two reviews on 2026-12-06 by one reviewer. Both said land after fixes, and the planning session checked the last fixes.

- **Review 1.** With tracking off, behaviour matched `master` in every case tried, at the cost of one more promise for each tool. With tracking on, a modal tool whose start threw was reported as run, and a modal child in a macro could stay open for good. The comparison of `canRun` reads and the `toolstack` rows of the notification table were wrong.
- **Review 2.** Every finding was fixed. The tracked code is a copy of the untracked code, so a later edit could change one and not the other. The sweep now runs both ways for that reason.
- **Found by the reviews and left in the library:** a macro that never ends.
- **A claim the builder could not settle** was settled by a measurement: a spec that failed on the branch failed as often on `master`.

## Step 4.7, the machines

Two reviews on 2026-12-06 by one reviewer. Both said land after fixes, and the planning session checked the last three.

- **Review 1.** The app behaved as on `master`, and every row matched the code. The review found a fault of the app that the builder's spec had driven past: a second pointer starts a second gesture. The spec caught the builder's three planted errors and missed two of the reviewer's three. Every snapshot said the canvas surface was absent, and the spec had been changed to skip it.
- **Review 2.** The fixes held, and all ten planted errors were caught. Keys sent during a gesture were not counted, and the test that every row is taken read a list written by hand. It met a second fault of the app: a click while the lock is busy.
- **The lesson:** a spec that checks reports against a table also has to check that a report was made at all, and for the right canvas. The builder's first spec checked only the reports it received.

## The trace forms and the solver's split

Three reviews on 2026-12-06 by the reviewer of step 4.5, each after the first limited to the fixes.

- **Review 1.** The solver's commit could land as it was. Elsewhere it found a wrong `violated` already on `master` (the stale waiver), a mock host that could not write the new notification form, and two ways to hide a dead key.
- **Review 2.** The fixes held. An unknown taker could hide a command that the gesture's machine cannot run, and two honest gestures on two canvases gave a `violated` with nothing changed.
- **Review 3.** One slip was left: a change across an input that did not settle still decided a result.
- **A decision against the reviewer.** It suggested `violated` where the model expects a keymap and the trace says the taker is unknown. The recorder writes "unknown" exactly where a library menu or a modal may have taken the key, so the result stays `unverified`.
- **The lesson:** each new way for evidence to say "not known" was also a way for a dishonest host to hide something. Every form needed a probe from both sides before it was safe.

## Step 4.6, the recorder

Four reviews on 2026-12-06 by one reviewer, and five short reviews of the checker fixes they led to.

- **Review 1.** Reading the state changed which canvas a menu command acted on. The planning session had already reported, from the builder's evidence, that the menu acts on the canvas in use. That evidence was produced by the fault.
- **Review 2.** The planning session had told the builder that a late gesture report belongs to the input that caused it. The builder rewrote closed records, and a trace then said a press had stepped the machine before its release. The instruction was reversed.
- **Review 3.** An input was marked settled before an earlier input's change had been drawn, which gave 11 false `violated` results on an honest session. The choice of the canvas in use was wrong for a bare modifier key and for the wheel.
- **Review 4.** Land as is.
- **The checker fixes.** Two decisions of the planning session opened a hole or gave a false `violated`, and the reviewer of the checker caught both before they landed.
- **The lesson:** the wrong-canvas fault was missed twice by probes that happened to use the canvas the fault lands on. A probe for a fault of "the wrong one of two" has to be run from both.

## Step 4.8, the first run with traces

One review on 2026-12-06. Verdict: land after fixes. The planning session checked the fixes by building the view from two sets of traces.

- **What held:** the recorder fix, probed from the other side. A handler that starts a tool at once, from a microtask or from a chain of promises keeps it on its input. One that starts it from a timer or a frame is now always recorded apart, where before it was the input's on some runs and not on others. Every `violated` result the reviewer traced was real.
- **The kept view changed on the reviewer's first run.** It listed the rules "observed or proved in every session" from the findings that came back, and three handler rules are decided only when one input happens to settle. The heading was false as well: they were decided in 1 of 195 sessions.
  - The view now lists rules from the run's own list, and no line of it carries a reason that timing decides.
- **A claim tested:** `exclusive-gesture` is `violated` at Space's release during a pan once both inputs before it are marked settled. The planning session ruled it true of what the trace shows, and a gap of the language (J27).
- **A gap in the checker** came out of the same finding: an input that a check read and could not decide left nothing, where it should leave a doubt (J39).
  - Fixed on a branch of its own, with two short reviews. The first found that `exclusive-gesture` had the same gap and gave an `observed` that the trace contradicted, which the builder had argued was safe. The second found that the new doubt for a change between two inputs was charged to a canvas the change did not belong to.
  - On a battery with 50 inputs marked unsettled in each session, the `violated` lines were the same before and after, and every added line was a doubt.
- **The lesson:** a kept output is stable only if nothing in it depends on which inputs settled. Seven runs on one machine agreeing did not show that.

## Step 4.9, the rules from the review

One review on 2026-12-06. Verdict: land after fixes.

- **What held:** no `violated` result was false about the app. The reviewer fixed three faults in a scratch copy, and exactly their three pins flipped. A write planted on a press was caught by the narrowed `quiet-press` rules.
- **One rule could report a real edit as a selection step,** because it counted every term of the active layer as selection. Found by reading, and fixed with a session that locks and hides the active layer.
- **One rule was known to be too strong and was pinned anyway:** the rule for removals reported New, which the review answers with a question and not an undo step.
- **Rules that state one fix of several.** The review often allows two fixes, and five rules would fail the other one. Each rule now says which fix it chose.
- **Two findings sorted as unstated could be stated** by a `custom` rule, and now are: a key that reaches the browser (U10), and the Blur brush's Color control (U32).
- **A new fault from the reviewer's probe:** one drag of a curve point in the library's curve widget leaves two undo steps. The review did not have it, and neither did the rules.
- **The lesson:** a rule written from a finding tends to state the fix its writer had in mind. A reader of the result has to be told which fix that was.

## Step 4.10, the fixes

- **The fix list was pressure-tested** before any code changed. Verdict: rework in four places.
  - The button change could not use what it planned to: the record of what a `canRun` read is a debug tool, and nothing notified when the undo stack changed.
  - The hook planned for clearing a refusal is off in a shipped app.
  - The planned question before New and Open would have forgotten the open file after a Cancel.
  - A press ignored "on any canvas" would have broken the other canvas's machine.
- **Group 1, two reviews.** The first: land after fixes. The second: land as is.
  - The button change replaced `update` on the instance, which broke the documented `update.after` hook.
  - The library's own Save button stayed disabled after a save ended, because the flag its `canRun` reads is written with no notification. A button now asks again at every update while it is held disabled.
  - Two of the new tests passed with the code they covered taken out. Both were replaced.
  - A name had leaked into the `pathux` barrel through an `export *`. The planning session caught it from the diff of the barrel fixture.
- **Groups 2 and 4, one review.** Verdict: land after fixes.
  - The builder had changed two lines of the library so that an icon enum's button showed its item's description. The review found the change wrong for other applications: an enum with names and no descriptions would have shown a name made from its key. The change came out, and the paint app sets those descriptions itself.
  - The kept views left the 16 waived results out and listed their rule as never violated.
  - The reason the six shape commands give in paint mode named a key that does not work everywhere, and the review could not make the app show the reason at all.
  - The reviewer took four fixes out one at a time. Each time exactly that fix's pin failed.
- **Group 3, three reviews.** Two said land after fixes, and the third, of the checker fixes, said land.
  - **A wrong `proved`.** A binding that takes its key and runs nothing was left out when a rule compared the chords of two editors. The rule proved that both agree on Ctrl+A while another rule, in the same run, said one of them could never run it. Such a binding now reads as a callback binding does in every static rule.
  - **A model wrong in silence.** The screen keymap of every mode is merged into one. The merge could put two bindings of one chord in an order that no mode has, and nothing failed.
  - **A command on a canvas that is not shown.** After the area of the canvas last used switched to another editor, a View menu command still acted on it.
  - **A decision reversed.** The planning session decided that the tool keys run nothing while a menu is open, believing that no key ran there before. Ctrl+Z always had. The decision made the tool keys a special case that the model could not state, and it was taken back: they run as the other screen keys do.
  - The reviewer of the app pressed about 200 keys over every area in both modes, and took three fixes out: exactly their 11 pins failed.
- **Group 5, three reviews and three short ones of the fixes.** Each of the three said land after fixes.
  - **A redo that read the screen.** A redone brush delete removed the brush active at the redo, and a redone New copied it. A redo now acts on what the first run acted on.
  - **A race.** Two queued undos read the same step before the lock was taken, so the second selection was never put back. The restore moved under the lock.
  - **A fault reported on a correct app.** Once a brush could be undone, the rule that a mode keeps its slot failed after New, a mode switch, undo and a switch back. The planning session first relaxed the rule for every caller, which hid the fault it exists for, a slot that all modes share. The relaxed form is now only for a slot that one mode owns.
  - **A fault older than the branch.** A drag on a shape's number field applied its first move and threw at every later one. The test for drags only asked whether the value had moved at all.
  - **A fix that lost values.** The planning session chose to build the typed-number fix in the app after the builder had stopped it. The first form lost the second value typed into a field, through the same throw.
  - **A rule specified twice by the planning session, and wrong both times.** The rule that a typed value is one undo step failed a correct session, then missed a field that writes a step for each key. The builder designed the third form from recorded sessions, seven correct and three with planted faults.
  - The layer opacity field had the typed-number fault and was not on the list. A question about a test's stand-in field found it.
- **Group 6, one review and two short ones of the fixes.** Verdict: land after fixes.
  - **Work lost with no question, twice.** A gesture that is cancelled put the flag back as it found it, over a change another pointer had made meanwhile. And a change made while the Open dialog was up was replaced by the file. The flag is now put back only if nothing else changed, and such a load is refused.
  - The second review found that the refusal covered one dialog only. With two dialogs up, the second file still replaced the change.
  - Four tests passed with their code taken out. Of six list entries the builder then removed as dead, two were not.
  - The reviewer made New discard without asking, and the rule for the fault reported it.
- **Groups 7 and 8, one review.** Verdict: land. The fixes it asked for were tests and comments.
  - The reviewer could not leave the guard stuck on, which would have left the canvas dead, in a dozen ways of ending a gesture or closing the question.
  - With the guard taken out of the app, and then out of the machines, the rules reported each case.
  - A test for a stroke that starts after its own release had been removed with the fix. No route in the app reaches that case, and the test went back.

## Step 4.11, the acceptance checks

- The branch had three reviews, and the first two said land after fixes.
  - **A fault of the checker.** The reviewer planted a drag of a shape's number field that also changed the brush radius. `conformance.declared-change` said `observed`, because the field's control declares no writes and the check then compared nothing.
  - **A fix that weakened a result.** The builder closed the same hole in what a `keeps` rule reads. A rule that was `violated` on `master` then read `observed` with a clause in its message. That part was taken out (J76).
  - **Still silent.** The first fix left a field, a keymap with no command and a focus move with no doubt. A table of 24 kinds of taker now pins each.
  - **Two messages that were false**: "no row ran" where a row with no handler had run, and "the model has no node" for a member of a family.
  - **A test that tested nothing.** The planted reset of review 60's case changed nothing in its session, and the test passed with the plant removed.
  - **A cost that was not what it seemed.** The builder dropped a term for pixels because its hash took 32 ms. The reviewer timed the hash at 2 ms in node.
