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
