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

One review on 2026-12-05, limited to the 13 commits of the follow-up. Verdict: land after fixes.

- It found no wrong `proved` or `violated`, and the three mock apps gave the same counts before and after.
- It found four withdrawals that fire on an honest app. A repeated toolbar button withdrew everything after a JSON round trip. A route through a command palette was read as a button route. A custom rule was withdrawn for a lookup by the host's own term. One `requires` that the evidence contradicts withdrew results that read no precondition.
- The lesson for the checker: a withdrawal that fires on a well-formed app costs as much as a wrong result, so each one is attached to the rules that rest on what broke.

## Step 4.2, the adapter

Two reviews on 2026-12-05. Both said land after fixes, and the branch landed after the second set.

| Review | Findings | What they were                                                                                                             |
| ------ | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1      | 11       | Six false statements about the app, a declaration check that read names only, and tests that read the adapter's own output |
| 2      | 8        | No new false statement. Facts that rest on something unstated, and checks that rest on the driven states                   |

- **The six false statements:** the mode keymaps always live, the document's size writable, `layer.set_active(id=*)` as a command, a disclosure control on every layer, 37 tools called unreachable, and the brush list writing one term.
- **Why the first tests missed them:** keys, chains and writes were compared only with the golden view, which the adapter writes. The spec now holds tables written by hand from the app's source, and drives one real input on each of the 15 controls that write.
- **What review 2 changed:** every control in a scope was treated as present at once, and terms that determine each other were declared independent. The adapter now says less where it cannot say the truth.
