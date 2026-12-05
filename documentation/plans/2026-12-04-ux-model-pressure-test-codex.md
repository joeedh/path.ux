# UX model pressure test

## The five most serious findings

1. The solver proves false guarantees over valid variant values. S1 gives a command the precondition `not(memberOf(x, items))`, with `x: Item` and `items: set<Item>`. `Item` has the variant `Ready { selected: bool }`. The checker returns `proved: enabled whenever always`. A valid state whose set contains the very object held by `x` makes that precondition false. S2 also produces a false containment proof, and S8 proves that a set cannot contain two values of the same variant tag even when their fields differ. These failures need no invariants. The primitive generated tests pass while these proofs fail.

2. Evidence does not reliably withdraw proofs. A snapshot with `x=true, derived=false` leaves an enabled proof marked `proved`, given the definition `derived = (x=true)` that the snapshot contradicts. A broken invariant also leaves `quiet-press` proved, and leaves `machines-sound` proved when the machine id contains a colon. A trace that starts with a broken invariant and repairs it during its first input reports the invariant as `observed` and retains its dependent proof. E6–E9 reproduce four separate failures in assumptions, evidence checking and dependency attribution.

3. The checker reports violations without an applicable counterexample, beyond the admitted sub-kind problem. L3 has two ordered press rows: the first consumes `x=true`, and the second runs a command requiring `x=false`. The checker reports that the second row can fire while the command refuses at `x=true`. The actual runner chooses the first row there; enumerating both boolean states finds no refusing execution. E2 reports `tool changed` when the trace contains only its after-value, so the asserted difference has no recorded before-value. S5 reports a counterexample containing an uninhabitable variant tag.

4. The trace checker accepts evidence that never tested the contract and misses a recorded change. E1 reports an `ensures` predicate as `observed` although its only term is absent. E3 reports `keeps: {all:true}` as observed with all declared values missing. E5 reports an empty trace as `observed` for `quiet-press`. E11 records a valid variant whose ordered selection changes from `[a,b]` to `[b,a]`; both the preservation contract and undeclared-change conformance say `observed`. The comparison routine sorts nested ordered collections.

5. The plan's assertion that path.ux pins every event to its source editor is false. H1 executes the real TextBox inner input handler with another editor current. The callback sees that other editor, and no context push occurs. The same probe's ordinary UIBase listener does push the source editor. The concrete application case is a focused textbox in editor A followed by a hover that makes editor B current, without moving keyboard focus. TextBox's inner input callback then uses the shared context without restoring A. This affects the instance binding and recorder directions in core 3.3 and emission 6.4; it is more than the admitted absence of model instance ids.

## Method and execution

- Work stayed in C:/dev/path.ux-uxmodel-pressure-codex. No existing repository file was edited, and no commit, push, rebase or branch change was made.
- The plan, its two supplied inputs, the prototype and the relevant real-library code paths were read. Claims about other repositories were not independently verified.
- Probe labels S, E, H and L refer to the four new test files listed below. Each probe contains its complete model, rule and evidence. Tests that demonstrate defects assert the actual defective output so that the observations are reproducible. Their passing status does not certify checker correctness.
- The independent evaluator in S7 does not call `evalPred` or solver helpers. With seed 20261204, it checks 1,200 generated implications over 256 concrete states: two sets over `{a,b,c}` (one ordered), and an optional scalar. It covers equality, emptiness, positive `atLeast`, containment, constant membership, term membership, conjunction, disjunction and negation. The solver returned 219 proofs, 981 refutations and no unknowns. Every proof survived that concrete search; every returned witness satisfied the independent evaluator and type validator. The directed variant and boundary probes then broke soundness outside that sample.
- H1–H6 execute real library functions in happy-dom. H1 supplies a small context-wrapper substitute to distinguish wrapped and unwrapped dispatch. H2 supplies a picked draggable element. H3 uses the real DataAPI and fake timers. H4 uses real menu construction with a minimal tool API. H5 uses actual ToolOp modal registration and DOM keyboard dispatch with a small table adapter. H6 uses the real ToolStack with a deferred `canRun`. These are not full application or browser integration runs.
- Before adding probes, `pnpm exec vitest run tests/uxmodel` passed 122 tests in 9 files.
- The final pressure run, `pnpm exec vitest run tests/uxmodel/pressure`, passed 37 probes in 4 files.
- The final combined suite and typecheck results are recorded at the end of this report. Detailed probe output was also obtained with `--reporter=verbose --disableConsoleIntercept` before the final three probes were added.
- The sandbox could not resolve `pnpm`. Corepack attempted a cache operation that permissions rejected. After approval, the requested commands used the installed pnpm outside the sandbox. No dependency installation was performed.

## Verdicts for every section 10 claim

### C1. Protocol expressiveness

Claim: “Protocols (obligations + invariants + `implements`) are expressive enough to define Selection, Mode, Gesture and Request without engine primitives, for every behaviour in the survey.”

Verdict: falsified for the current language.

- The additional failure is a relation between changed values across an input, not just the already admitted inability to require a change or count undo steps. Selection addition needs `after.items = before.items union {hit}`. L8 attempts it with the available constructs. `ensures: memberOf(hit, selection)` accepts `before=[a], hit=b, after=[b]` as `observed`, although a was lost. Adding `keeps(selection)` rejects the correct result `[a,b]` as `violated`.
- The missing construct is a before/mark-qualified term usable in a predicate, together with set difference or a quantified member relation. `keeps` compares one entire term with itself. It cannot preserve just its old members while permitting additions. `Pred` has one environment and compares terms only within that environment (scripts/uxmodel/predicate.ts:25 and :128). `each` ranges over machines or commands, not elements (scripts/uxmodel/model.ts:299).
- I also attempted the survey's remembered tool per workspace and mode, a request field that receives a pick while main selection stays unchanged, and accept/cancel with a committed result equal to the preview. A fixed mode and one fixed slot can be remembered. A fixed main-selection term can be preserved. Generic workspace-indexed marks, dereferencing a dynamically chosen request slot, and equality of two arbitrary values across phases cannot be written with the current rule fields. The detailed construct audit is below.
- The plan already admits that Request and Gesture were not protocols and that some rules require code. The new result is that even the selection add contract needs a relational temporal construct beyond the new `trace` form. Calling it a protocol does not supply that construct.

### C2. Three evidence tiers

Claim: “Static, snapshot and trace tiers cover the checks in section 7 without needing a fourth.”

Verdict: survived as an evidence classification, not as a claim that the checker implements every listed check.

- I tried to force a fourth tier with async completion, trailing notifications, geometry, hover/click agreement, shared selections and remembered state. H3 and H6 need causal boundaries or more observations; the observations are still a trace. A measured overlap or sampled member is still snapshot evidence. A sharing declaration, capability declaration or precedence relation remains schema evidence. A before/after relational contract needs a richer predicate, not a different evidence source.
- I walked the section 7 table: declaration consistency, protocol presence, reachability, key shadowing, pick ordering and capabilities belong to static declarations; actual flags, values, overlap and kind samples belong to snapshots; restoration, hover/click agreement and ownership transfer belong to traces.
- Missing runtime declarations cannot be recovered by renaming an evidence tier. The missing information and the incorrect decisions found here do not establish that a fourth tier is necessary. This attempt covered every category in the table but did not implement the deferred geometric checks.

### C3. Predicates, machines and keymap layering

Claim: “A closed predicate language plus small machines expresses the sketch's rules and the survey's keymap layering without escaping to code.”

Verdict: weakened.

- Conditional keymaps and their order can represent ordinary mode layering. S7 made 1,200 attempts to break primitive predicate implications, and the baseline key tests execute conditional hiding and fallback cases. Those bounded attempts survived.
- L1 constructs a keymap with `when: never` and one binding `A -> act`. The checker returns `proved: reachable by hotkey` and `proved: each of 1 binding(s) reachable from editor can run`. Sending A to the mock host records `takenBy: nothing, ran:false`. scripts/uxmodel/keys.ts:99 treats the first candidate as live without checking its condition. This breaks the claim that the represented layering is checked correctly, rather than proving that the notation cannot express it.
- L2 puts an unconditional no-effect press machine before a command's press machine on the same surface. The gesture-only route rule returns `proved: reachable by button, gesture`. The recorded press goes to the first machine and runs no command. Every press has the same outcome because both machines remain idle and their guards are unconditional. scripts/uxmodel/check.ts:316 and scripts/uxmodel/machine.ts:161 consider the target machine alone, omitting precedence between machines.
- H2 and H5 additionally disprove the stated correspondence to the real host's keyboard order; see the source findings below. The admitted geometric fact providers and missing node-tag derivation are not counted again as new failures.

### C4. Adding registration and metadata to real builders

Claim: “Registration-is-description can be added to path.ux's builders without breaking existing widgets, and `StdUXMeta` can emit nodes of this form. Verify against `ui_meta_tags.ts`, `ui_meta_walk.ts`, and the NodeEditor selection code.”

Verdict: weakened.

- The metadata attachment and walking mechanisms exist. scripts/core/base/ui_meta_walk.ts:12 descends light and UIBase shadow children; :37 makes a path from a supplied scope and the tag's segment. StdUXMeta exposes actual owner properties for enabled state and refusal at scripts/core/base/ui_meta_tags.ts:288 and :309. A blanket statement that tags lack these fields is no longer true of this tree.
- H4 builds a real tool-path menu row that refuses with `No selection`. The row has `_disabled=true` and `_refusalReason={reason:"No selection"}`. Its attached StdUXMeta reads `enabled=true` and `refusal=undefined`. The menu and metadata use different property names. A direct tag-to-node emitter would record the wrong behaviour for a real, already-tagged control.
- The instance guarantee used to justify context-based bindings fails in H1. NodeEditor's selection is instance data at scripts/editors/nodeeditor/nodegraphview.ts:171, and its raw TerminalDot extends HTMLElement at nodeframe.ts:106 with a direct listener at :149. It is not covered by UIBase's listener wrapper either.
- I did not implement a builder migration or alter widgets, so backwards compatibility is not established or disproved for a carefully designed future adapter. The new evidence shows required work in real metadata and event dispatch, beyond the known lack of tags and DOM-free builders.

### C5. Total pick order

Claim: “Anchor families with layer and order give a total pick order for a viewport with gizmos, scene elements and widgets over it.”

Verdict: not testable here.

- I tried to construct two overlapping members of one family with the same layer/order, plus an overlaid widget. The prototype's `FamilyDef` has no layer, order, bounds, view or pick-source fields (scripts/uxmodel/model.ts:61). `resolveAnchor` resolves an id, not a point (scripts/uxmodel/anchors.ts:53). There is no actual picker output to compare with the proposed ordering.
- The proposed `object-hit` family assigns one order to unbounded members. That example alone does not specify how ties between its members are resolved. This is a design question exposed by the attempted input, not a demonstrated implementation failure. The plan already marks these mechanisms unbuilt.
- I did not inspect the 3D repositories mentioned in section 11 because the worktree restriction excludes them.

### C6. Emission with 100k elements

Claim: “Emission of a 3D editor with 100k elements stays small with families and sampling.”

Verdict: not testable here for a 3D editor with sampling.

- L7 tests the available approximation: one ordinary family over a set of ids, once with one member and once with 100,000. Both schemas are identical and contain 481 characters. That part survived.
- The 100,000-member snapshot emits 1,188,939 characters and includes `item-99999`. `App.snapshot()` has no sampling parameter (scripts/uxmodel/mockhost/host.ts:713), and `snapshotText` prints the complete bound set. This measures the current implementation; it does not refute a sampling design that the plan explicitly says was not built.
- No 3D projection, geometry query or sampled snapshot implementation exists in this prototype. I therefore did not extrapolate this timing or size to a real 3D editor.

### C7. Opaque availability and actual flags

Claim: “A tool's `canRun` and refusal can be wrapped as `opaque(fn, {reads})` by `container.tool` with honest `reads`, and `require enabled when P` can be checked from the node's actual flag. Verify against path.ux `ToolOp.canRun`, `Refusal` and the meta walk.”

Verdict: falsified for the claimed actual-flag check; the future wrapper remains unverified.

- E10 supplies `command.enabled=true` and a present node with `node.enabled=false`, refusal `parent disabled`. An opaque command's enabled guarantee returns `observed: enabled in this snapshot`. scripts/uxmodel/check.ts:284 reads `snapshot.commands`; it never reads `snapshot.nodes` for this rule. This is consistent with the implemented command-level rule, but contradicts core 3.5 and section 7's promised guarantee over the actual control flag.
- H4 independently demonstrates a real disabled menu row being emitted as enabled through StdUXMeta. scripts/menu/menu.ts:636 writes `_disabled` and `_refusalReason`; scripts/core/base/ui_meta_tags.ts:288 and :309 read `disabled` and `refusalReason`. menu_ops.ts:126 attaches the tag without translating those fields.
- `toolImpl` still constructs and executes an op through `self.ctx` and attaches a PathToolMeta without installing a `canRun` reader (scripts/core/utils/container_menu.ts:167 and :222). That is already admitted and is not itself a new finding.
- Async `canRun` is real: ToolStack's gate is outside its serialization lock (scripts/path-controller/toolsys/toolstack.ts:259). H6 exercises it. There is no automatic way in the supplied wrapper API to prove a complete read set through methods and op inputs; the plan admits that boundary. I did not claim to have disproved an explicitly authored honest read set.

### C8. Stable unique ids

Claim: “An id made of a declared scope and a key for what the control does is unique within its scope and survives a rebuild, a reorder and a change of data prefix.”

Verdict: falsified for uniqueness as currently enforced; ordinary rebuild stability survived.

- L4 rebuilds two tool controls in reverse order and changes their subject paths from `first.value` to `second.value`. Sorted ids stay identical and `unique-keys` is proved. This tests the prototype's separation of subject from identity, not an unimplemented path.ux data-prefix adapter.
- L6 creates two families of the same kind in the same scope, bound to different state stores that both contain `same`. Both have the id `editor/item:Item/same`. The checker returns `proved: 0 node keys are unique within their scopes`. `addFamily` appends without a collision check (scripts/uxmodel/model.ts:444); `unique-keys` only checks ordinary node registration problems (check.ts:829).
- L5 also shows that `commandKey("paint#left")` equals `commandKey("paint", "left")`. There is no restriction or encoding that separates those legal string inputs. The ordinary node collision is correctly reported, so this case weakens automatic uniqueness but does not demonstrate a false proof. Family collisions do.
- Split-editor instance identity is already admitted as missing and is not counted again.

### C9. Multi-object edit

Claim: “Multi-object edit fits as a `participants` set on one mode variant, with no keyed state and no quantifier beyond the `all` form invariants already use.”

Verdict: falsified against the current predicate and rule language.

- A variant can store a participants set. The required contract in library section 4 is stronger: `items all parent in participants`. I tried to express that predicate over two selected vertices with the same local id in different objects. `Pred` has no `all` binder, element-parent projection, dereference or variant-field access (scripts/uxmodel/predicate.ts:25). `within(items, participants)` compares vertex ids with object ids and does not project parents.
- L10 uses `Object = kind("Object")`, `Vertex = kind("Vertex", Object)`. The validator accepts the bare vertex id `1` and rejects `{parent:"object-a",id:1}` with `expected an id of a Vertex, got object`. `Kind.parent` is used as type ancestry by the solver, not as an object's parent-id relation (solve.ts:50). An encoded string could store a composite identity, but the predicate evaluator cannot recover its parent.
- The plan already says participants were not built. The inconsistency is that section 0 makes this a version-1 decision, library section 4 supplies its required invariant, and claim C9 says the needed `all` form already exists, while core 3.5 and the implemented predicate language have no such construct. This is not a request to implement the separately deferred per-object mode system.

### C10. No false solver proofs

Claim: “The solver never reports a false proof. Reviews found three after its own tests passed (section 7).”

Verdict: falsified.

- S1: `Item = Ready {selected:bool}`, `x:Item`, `items:set<Item>`, command requires `not(memberOf(x,items))`, guarantee enabled always. Output: `proved: enabled whenever always`. Concrete state: `v={tag:"Ready",selected:true}`, `x=v`, `items=new Set([v])`. Both values validate and the precondition evaluates to false.
- S2: `a:orderedSet<Item>`, `b:set<Item>`, guarantee enabled when `within(a,b)`, command requires `isEmpty(a)`. Output: `proved: enabled whenever a within b`. Concrete state: `a=[v]`, `b=new Set([v])`; condition true, command precondition false. Every value validates.
- S8: `items:set<Ready {selected:bool}>`, command requires `not(atLeast(items,2))`. Output is `proved`. Concrete state: two Ready objects, one with `selected=false`, one with `selected=true`. Validation succeeds and `atLeast(items,2)` is true. A variant tag is not the complete domain of its values.
- S3: `x:string`, command requires `eq(x,"\u00000")`, guarantee enabled always. Output is `proved`. The valid state `x="ordinary"` refutes it. The named literal and generated stand-in are identical strings. The API imposes no reserved-prefix restriction.
- S4: `x,y:string`, `s:set<string>`, command requires `not(and(atLeast(s,-10),memberOf(x,s),not(memberOf(y,s))))`. Output is `proved`. The valid state `x="a", y="b", s={"a"}` refutes it. A negative threshold is accepted by the public constructor; its negative contribution removes witnesses needed by other atoms.
- Source: scripts/uxmodel/solve.ts:25 creates fresh tag-only objects for each variant domain; :154 recreates them for each collection. Strict identity implements membership in predicate.ts:124. solve.ts:124 adds `n` directly to the witness budget; :133 and :135 create stand-ins without avoiding named strings. These are separate defects from the three previously described reviews.
- The 1,200 generated primitive cases did not find a false proof. S6 also preserved distinct ordinary optional witnesses, returned `unknown` for string-set versus number-set containment, and returned `unverified` for an enabled rule with an impossible condition. These successful controls delimit the tested subset; they do not repair the directed counterexamples.

### C11. No unsupported violations

Claim: “The checker never reports a violation that no real state shows. The static tier fails this today where a refutation depends on two sub-kinds being disjoint (section 7, question 30).”

Verdict: falsified independently of the admitted sub-kind issue, including at the trace tier.

- L3's entire state space is `x:boolean`. Its rows are `(idle,press,idle,when x=true)` followed by `(idle,press,idle,command act)`, where act requires `x=false`. Output: `violated: the row can fire while act refuses: x = true`. The real runner returns row 0 for true and row 1 for false. There is no third state and no refusing row execution. check.ts:697 checks the row's own guard without excluding earlier matching rows.
- S5 defines `Mode = Impossible {members: EmptyEnum} | Ready`, with `EmptyEnum.values=[]`, and requires Ready. Output is a failed implication with witness `{tag:"Impossible"}`, and check returns `violated`. The validator rejects that witness; no value of its required field exists. Ready is the only inhabitable tag. solve.ts:31 ignores variant fields when enumerating a witness. No checker validation rejects this declaration before reporting the false counterexample.
- E2 records a string term only after an input, with value `brush`, and asks that it keep its value. Output: `violated: tool changed`. The absent before-entry is not a recorded unset string and fails the string type. A real input that left brush unchanged is compatible with all supplied observations. trace_rules.ts:185 checks only after-value presence, then differing at :132 compares against an invented undefined before-value.
- E4 adds another semantic conflict: a rule with `since` awaiting command start, `at` command finish, `keeps(x)` and `ensures(x=true)` receives only finish with `x=false`. It reports a violation even though no mark exists. model.ts:291 says an input with no mark is not compared. trace_rules.ts:195 evaluates `ensures` regardless. At minimum the declared mark semantics and evaluator disagree; this case is not needed for the stronger L3 and E2 refutations.
- The claim in emission section 7 that unsupported violations are confined to static evidence is therefore false. Missing trace evidence can also produce one.

### C12. Trace contracts as records

Claim: “A contract about what an input may change can be stated as a `trace` record, with no rule written as code. Task B1 showed it for five contracts, and for two of nine findings of a UX review the form was not designed from (12.4).”

Verdict: weakened.

- Whole-term preservation and restoration can be stated. L9 interleaves marks for commands a and b, marks after their first inputs, and then compares each command with its own mark. It reports `observed: held at each of 2 matching input(s)`. Changing b's final value produces `violated`. E12 preserves the repaired behaviour that missing marks with passing ensures produce `unverified` when keeps could not be checked.
- L8 demonstrates an additional expressiveness gap: preserving the pre-existing portion of a set while permitting additions. This needs a relation involving before-state terms, not an arithmetic counter or a demand that some state change. C1 gives the exact attempted records and results.
- E1–E5 and E11 break the evaluator's handling of evidence even for contracts it can state. A literal record removes handwritten rule code but does not establish that every input was tested correctly.

### C13. Recorder boundaries

Claim: “A recorder on path.ux can give the state before and after an input, with asynchronous `canRun` answers and notifications delivered on a later frame (6.4, question 31).”

Verdict: weakened; the stated completion boundary is insufficient.

- H3 uses a real watched number with `{debounce:{trailing:200}}`. After setting 0 to 1 and calling `flushPathNotifications()`, model state is 1 and displayed state remains 0. It remains 0 for 199 ms and becomes 1 at 200 ms. The flush has completed, but its reaction has not. pathwatch.ts:237 drains the dirty set; :406 schedules the trailing timer and returns. This differs from the admitted ordinary one-frame delay: even waiting for the stipulated flush does not delimit the update.
- H6 invokes a slow tool first and a fast tool second. The first tool's `canRun` is a deferred promise. The fast tool completes before that promise resolves. Actual execution order is `[fast,slow]`; input 1's observed pair is `[0,1]` and input 2's is `[0,2]`. These pairs overlap and do not form a serial sequence in arrival order. Recording in completion order also makes the slow tool's original before-value disagree with the fast tool's after-value. The current trace's changed-outside-input check treats that difference as a fault (scripts/uxmodel/trace.ts:124).
- ToolStack deliberately checks availability before taking its execution lock (toolstack.ts:259). `HotKey.exec` starts `api.execTool` and does not return its completion promise (simple_events.ts:926). A recorder wrapped only around key dispatch therefore lacks the completion handle as well.
- H1 shows that the proposed context-bound readers may read another editor. More timestamps alone do not fix this.
- A recorder could serialize inputs or record causal operations and report unknown boundaries. I did not falsify that general possibility. I falsified the sufficiency of “all canRun answers settled, followed by the notification flush” as the boundary for every current path. The trace schema has no completeness/boundary field, and its evaluator currently makes positive decisions on missing evidence.

### C14. Withdrawal of every dependent proof

Claim: “A proof is withdrawn whenever evidence breaks something it rests on, for every rule kind that uses the solver.”

Verdict: falsified.

- E6 declares `derived = eq(x,true)` and requires a command with precondition `derived=true` whenever `x=true`. Given snapshot `x=true, derived=false`, output remains `proved`, with `given:["definition:derived"]`. Definitions become assumptions at check.ts:941, but snapshot and trace invariant checks do not test definitions.
- E7 declares invariant `x=true`, and a command requiring that invariant. Its only trace input starts false and ends true. The enabled proof remains `proved given assumption`; the invariant becomes `observed: held in each of 1 recorded input(s)`. trace.ts:182 checks only the after-state, omitting the first before-state (and every later before-state as an invariant evaluation).
- E8 declares invariant `x=true` and a press command guarded by `x=false`. A snapshot breaks the invariant. The invariant is `violated`, yet `quiet-press` remains `proved: no press row runs a command or a handler`. Its aggregate subject is `machines`; dependency discovery tries to look up a machine with that id (check.ts:620 and :1096).
- E9 uses machine id `canvas:pick`, an unconditional row running a command requiring `x=true`, and invariant `x=true`. Snapshot x=false violates the invariant, but machine soundness stays proved. check.ts:1098 splits the id at the colon before looking up its predicates. The public id type imposes no colon restriction.
- E13 tried the ordinary path: an enabled proof depending on an explicit invariant is correctly withdrawn for a false snapshot. It also supplies `x=true` and `x=false` invariants together; both are reported as contradictory violations. Those controls survived. They do not establish the stronger every-rule, every-assumption claim.

### C15. One real editor under desktop and touch rules

Claim: “One model of a real editor can pass a desktop rule set and a touch rule set. The prototype showed it for a mock app that was reworked with that aim.”

Verdict: not testable here as an integrated real-editor claim.

- I ran the existing mobile tests, including the reworked diagram's touch checks, taps, holds, moves, cancellation and continuing mouse/keyboard support (tests/uxmodel/mobile.test.ts:52, :83 and :147). I inspected the transform and the real NodeEditor selection and gesture handlers. This supports the stated mock result.
- The real NodeEditor has no installed Model adapter, action identities joining its closure hotkeys to tools, or measured family targets. Making it pass would require the adapter and behavioural work that the plan explicitly postpones. A description written just for this test would not establish registration-is-description in that editor.
- H5 tests only one real modal adapter, not an editor, a touch profile or a complete UI. It is not used as evidence that this larger claim passed.

### C16. Tables run and recorded by modal ToolOps

Claim: “A machine table can be both run and recorded by path.ux's modal ToolOps.”

Verdict: survived for a concrete minimal adapter.

- H5 subclasses the real ToolOp and gives it a MachineRunner with `idle --press--> held` and `held --key:Escape--> idle`, the latter restoring. The initial press starts the runner; `modalStart` installs real modal dispatch. Escape is dispatched from a focused DOM input.
- Actual output records row 0 and row 1 with their from/to states, calls the restore handler, and ends the modal. `stepFault` accepts both recorded steps. The focused input receives zero keydown callbacks because modal capture consumes Escape first.
- I deliberately exercised real modal installation and teardown instead of calling the adapter's key handler directly. The attempt did not break the claim. It does not cover real pointer-capture fallback, concurrent modals, undo commits, app-specific facts or a production recorder.

### C17. Declared-state coverage

Claim: “Coverage by declaration leaves nothing unseen that changes declared state, given a trace that exercises it.”

Verdict: falsified.

- E11 declares `mode: Edit {selection:orderedSet<string>}`. The complete trace records `{tag:"Edit",selection:["a","b"]}` before and `{tag:"Edit",selection:["b","a"]}` after. Both values pass validation. No declaration takes the input (`takenBy:"nothing", ran:false`).
- Actual outputs are `contract: observed, held at each of 1 matching input(s)` and `conformance.declared-change: observed, no state changed undeclared in each of 1 recorded input(s)`.
- scripts/uxmodel/trace_values.ts:6 considers ordering only for the outer term. Its recursive calls at :12 and :18 sort nested arrays and sets regardless of their declared field type. That erases a selection-order change visible in the recorded data. This is not undeclared state, an unrecorded intermediate state or a sampling limitation.
- E3 separately shows that missing declared values are accepted by an all-state contract. That is an evidence-completeness failure, rather than an attempt to demand visibility into undeclared application state.

## Additional findings from the checker and real library

### Incomplete evidence produces positive trace decisions

- E1 declares an optional string and records neither side of it. `ensures:isEmpty(term)` yields `observed: held at each of 1 matching input(s)`. The term was never tested; undefined from a missing Map entry is mistaken for a recorded absent optional. The same distinction is relevant to before/after predicates used to select inputs. trace_rules.ts:80 and :194 do not check presence before predicate evaluation.
- E3 declares a document string, supplies empty before/after value maps and asks to keep all state. It receives the same observed result. trace_rules.ts:152 iterates after-map keys instead of requiring the model's declared terms. The explicit-term missing-after guard introduced in the previous review does not cover all-state selectors or missing before-values.
- E5 sends `trace:[]` to legacy `quiet-press`. It returns `observed: 0 press(es) were recorded, and none changed declared state` (check.ts:623). The general trace form correctly returns unverified when nothing was compared, but the legacy wrapper does not use that decision.
- These are additional evidence failures, not requests to restate the already admitted limits of unobserved application behaviour.

### Core 3.3 overstates context pinning

- H1 distinguishes the real TextBox DOM input path from a UIBase listener. ui_textbox.ts:66 and :72 assign handlers directly to an inner HTMLInputElement. `_change` reaches `_updatePathVal`, which reads `this.ctx` at :508. Only UIBase.addEventListener supplies the surrounding area push/pop (scripts/core/base/ui_base_dom.ts:98).
- A concrete two-editor case follows the source: focus a textbox in editor A; hover over editor B without clicking. FrameManager.ts:218 samples that hover and :227 pushes/pops B, setting it current. A remains the keyboard target. Its next input can read B through the shared context because the inner input callback has no wrapper. AreaWrangler returns the last instance when its per-type stack is empty (area_wrangler.ts:215). The probe confirms the missing wrapper; this complete two-area sequence was inferred from source, not driven in a browser.
- TerminalDot is another direct HTMLElement listener in NodeEditor (nodeframe.ts:106 and :149). The pointer-specific modal listener calls the op without any context helper at simple_events.ts:662. The generic modal path calls `handleAreaContext` before the handler, but that helper immediately pops the context rather than wrapping the call (:521 and :603). Modal locking can preserve an earlier instance, but this is not the universal wrapping asserted in the plan.
- Ordinary hotkey dispatch is wrapped at FrameManager.ts:1032 and :1057. ScreenArea's final on_keydown fallback is wrapped at ScreenArea.ts:1007. Those inspected paths agree with the narrow context claim; they do not cover the counterexamples.

### Core 3.6 and question 15 do not describe the actual keyboard precedence

- The prototype explicitly prioritizes a focused text input over a running gesture (mockhost/host.ts:589; trace.ts:111). H5 shows the actual modal listener taking Escape in window capture before a focused input. simple_events.ts:641 registers capture listeners; :605 calls the modal handler and :609 stops propagation. The observed `fieldKeys=0` and restored machine contradict focus-first precedence.
- H2 has no focused text input but a draggable element under the pointer. The real screen keydown path does not call its keymap dispatcher. `checkForTextBox` returns true for draggable elements independently of focus (ui_textbox.ts:563), and FrameManager.ts:2734 returns immediately. “Every other key goes to the single global handler” omits that suppression case.
- I followed the remaining path: active-editor maps in order, screen map, `testAllKeyMaps`, then area on_keydown (FrameManager.ts:1018 and :2733). This part broadly matches the plan. The real `testAllKeyMaps` loop includes the active area again; keys.ts:43 excludes it. This difference is established by reading both dispatch loops; its effect on a live editor was not tested.
- KeyMap.handle returns true after a matching binding even when execution throws; asynchronous string-tool rejection is caught inside HotKey.exec (simple_events.ts:926 and :987). This supports the plan's narrower statement that refusal does not pass the chord to a later binding.

### Menu templates are only partly static data

- String tool entries and declarative custom-entry labels can be inspected without constructing rows. This part of the accepted emission direction is feasible from the inspected types.
- `MenuTemplateItem` also permits an existing `Menu` object and a callback receiving HTMLElement (scripts/menu/menu_types.ts:45). `createMenu` directly inserts a Menu instance at menu_ops.ts:92, calls a function with `document.createElement("div")` at :133, and its own first action is `newMenu` at :51. `newMenu` constructs a custom element (menu.ts:1019).
- The function case is already admitted in core 3.4 and is not a new finding. The additional case is a template such as `[alreadyConstructedSubmenu]`: it is an array with no template callback, yet its subtree is a live Menu, not a recursive data template. Menu.menu creates such submenus imperatively (menu.ts:1010).
- No headless recursive schema extractor was run. The exact type and construction paths show why “menus are already data templates” establishes a restricted subset, not a DOM-free schema for every closed menu. This is a limitation on the accepted premise, not a finding that running the existing builder headlessly fails; that is already admitted.

## Goal G1 construct audit

These attempts treat the supplied survey as the requirements. They do not re-verify vendor behaviour.

| Behaviour attempted                                                                                                       | Result with the current rule fields                                                                                                                                             | Exact additional construct needed when it fails                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Add or toggle selection while retaining unaffected members (survey 2)                                                     | L8 accepts loss of an old member with the expressible hit-membership postcondition. Whole-term keeps rejects a correct addition.                                                | Before/mark-qualified terms inside predicates and a set-update relation, or quantification over old members.                                 |
| Restore a fixed tool slot after leaving and re-entering a fixed mode (survey 3.1)                                         | Existing Mode rules and the interleaved-mark control L9 work for this bounded form.                                                                                             | None for a fixed mode/slot pair.                                                                                                             |
| Remember tools independently for arbitrary workspaces and modes (survey 3.1 and 7)                                        | A constant mark per machine/command cannot bind its identity to an arbitrary workspace ref. Enumerating a closed set of workspaces is a smaller contract.                       | Marks grouped by state values, parameter binding over entities, and an indexed slot binding.                                                 |
| Route a pick into the currently requested CAD input while leaving main selection unchanged (survey 2.4–2.5; plan Request) | A fixed main-selection term can use keeps; a fixed target can use ensures membership. A dynamically chosen `into` ref cannot select the term to inspect.                        | A dereference/indexed state term and dynamic target binding. Dynamic min/max also need comparisons to state terms instead of only constants. |
| Cancel a preview and retain unrelated state (survey 3.3)                                                                  | Restoring the same named term to its own earlier value is expressible. Restoring all state also restores unrelated state unless terms are enumerated.                           | A selector for the gesture's declared changed terms if the set of such terms is dynamic.                                                     |
| Accept the preview as the committed result, then clear preview (survey 3.3)                                               | `keeps` compares a term with itself; ensures reads only after-state and input facts. It cannot equate committed-after with preview-before.                                      | Cross-term equality with temporal qualification. A host boolean reporting that the commit was correct moves the contract back into code.     |
| Re-edit any previous feature and validate dependent results after rollback (survey 4)                                     | An enabled capability and a fixed snapshot predicate can be stated. A generic relation over the chosen historical operation, its pre-state and later dependent features cannot. | Operation identity binding, historical-state references and quantification over dependencies.                                                |
| Multi-object selection contains only elements of participants (plan library 4)                                            | Storage of participants is possible; `items all parent in participants` is not a Pred.                                                                                          | Parent-object projection, structured refs or a host relation, and an element quantifier.                                                     |

Finite special cases can be expanded into many rules by an author. That does not supply the generic, unbounded contracts the claim names. Computing an opaque host fact such as `selectionWasAddedCorrectly` also changes the claim: the behavioural contract is then implemented in that fact provider.

## Internal inconsistencies that affect implementation

- Core 3.7:381 and question 32 say the missing behavioural checks are `custom` rules today, including counts across inputs and who took an input. The implemented custom callback receives only Model (model.ts:313), with no snapshot or trace argument. check.ts:884 invokes it that way and classifies its boolean result as static proved/violated. A count over the supplied trace cannot be implemented through that interface without an external capture or an additional binding convention. This is a mismatch between the promised escape and the actual API, beyond the admitted limits of the closed trace form.
- Core 3.1:40 says a snapshot validates every value and that checks reading wrong values mean nothing. Validation is a selected `valid-state` rule at check.ts:893, not a prerequisite for checking a snapshot. Other rules independently read the same maps. E1–E3 show the related trace completeness problem. A snapshot-validation feature being available is different from the universal validation described there.
- Core 3.3 and question 28 say the open instance problem is only on the model's side. H1 and the unwrapped source paths contradict that premise. Emission 6.4 depends on it when directing the recorder to read state for the input's instance.
- Section 7 says a snapshot or trace violation shows a recorded state and confines unreal counterexamples to static evidence. E2 contradicts this directly: the missing before-value is synthesized as undefined and reported as a change.
- Core 3.7:343 says parameters other than a kind were not built. `ProtocolArgs.types` exists at model.ts:144; Mode uses those type arguments for its mode and slot at library.ts:160. The prototype does support those specific additional parameters. It still does not support arbitrary protocol generics, extends or with.
- The task list leaves B11, adding absent beside disabled, open. `NodeState.present` already exists, and App.snapshot sets it according to whether the scope is open (model.ts:483; mockhost/host.ts:726). This distinction is already represented in the mock. The real-host absence problem remains, but the listed mock task does not accurately describe what has been built.
- The multi-object decision and its claimed existing `all` syntax disagree with the predicate surface, as detailed in C9. This is consequential because the language is also declared sufficient for now; the required invariant would need a language extension or opaque host computation.

## Probe files added

- [solver.pressure.test.ts](../../tests/uxmodel/pressure/solver.pressure.test.ts): 8 probes. S1/S2/S8 demonstrate variant false proofs; S3 a stand-in collision; S4 an atLeast witness-budget failure; S5 an impossible refutation; S6 successful controls; S7 the 1,200 generated implications with an independent evaluator.
- [evidence.pressure.test.ts](../../tests/uxmodel/pressure/evidence.pressure.test.ts): 13 probes. E1–E5 test missing evidence, marks and zero-input observation; E6–E9 test proof withdrawal; E10 separates command and node availability; E11 tests nested ordered state; E12–E13 preserve successful mark, withdrawal and contradiction controls.
- [host.pressure.test.ts](../../tests/uxmodel/pressure/host.pressure.test.ts): 6 probes. H1 tests context wrapping; H2 tests key suppression; H3 tests a trailing notification after flush; H4 tests real menu metadata; H5 runs and records a table through a modal ToolOp; H6 tests overlapping async input completion.
- [language.pressure.test.ts](../../tests/uxmodel/pressure/language.pressure.test.ts): 10 probes. L1/L2 test impossible routes; L3 an impossible refusing row; L4–L6 identity stability and collisions; L7 the 100k-member mock emission; L8 selection-add expressiveness; L9 independent per-command marks; L10 parent reference representation.

## What could not be examined

- Other checkouts and repositories, including Visualnovel, webgl-app-framework, coredcc and forgedcc, were outside the permitted directory. Their grounding claims remain attributed to the supplied plan, not independently confirmed here.
- There is no prototype implementation of 3D anchor families, geometry sampling, pick layers or view-dependent hit resolution. The tested family size is a mock node-family result, not a 3D performance result.
- No real editor has the complete UX model adapter in this tree. A production migration, desktop/touch integration and backward compatibility cannot be established by the isolated host probes.
- Happy-dom does not establish browser pointer capture, GPU hit tests, visual target sizes or actual multi-window focus behaviour. The context sequence involving two live editors is source-derived; H1 isolates its missing wrapper.
- The generated search is bounded to three ordinary string elements and 1,200 formulas. It does not prove completeness over arbitrarily large sets, every optional nesting, all numeric values, arbitrary iterable objects or every combination of invariant, machine and input profile. The solver's enumeration limits were not exhaustively characterized.
- A general recorder with operation causality, instance identity and explicit incomplete boundaries was not implemented. H3 and H6 test why the currently stated boundary is insufficient, not whether such a recorder is impossible.
- No fixes were made. The tests intentionally preserve the demonstrated defective outputs.

## Final checks

- `pnpm exec vitest run tests/uxmodel/pressure`: 37 tests passed in 4 files.
- `pnpm exec vitest run tests/uxmodel`: 159 tests passed in 13 files, including the original 122 tests.
- `pnpm exec tsgo --noEmit`: passed with exit code 0 and no diagnostics.
