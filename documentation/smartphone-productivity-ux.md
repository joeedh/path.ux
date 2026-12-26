# Smartphone productivity interactions in Pathux

This report records the discussion of smartphone equivalents for Pathux's desktop
productivity interfaces. It covers command discovery, help, accelerated command
invocation, editor organization, and pointer ownership. Tablets are outside its
scope. This is a design report, not an implementation plan; no implementation or
device testing was performed for it.

The companion report, [A concise language for authoring complete UX](ux-authoring-language.md),
explores how metadata, a behavior DSL, and UX checks could support faithful application
ports and LLM-authored smartphone adaptations.

## Preserve the purposes of the desktop interface

Pathux supports dockable, subdividing, tabbed editors. Desktop productivity apps
combine that workspace with tooltips, menus, context menus, and keyboard hotkeys.
These mechanisms let users discover available commands, understand their effects,
and learn faster ways to invoke familiar operations. Menus and tooltips that show
hotkeys connect discovery to repeated use.

A smartphone interface needs to preserve those functions despite limited screen
space, finger occlusion, the absence of ordinary hover, and the lack of a physical
keyboard. Each desktop mechanism may require several phone mechanisms.

| Desktop mechanism | Purpose                                       | Proposed smartphone equivalent                                                                                |
| ----------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Tooltip           | Explain a control without executing it        | Visible labels and the existing tooltip help picker, repaired for touch                                       |
| Menu              | Expose the command vocabulary                 | Categorized command sheet with search and favorites                                                           |
| Context menu      | Expose actions for a target                   | Selection-aware action bar and a complete contextual sheet                                                    |
| Hotkey            | Accelerate familiar operations                | Stable thumb controls, marking gestures, repeat action, and presets                                           |
| Shortcut hints    | Teach accelerators during normal use          | Visible gesture choices whose selection movements rehearse the shortcuts                                      |
| Docked panes      | Keep editors, tools, and references available | Persistent editor state, quick switching, temporary inspectors, and explicit comparison or transfer workflows |

## Help and command discovery

Pathux already has a tooltip help picker. Its touch input is currently broken,
according to the discussion. Repairing that mechanism would preserve an existing
way to inspect controls without executing them; a separate replacement help mode
is unnecessary.

Common controls should expose their names in normal use. The picker can provide
longer descriptions, explain why commands are unavailable, and reveal faster
invocation methods. For a marking-menu command, the picker could highlight the
route from the menu handle. Inspecting the handle could explain all its routes.

Selecting a paragraph, shape, chart, or cell range should make relevant actions
visible. A small action bar can expose common commands, while a More control opens
the complete contextual set. Keep the target identifiable while the sheet is open.
Long press can provide an additional entrance, but commands need a discoverable
tap-based route too. Apple's context-menu guidance describes the same underlying
purpose: exposing functionality related to an item without permanently occupying
the interface. [Apple context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus)

Search helps users find occasional commands. Pinning lets them promote a discovered
command into a stable position for repeated use. Batch operations, saved presets,
and repeat-last-action can reduce effort beyond improving invocation speed alone.

## Gestures must explain themselves

The discussion rejected hidden mobile gestures as a satisfactory default.
Improving gestures requires visible choices before commitment and continuous
feedback about what a movement means. A marking menu could combine that feedback
with an accelerator that users learn through ordinary selection.

Marking menus extend pie menus by allowing experienced users to make the selection
stroke without waiting for the menu. The original research explicitly connects
visible selection to learning the corresponding movement. Its experiments used
mouse, trackball, and stylus; it does not establish the performance of this proposed
smartphone design. [Kurtenbach, Sellen, and Buxton](https://www.microsoft.com/en-us/research/wp-content/uploads/2016/08/marking-menus-93.pdf)

The proposed interaction is:

1. Touch a visible command handle. Show labeled directions and a neutral region
   immediately.
2. Move toward a choice. Highlight the candidate and display its description where
   the finger does not obscure it.
3. Pause or change direction. Update the candidate without executing the command.
4. Release over a candidate to commit. Return to the neutral region and release to
   cancel.

A tap should leave the menu open for ordinary tap selection. Maintaining contact
or learning a gesture should not be required to use its commands. Familiar users
can move quickly while the visual guide remains available if they hesitate.

Broad directional regions and resistance to accidental switching at boundaries
are worth testing. Four directions are a proposed starting point, not an
established limit. An upward-opening fan may fit a lower-screen handle better than
a full circle. Direction assignments must remain predictable. Availability changes
must not shift other commands into new positions.

## Marking menus need a prepared, frozen interaction

Opening latency would weaken the connection between touching a handle and seeing
the available movements. A marking menu should therefore accept prepared data and
perform only bounded synchronous work when opening. No asynchronous dependency may
delay its appearance.

Resolve labels, descriptions, icons, ordering, and enabled states before the menu
can be invoked. Asset loading, lazy imports, and asynchronous availability queries
belong outside the opening path. Changes while the menu is closed can prepare its
next snapshot. The behavior when no prepared snapshot exists remains a design
decision; opening should never silently wait for one.

Once open, freeze the menu's structure, geometry, labels, enabled states, and target
identity for the interaction. Highlighting and movement feedback remain dynamic.
The displayed menu must not move a choice or change its meaning under the finger.

Canvas2D prerendering is a candidate implementation. It could move text measurement
and most drawing work out of the opening path. Prepared DOM is another possibility.
Neither rendering technology alone guarantees responsiveness; the opening path and
actual phone behavior need measurement. A canvas presentation also needs accessible
controls and a tap-based representation backed by the same command snapshot.

Previewing a document effect is optional. Candidate highlighting and descriptions
must remain immediate even when computing the effect would be expensive. Selection
feedback must be distinguishable from an actual preview of the document result.

Freezing the menu does not freeze the document. On commitment, revalidate that the
command still applies to its original target. If it no longer does, cancel with an
explanation. A menu opened for one selection must not silently act on another.
This revalidation is an execution concern and must not delay opening or rearrange
the menu.

## Pointer ownership should normally be clear

The preferred design gives each pointer sequence a clear owner. A gesture beginning
on a designated handle belongs to that handle; ordinary document interactions keep
their editing and scrolling behavior. An interaction that has claimed ownership
should not routinely be stolen later.

Where intent can be resolved before execution, separate pressed feedback from
activation. A button can show that it is armed on pointer down and execute only
after the touch is classified as a tap. Movement that selects a gesture can disarm
the button before it pushes a ToolOp. Controls requiring immediate dragging need an
explicit ownership policy.

Deferred activation is useful prevention, but it does not cover every ambiguity.
The framework must also recover correctly when ownership becomes clear only after
an interaction has begun executing commands. Such cases are expected to be rare,
but incomplete recovery can produce especially frustrating UX bugs.

## Exceptional ambiguity requires command recovery

If a gesture must be allowed to begin over a button or another control that pushes
a ToolOp, late recognition may require retracting operations already started by the
losing interaction. The intended invariant is that losing pointer ownership leaves
no committed effects from that interaction.

This requires more than clearing pressed state or undoing the last command. A
nonmodal ToolOp may still be running, a modal ToolOp may own pointer capture, and
one operation may have initiated more operations. Unrelated work may also have
occurred since pointer down.

An explicit speculative transaction is a proposed framework mechanism. It would
associate the contested pointer sequence with its operations and any causally
related follow-on work. Recovery would need to:

1. Stop the losing interaction from scheduling further operations.
2. Cancel its modal operations and restore their provisional state.
3. Cooperatively cancel, or wait for, its in-flight nonmodal operations.
4. Revert completed document changes belonging to that interaction in the required
   dependency order.
5. Release pointer capture and transient UI state, and settle the interaction once.

The boundary must follow causality rather than a position in the undo stack.
Undoing everything after pointer down could undo unrelated commands. Conversely,
tracking only the first ToolOp could miss work it launches later. If unrelated
operations depend on speculative changes, selective rollback may be insufficient;
the framework needs an explicit serialization or dependency policy.

Undo cannot reliably retract external effects such as sending data or completing a
save. Operations with such effects must defer them until ownership is committed,
or be excluded from speculative execution. Existing undo support alone does not
establish that a ToolOp is safe to execute speculatively.

Waiting for nonmodal work can delay recovery. The design still needs to define when
the winning interaction may begin changing the document, how cancellation failures
are handled, and how history and redo behave after rollback. These are exceptional
recovery semantics, not a reason to make ambiguous ownership the normal input model.

## Editor organization on a phone

Docking supports navigation, comparison, monitoring, and transfer. Simply replacing
every pane with a full-screen destination would preserve only part of that utility.

- Retain each editor's selection, scroll position, zoom, and unfinished input when
  switching. Provide quick return to the previous editor.
- Present short property interactions in an inspector sheet that leaves enough
  content visible to judge changes. Use full screen when the form or keyboard needs
  the space.
- Support reference excerpts or a temporary peek at another editor when users need
  to consult information while working.
- Provide explicit copy, move, or use-selected-item workflows for transfers that
  would otherwise require dragging between panes.
- Provide dedicated comparison views where simultaneous inspection is necessary.
  Rapid switching cannot replace every simultaneous view.

These are proposed adaptations. They require testing against actual office tasks,
including keyboard-visible layouts and one-handed operation.

## Implications for Pathux

Desktop and smartphone presentations should share command identity, descriptions,
applicability, target context, and undo behavior. A command can then appear in a
desktop menu, contextual phone sheet, pinned control, or marking menu without
acquiring different execution semantics.

The main constraints established in the discussion are immediate prepared
marking-menu opening, a frozen open-menu snapshot, and clear pointer ownership as
the default. Canvas2D rendering, the exact gesture geometry, and the proposed
transaction mechanism remain implementation choices to investigate. The existing
help picker needs touch repair. Exceptional ownership loss needs framework-level
recovery rather than separate partial fixes in individual widgets.
