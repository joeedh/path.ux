# A concise language for authoring complete UX

This report describes a proposed evolution of Pathux's UI metadata and the
Visualnovel application's behavior vocabulary into a language for authoring an
entire application's UX. Humans and LLMs would use it to preserve, inspect, and
change interaction design, including smartphone adaptations.

It accompanies [Smartphone productivity interactions in Pathux](smartphone-productivity-ux.md),
which records the marking-menu, help, editor, and pointer-ownership requirements.
This is a research and design report, not an implementation plan. The source
inspection described below did not include running the existing checks or porting
an interface.

## Goals

The language should be reasonably concise, behaviorally precise, and practical for
both human and LLM authors. Its definitions should drive the running interface and
produce the model used to inspect and check that interface.

The proposed development method is to translate the UX of
C:/dev/visualnovel unchanged, one coherent workflow at a time, while regularly
reviewing and revising the language. Selected Blender and VS Code workflows would
provide independent tests of its expressiveness. Smartphone redesign would follow
established desktop fidelity for the affected workflows.

Success requires more than representing screens. The language must express the
difficult interactions, support local changes without unrelated regressions, and
remain economical to author and maintain.

## Concise authoring is a core requirement

An LLM's ability to emit verbose machinery does not justify making that machinery
the authoring interface. JavaScript authors normally use iteration syntax instead
of manually invoking the iterator protocol. UX authors should have comparable
abstractions for recurring interaction patterns.

A marking menu should not require every author to restate pointer capture,
candidate selection, neutral-region cancellation, snapshot freezing, and release
handling. A named language construct can carry those established semantics. The
compiler can expand it into a more explicit representation for validation and
execution.

The language should favor:

- Short, composable constructs for common workflows.
- Registry-derived defaults for command names, descriptions, parameters, and guards.
- Reuse of named action sets across menus, toolbars, and alternate presentations.
- Explicit syntax for consequential exceptions, such as speculative execution.
- Local overrides that do not require copying a complete definition.
- Bounded, inspectable expressions rather than repeated low-level event plumbing.

Conciseness should not depend on cryptic abbreviations, invisible global state, or
defaults whose meaning changes with unrelated edits. Authors need to be able to
ask what a definition expands to and where each effective value came from.

For illustration only, a compact surface construct might resemble:

```text
marking selection.actions from selection.commonActions {
  slots selection.fixedDirections
  alternate sheet selection.actions
}
```

The construct would supply prepared opening, a frozen interaction snapshot,
visible candidate feedback, and standard cancellation. Command metadata would
supply explanations. This sketch is not a grammar proposal or an existing API;
its purpose is to illustrate the desired authoring level.

Measure source size, tokens, duplication, and edit size alongside correctness.
Also measure the retrieval context an LLM needs: a short definition that requires
reading a large, unpredictable chain of defaults may be expensive to edit. Token
measurements should identify the tokenizer used and include diagnostics and repair
iterations, not just the final patch.

## Language avenues to investigate

The authoring syntax is an open research question. The earlier sketch does not
select a language family. Several avenues should be prototyped against the same
workflows before committing to a grammar or embedding strategy.

| Avenue                          | What to investigate                                                                                                            | Main tradeoff to test                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| S-expression language           | Uniform forms for composition, bindings, guards, and interaction definitions; structured macros for reusable UX patterns       | Compact extensibility versus nesting, readability, and the difficulty of explaining macro expansions        |
| JSX-style embedded DSL          | Tree-shaped presentation inside TypeScript, with typed expressions and explicit embedded languages for behavior or constraints | Familiar application integration versus opaque host-language expressions and nested-language diagnostics    |
| Dedicated declarative language  | Domain syntax for menus, layouts, ownership, and lifecycles, using braces or indentation                                       | Concise domain constructs versus maintaining a parser, formatter, editor tooling, and migrations            |
| Typed host-language builders    | TypeScript functions or fluent builders that construct a behavior AST                                                          | Existing tooling and easy adoption versus boilerplate and ordinary code that escapes static analysis        |
| Data language                   | JSON, YAML, or a compact data notation with explicit expression forms and named references                                     | Straightforward serialization and validation versus repetition and awkward abstraction or computation       |
| Functional expression language  | Immutable values, records, lexical bindings, functions, and pattern matching that produce UX definitions                       | Compositional reuse versus evaluation complexity and the need to bound authoring-time computation           |
| Rule or relational language     | Derive affordances from selection, context, capabilities, and declared facts                                                   | Concise contextual logic versus explaining rule interactions, priority, and dependency changes              |
| Reactive constraint language    | Express layout relationships and derived state directly                                                                        | Clear relationships versus cycles, conflicting constraints, update ordering, and hidden propagation         |
| Statechart or temporal language | Concise local interaction lifecycles, parallel activity, cancellation, and event handling                                      | Explicit lifecycle semantics versus verbosity for ordinary controls and state explosion if applied globally |

These avenues are not mutually exclusive. A presentation language may embed a
small expression language and reference statechart definitions. A rule language
may be appropriate for availability while a tree notation describes surfaces.
The investigation should determine whether those combinations remain easier to
read and edit than one more uniform language.

### S-expressions and structured extension

An S-expression design could make syntax trees directly authorable and make
user-defined abstractions resemble built-in forms. A marking-menu form could
expand into the same checked interaction primitive as any other surface syntax.

Investigate lexical scope, hygienic expansion, argument checking, formatting, and
source mapping early. If macros are allowed, the compiled model must retain the
connection from expanded nodes to the invocation and definition. Bound expansion
work and specify which operations may occur during expansion. Arbitrary code that
rewrites the model without traceability would undermine the checking goals.

### JSX-style and other language embedding

JSX-style authoring could combine recognizable UI structure with host-language
bindings. Another variant could use markup as the outer language and embed small
guard, layout, or interaction languages in explicit blocks. Tagged template strings
are a further possible boundary for hosting a DSL inside TypeScript.

The essential question is what each embedded region means. Distinguish expressions
the compiler understands, pure functions evaluated while preparing definitions,
and opaque runtime callbacks. An expression returning a value is not necessarily
statically analyzable merely because it appears inside declarative markup.

Each boundary needs typed inputs and outputs, explicit effect permissions, source
locations, and predictable escaping and formatting. Errors should point into the
embedded source. Avoid a design where authors repeatedly encode one language as
strings inside another or must learn several unrelated scoping conventions.

### Shared semantics and comparable experiments

A common typed intermediate representation would let several syntax prototypes
exercise the same runtime contracts and checks. A useful experiment is to express
the same workflows in a few contrasting candidates: a contextual menu, a
parameterized control family, a cancellable drag, an asynchronous workflow, and a
desktop/smartphone presentation pair. Include revisions to those workflows, not
only initial authoring.

Compare token cost, clarity, reuse, static checkability, diagnostics, formatter
stability, and the size of ordinary edits. Test both human comprehension and LLM
repair after a concrete diagnostic. Do not rank languages solely by punctuation,
line count, or presumed model familiarity.

Separate surface-syntax limitations from semantic limitations. If every prototype
struggles with ownership recovery, the intermediate model may be missing a concept;
changing brackets will not solve it. Conversely, if a sound model requires repetitive
authoring, improve its surface abstractions rather than requiring authors to write
the expanded protocol.

The shared representation is an investigation tool, not a commitment to maintain
many production frontends. Select one primary authoring form once there is evidence.
A serialized interchange form or structural editor may still be useful, but
round-tripping must preserve stable IDs, comments where supported, and source
provenance. The cost of preserving those properties belongs in the comparison.

## Existing foundation and its limits

Pathux's [metadata system](meta_tags.md) provides a carrier for machine-readable
control descriptions. `StdUXMeta` exposes tool identity, datapath, description,
enabled state, refusal, and a reproducible `widgetPath`. Tags support headless
construction, serialization, and live inspection. Automatic tagging currently
covers particular builders; its existence does not establish complete UX coverage.

The richer inspected vocabulary is in the Visualnovel application:

- `apps/desktop/renderer/rules/effects.ts` provides typed builders for effects such
  as opening menus, publishing selection, starting drags, and arranging panes.
- `apps/desktop/src/shared/uxmodel.ts` defines a strict schema for offers, ordered
  effects, menus, shortcuts, and situations.
- `apps/desktop/renderer/rules/model.ts` derives the model by evaluating rule modules
  over situation fixtures.
- The related research and task records describe comparisons with live metadata
  and executed checks of command effects.

These are useful starting points for a command/effect language and a derived UX
model. They do not yet constitute a general authoring language for complete
interaction lifecycles, smartphone presentation, or pointer-ownership recovery.

Application-specific commands and domain rules should remain in the consumer.
Reusable interaction semantics, metadata contracts, compilation interfaces, and
checks are candidates for Pathux. Generalization should follow evidence from ports.

## What an entire UX includes

The DSL would own the decisions that determine interaction:

| Area           | Responsibilities                                                                |
| -------------- | ------------------------------------------------------------------------------- |
| Workspace      | Editor instances, subdivision, docking, navigation, active context, persistence |
| Presentation   | Layout, controls, custom surfaces, hit regions, platform variants               |
| Context        | Selection, focus, target binding, keyboard routing, text-input composition      |
| Affordances    | Commands, parameters, guards, explanations, menus, invocation alternatives      |
| Interaction    | Ownership, gestures, dragging, preview, commitment, cancellation                |
| Work lifecycle | Loading, progress, interruption, asynchronous completion, recovery              |
| Accessibility  | Semantics, focus behavior, alternate invocation and input routes                |

Document algorithms and rendering engines can remain in TypeScript or native code.
Their interaction contracts must still be visible to the system. Embedding an
opaque node editor is a useful migration step, but it does not count as translating
its selection, dragging, menus, navigation, and cancellation.

Coverage must distinguish declared behavior, checked runtime primitives, and opaque
implementations. Otherwise apparent completeness can increase merely by wrapping
unmodeled code.

## Authoring, compilation, and observation

Three representations should remain connected:

| Representation           | Role                                                               |
| ------------------------ | ------------------------------------------------------------------ |
| Authored definitions     | Concise source for presentation, interaction, targets, and effects |
| Compiled behavior model  | Explicit contracts, references, and local interaction lifecycles   |
| Live metadata and traces | Evidence of what the running application presents and executes     |

Situation evaluation can derive concrete affordances from the compiled model.
The LLM edits authored definitions; generated models and live observations provide
feedback. Generated records should not become a second editable source of truth.

Handlers and metadata should be built from the same definitions. Metadata alone
cannot prove that an implementation follows its description, so execution traces
and live comparisons remain necessary.

Local interaction state machines can express arming, dragging, previewing,
commitment, and cancellation. The language also needs composition rules for a drag
opening a popup, a selection changing, asynchronous work completing, or an editor
being destroyed. Enumerating every combined application state would be impractical.

Definitions need stable IDs separate from rendered widget paths and repeated
instance keys. Pathux's existing `widgetPath` incorporates scope and tool identity;
moving a control between scopes can change it. A definition ID lets references,
diagnostics, and revision history follow the affordance through that move.

Compilation should retain source locations and expansion provenance. A diagnostic
about generated behavior must point to the authored construct or inherited policy
that caused it.

## Enforce semantics through runtime capabilities

Some requirements should be guaranteed by construction. A field claiming that an
operation is synchronous cannot prove it if the operation can call arbitrary code.

- Prepared marking-menu primitives accept ready snapshots and cannot wait for data
  during opening.
- Open snapshots keep structure, geometry, labels, enabled states, and target
  identity fixed while allowing immediate candidate feedback.
- Commands invoked from a menu revalidate against the captured target.
- Pointer interactions acquire ownership through a common arbitration interface.
- Speculative execution accepts only operations with supported recovery contracts.

The DSL should expose exceptional ambiguity explicitly while keeping clear ownership
the default. Recovery must track operations caused by the contested pointer
sequence, including follow-on work. It must cancel modal work, settle or cancel
nonmodal work, and revert the losing interaction without undoing unrelated changes.
Irreversible effects must wait for commitment or be excluded from speculation.

The language must not promise selective rollback where runtime dependencies make it
impossible. Serialization, dependency handling, and cancellation-failure behavior
require explicit runtime semantics. The first report discusses these constraints
in more detail.

## Develop the language through faithful ports

Keep the existing Visualnovel implementation runnable as a reference. Port coherent
workflows vertically. A tree workflow includes selection, opening, renaming,
context actions, dragging, focus, and history behavior, not only its visible rows.

For each slice:

1. Establish the existing observable behavior and representative situations.
2. Translate it using the current language.
3. Record missing concepts, awkward constructions, duplication, and opaque escapes.
4. Review and revise the language where the evidence justifies it.
5. Compare old and new implementations under the same scenarios.
6. Revisit earlier slices after revisions to detect regressions and poor abstractions.

Behavioral equivalence should include document results, focus, selection, command
ordering, ownership, undo/redo, persistence, and interruptions. Visual comparisons
cover layout fidelity but cannot substitute for interaction checks. Asynchronous
scenarios need controlled scheduling or explicit comparison of permitted outcomes
so harmless timing differences do not become false regressions.

Existing bugs need explicit disposition. Preserve them for the equivalence baseline
or document an intentional correction separately. Unrecorded fixes would turn an
unchanged port into a gradual redesign.

Each language revision should record the motivating behavior, alternatives,
newly checkable properties, and migration effects. Versioned syntax and mechanical
migrations can reduce repeated manual work. Temporary escape hatches should name
their contracts and limitations and remain visible as incomplete coverage.

## Test generality against independent applications

Sample Blender and VS Code before completing the Visualnovel port. Otherwise the
language may become a serialization of one application's architecture.

| Reference   | Useful stress cases                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Visualnovel | Real domain state, asynchronous work, cancellation, end-to-end migration                        |
| Blender     | Modal transforms, contextual commands, property editing, subdivision, interacting selections    |
| VS Code     | Focus routing, contextual shortcuts, quick input, editor groups, trees, extension contributions |

VS Code already exposes declarative contribution points and context expressions.
Blender explicitly uses a subdivided workspace design. These are useful precedents
to study, without treating either as an existing complete UX DSL.
[VS Code contribution points](https://code.visualstudio.com/api/references/contribution-points),
[VS Code context expressions](https://code.visualstudio.com/api/references/when-clause-contexts),
[Blender design paradigms](https://developer.blender.org/docs/features/interface/human_interface_guidelines/paradigms/)

Choose bounded, demanding workflows with pinned reference versions and explicit
scenario coverage. A recreation using a mock document backend can test interaction
expressiveness; it cannot establish full application fidelity. Report those results
separately from an actual port.

## UX linting needs several kinds of evidence

Smartphone standards should be versioned project policies. Some requirements are
statically decidable; others require rendered inspection, execution, or device
measurement.

| Layer                 | Example checks                                                                    |
| --------------------- | --------------------------------------------------------------------------------- |
| Schema and references | Unknown command, invalid arguments, missing target or menu                        |
| Static behavior       | Gesture-only action, hover-only help, missing cancellation, conflicting ownership |
| Situation evaluation  | No accessible action route, missing refusal explanation, unstable menu slots      |
| Rendered inspection   | Occluded controls, hit-region mismatch, target size below configured policy       |
| Interaction execution | Duplicate commitment, cancellation leaves mutations, target changes silently      |
| Device measurement    | Opening exceeds its latency budget, feedback stalls during movement               |

Checks should report proven failures, warnings, and unverified behavior distinctly.
Finite situations cannot prove correctness for all application states. Coverage
reports should expose untagged controls, unmodeled handlers, and untested lifecycle
transitions.

Runtime diagnostics should include a reproducing event sequence, relevant state,
and definition location. A trace such as touch, drag threshold, ownership loss,
nonmodal completion, rollback gives an author a concrete repair target.

The smartphone policy should cover the requirements in the first report: touch help
without activation, discoverable tap alternatives, prepared immutable marking
menus, captured targets, ownership recovery, and retained editor working state.
Policy checks do not establish comfort or efficiency; those require user testing.

## LLM authoring and revision workflow

Test LLM editing throughout language development. Give the model bounded changes to
already ported workflows, such as adding tap alternatives, changing inspector
presentation, or introducing a marking menu while preserving targets and history.

The authoring loop should retrieve relevant definitions and catalogs, produce a
scoped patch, compile, inspect diagnostics, run affected scenarios, and revise.
The final output should include a preview and semantic diff explaining changed
invocation routes, targets, and behavior. The model should not be able to make a
change pass merely by weakening its policy or deleting the scenario that fails.

UX revisions need atomic application and rollback. Active interactions should keep
their original definition snapshots until they settle. Replacing source definitions
must not alter a menu beneath the user's finger or strand an active ToolOp.

Desktop fidelity and smartphone quality are separate gates. Smartphone variants
can change interaction sequences and presentation while preserving commands,
domain constraints, and intended task outcomes. They should share reusable
definitions without requiring either duplicated whole interfaces or automatic
layout transformations that cannot express the intended design.

## Historical risks to investigate

Earlier model-based UI research explored task/domain models, abstract interfaces,
concrete interfaces, and generated implementations. The W3C task-model effort
remained a Working Group Note after leaving the Recommendation track. That records
unfinished standardization; it does not establish a single explanation for the
difficulties of prior systems.
[W3C model-based UI introduction](https://www.w3.org/TR/mbui-intro/),
[W3C task models](https://www.w3.org/TR/task-models/)

The project should investigate the following failure risks instead of assuming
LLM authoring removes them:

- Sophisticated behavior requires bypassing the language.
- Descriptions and implementations drift into separate sources of truth.
- Simple edits require verbose machinery or many coordinated definitions.
- Generated behavior is difficult to debug back to its source.
- Individually valid interactions compose into invalid behavior.
- The language and adapter maintenance cost exceeds the original UX cost.

LLMs may reduce authoring effort, but concise syntax, well-defined semantics, and
useful diagnostics remain necessary. Claims of improvement over prior approaches
should rest on the port and editing evidence.

## Measurements and success criteria

| Dimension            | Evidence to collect                                                                |
| -------------------- | ---------------------------------------------------------------------------------- |
| Fidelity             | Behavioral and visual mismatches, intentional deviations, interruption failures    |
| Coverage             | Modeled workflows, covered transitions, opaque behavior, missing metadata          |
| Conciseness          | Source and token counts, duplication, patch size, required retrieval context       |
| Expressiveness       | New primitives, escape hatches, app-specific exceptions, successful reuse          |
| Editability          | Locality of changes, review effort, unrelated regressions, migration effort        |
| Debugging            | Time to diagnosis, usefulness of traces, source-provenance accuracy                |
| Runtime              | Opening latency, frame behavior, cancellation latency, memory and preparation cost |
| LLM use              | Total tokens and repair iterations, completion rate, preserved behavior            |
| Maintenance          | Language and adapter upkeep compared with equivalent original-code changes         |
| Smartphone usability | Task completion, errors, discoverability, gesture learning, one-handed use         |

Use comparable workflows and record versions, devices, scenarios, and coverage
limits. Raw line reduction is insufficient: hiding work in opaque primitives can
make source shorter while reducing inspectability. Conversely, an expanded compiled
model is acceptable when it gives concise source precise, checkable semantics.

The strongest evidence would be a faithful Visualnovel UX port, demanding independent
Blender and VS Code workflows, and repeated human and LLM edits that remain concise,
local, understandable, and verifiably correct. Smartphone adaptations would then
test whether the same foundations support materially different interaction design
without losing the application's capabilities.
