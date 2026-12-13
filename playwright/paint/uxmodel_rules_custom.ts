import { nodeId, type CustomResult, type Model, type Rule } from "../../scripts/uxmodel/model";
import { type Term } from "../../scripts/uxmodel/predicate";
import { type TraceEvent } from "../../scripts/uxmodel/trace";
import { changedPaths } from "../../scripts/uxmodel/trace_values";
import { type ControlText } from "../../scripts/uxadapter/side";

// The paint app's rules written as code, for what the rule kinds cannot say. Each names the
// finding of the UX review (documentation/plans/2026-12-04-paint-app-ux-review.md) it states

type CustomRule = Extract<Rule, { kind: "custom" }>;

/** The text each control showed, by node id, as the adapter's side tables hold it. */
export type ControlTexts = Readonly<Record<string, ControlText>>;

const firstLine = (text: string) => text.split("\n")[0].trim();
const list = (items: Iterable<string>) => [...new Set(items)].sort().join(", ");

/** A term of the model by its path, which a rule fails to build without. */
export function termOf(model: Model, path: string): Term {
  const term = model.terms.get(path);
  if (term === undefined) {
    throw new Error(`the model has no term ${path}`);
  }
  return term;
}

/**
 * U3, U4: in one scope, controls that run different commands show different labels, and
 * different tooltips.
 */
export function distinctNames(text: ControlTexts): CustomRule {
  return {
    kind : "custom",
    id   : "paint.distinct-names",
    why: "Two controls side by side that read alike and do different things cannot be told apart.",
    text : "In each scope, controls that run different commands differ in label and in tooltip",
    reads: {},
    check: (model) => {
      const out: CustomResult[] = [];
      for (const field of ["label", "tooltip"] as const) {
        const shown = new Map<string, Map<string, string>>();
        for (const node of model.nodes.values()) {
          const value = text[nodeId(node)]?.[field];
          if (node.command === undefined || value === undefined || firstLine(value) === "") {
            continue;
          }
          const key = `${node.scope} ${field} "${firstLine(value)}"`;
          shown.set(key, (shown.get(key) ?? new Map()).set(nodeId(node), node.command));
        }
        for (const [key, nodes] of shown) {
          const commands = new Set(nodes.values());
          out.push({
            ok     : commands.size === 1,
            subject: key,
            message:
              commands.size === 1
                ? `shown by ${list(nodes.keys())}, which run one command`
                : `shown by ${list(nodes.keys())}, which run ${list(commands)}`,
          });
        }
      }
      return out;
    },
  };
}

// the two parts of a hotkey text's style: the joins between modifiers and key, and the key's name
const JOINED = "joins";
const NAMED = "names";
const BOTH = "joins its parts both ways";

/** How a hotkey text is written, by part of its style; a part the text does not show is absent. */
function hotkeyStyle(shown: string): Map<string, string> {
  const joins = new Set((shown.match(/\s*\+\s*/g) ?? []).map((j) => (j === "+" ? '"+"' : '" + "')));
  const key = shown.split(/\s*\+\s*/).at(-1) ?? "";
  const code = /^(Key|Digit)\w$/.test(key);
  const style = new Map([[NAMED, code ? "names the key by its code" : "names the key as printed"]]);
  if (joins.size > 0) {
    style.set(JOINED, joins.size > 1 ? BOTH : `joins its parts with ${[...joins][0]}`);
  }
  return style;
}

/**
 * U4, U5: every hotkey text is written in the style most of them use. Either style passes when it
 * is used throughout; a text that joins its parts both ways never does.
 */
export function hotkeyText(text: ControlTexts): CustomRule {
  return {
    kind : "custom",
    id   : "paint.hotkey-text",
    why  : "A key shown two ways, or by an internal name, reads as two different keys.",
    text : "Every hotkey text joins its parts and names its key the way the others do",
    reads: {},
    check: () => {
      const shown = Object.entries(text).flatMap(([id, t]) =>
        t.hotkey === undefined ? [] : [{ id, hotkey: t.hotkey, style: hotkeyStyle(t.hotkey) }]
      );
      // the style of each part that most texts use, the first in order where two tie
      const usual = new Map<string, string>();
      for (const part of [JOINED, NAMED]) {
        const counts = new Map<string, number>();
        for (const { style } of shown) {
          const value = style.get(part);
          if (value !== undefined && value !== BOTH) {
            counts.set(value, (counts.get(value) ?? 0) + 1);
          }
        }
        const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        if (top !== undefined) {
          usual.set(part, top[0]);
        }
      }
      return shown.map(({ id, hotkey, style }): CustomResult => {
        const odd = [...style].filter(([part, value]) => usual.get(part) !== value);
        return {
          ok     : odd.length === 0,
          subject: id,
          message:
            odd.length === 0
              ? `shows "${hotkey}" in the usual style`
              : `shows "${hotkey}": ${odd.map(([part, value]) => `it ${value}, and the usual style ${usual.get(part) ?? `has no one way for its ${part}`}`).join("; ")}`,
        };
      });
    },
  };
}

// a tooltip's words, with the spaces around a + taken out so that a chord is one word
const words = (tooltip: string) =>
  new Set(
    tooltip
      .toLowerCase()
      .replace(/\s*\+\s*/g, "+")
      .split(/[^a-z0-9+=[\]-]+/)
  );

/**
 * The commands a control does what of: its own command, or, for a control that sets a term to
 * one value, the commands that write the term and carry the value as an argument.
 */
function commandsOf(model: Model, id: string): string[] {
  const node = model.nodes.get(id);
  if (node?.command !== undefined) {
    return [node.command];
  }
  const value = /\[([A-Z_]+)\]$/.exec(node?.key ?? "")?.[1];
  const writes = new Set(node?.writes ?? []);
  return value === undefined || writes.size === 0
    ? []
    : [...model.commands.values()]
        .filter((c) => c.id.includes(`'${value}'`) && c.writes?.some((t) => writes.has(t)))
        .map((c) => c.id);
}

/** U7: a control that does what a hotkey does names that hotkey in its tooltip. */
export function tooltipNamesHotkey(text: ControlTexts): CustomRule {
  return {
    kind : "custom",
    id   : "paint.tooltip-names-hotkey",
    why  : "A tooltip is where a user learns the key for what they just clicked.",
    text: "A control whose command, or the value it sets, has a hotkey names the hotkey in its tooltip",
    reads: {},
    check: (model) =>
      Object.entries(text).flatMap(([id, shown]): CustomResult[] => {
        const commands = new Set(commandsOf(model, id));
        const chords = model.routes
          .filter((r) => r.via === "hotkey" && commands.has(r.command) && r.chord !== undefined)
          .map((r) => r.chord!.toLowerCase());
        if (shown.tooltip === undefined || chords.length === 0) {
          return [];
        }
        const said = words(shown.tooltip);
        return [
          {
            ok     : chords.some((chord) => said.has(chord)),
            subject: id,
            message: `the tooltip "${firstLine(shown.tooltip)}" and the hotkeys ${list(chords)}`,
          },
        ];
      }),
  };
}

/** The settled inputs of a trace, with their place in it. */
const settled = (trace: readonly TraceEvent[] | undefined) =>
  (trace ?? []).flatMap((event, i) => (event.settled === false ? [] : [{ event, i }]));

/** U14: every reason the status line gives is a sentence that ends with a period. */
export function refusalText(model: Model): CustomRule {
  const refusal = termOf(model, "lastRefusal");
  return {
    kind                : "custom",
    id                  : "paint.refusal-text",
    why                 : "Reasons punctuated two ways read as written by two hands.",
    text                : "Every value lastRefusal takes ends with a period",
    reads               : { terms: [refusal] },
    accountsForUnsettled: true,
    check: (_model, { trace }) => {
      const seen = new Set(settled(trace).map(({ event }) => event.after.values.get(refusal)));
      return [...seen].flatMap((value): CustomResult[] =>
        typeof value !== "string" || value === ""
          ? []
          : [
              {
                ok     : value.endsWith("."),
                subject: `"${value}"`,
                message: "a reason shown",
                tier   : "trace",
              },
            ]
      );
    },
  };
}

// undo and redo move along the stack, and a stroke's pixels and a shape's place are no terms, so
// the model cannot see what these change
const UNSEEN = /^(app\.undo|app\.redo|paint\.stroke|shape\.translate)/;

const STACK = ["toolstack.cur", "toolstack.length", "toolstack.canUndo", "toolstack.canRedo"];

/** How many undo steps an input left, read from the toolstack's position. */
function rise(event: TraceEvent, cur: Term): number {
  return Math.max(0, Number(event.after.values.get(cur)) - Number(event.before.values.get(cur)));
}

/** U24: a command that leaves an undo step changes more than the selection. */
export function selectionSteps(model: Model): CustomRule {
  const always = new Set([
    "doc.selection",
    "doc.activeShape",
    "doc.activeLayer",
    "activeLayer.selectionAtTop",
    "activeLayer.selectionAtBottom",
  ]);
  const layer = [...model.terms.keys()].filter((path) => path.startsWith("activeLayer."));
  const selection = new Set([...always, ...layer]);
  const kept = new Set([...STACK, "lastRefusal"]);
  const cur = termOf(model, "toolstack.cur");
  return {
    kind                : "custom",
    id                  : "paint.selection-steps",
    why                 : "Undo steps that only move the selection bury the last real edit.",
    text: "An input that leaves an undo step changes some state besides the selection",
    reads               : { terms: [...selection, ...kept].map((path) => termOf(model, path)) },
    accountsForUnsettled: true,
    check: (_model, { trace }) =>
      settled(trace).flatMap(({ event, i }): CustomResult[] => {
        if (rise(event, cur) === 0 || UNSEEN.test(event.command ?? "")) {
          return [];
        }
        const moved = changedPaths(event.before, event.after).filter((path) => !kept.has(path));
        // a step that changed no state the model holds, such as a stroke, is not judged
        if (moved.length === 0) {
          return [];
        }
        // the active layer's own state is selection only where the active layer changed, since
        // locking or hiding it is an edit that changes nothing else
        const switched = moved.includes("doc.activeLayer");
        const selected = (path: string) =>
          always.has(path) || (switched && path.startsWith("activeLayer."));
        return [
          {
            ok     : moved.some((t) => !selected(t)),
            subject: `input ${i} (${event.input})`,
            message: `${event.command ?? "an edit that names no command"} left an undo step and changed ${list(moved)}`,
            tier   : "trace",
          },
        ];
      }),
  };
}

/** The keys that end a typed value in a field: Escape drops it, and the others commit it. */
const END_KEYS = new Set(["key Return", "key Enter", "key Escape", "key Tab", "key shift+Tab"]);

/** The path a tool started outside every input was written through, as the recorder names it. */
const ROUTE = /by widget (\S+)$/;

/** The key inputs typed into one field, and the undo steps placed on them. */
interface TypedRun {
  readonly field: string;
  readonly first: number;
  steps: number;
  ended: boolean;
  /** An input whose step may be this typing's, but which the trace does not say. */
  unsure?: number;
}

/**
 * Whose step an input left: a field's typing, someone else's (`null`), or unknown (`undefined`).
 * A path the recorder names decides first; then the field a key is typed into; then the input.
 */
function stepOwner(event: TraceEvent, from: string | undefined, to: string | undefined) {
  const route = ROUTE.exec(event.takenBy)?.[1].replace(/\[\d+\]/g, "[n]");
  if (route !== undefined) {
    return { field: `prop:${route}`, byPath: true };
  }
  if (event.input.startsWith("edit ")) {
    // a press that takes the focus into a field's text box writes nothing itself, so its step is
    // the commit of the field it took the focus from; a press that leaves the focus is a drag
    const pressed = event.input.slice("edit ".length);
    return to === pressed && from !== undefined && from !== pressed
      ? { field: from, byPath: false }
      : null;
  }
  if (event.command !== undefined) {
    // a command's step is its own unless a blur that may commit a field shares the input; a key
    // typed into a field is the field's, and one with no field focused is the command's
    if (!event.input.startsWith("key ")) {
      return from !== undefined && to !== from ? undefined : null;
    }
    if (from === undefined) {
      return null;
    }
  }
  return from === undefined ? undefined : { field: from, byPath: false };
}

/** U25: typing one value into a field leaves at most one undo step. */
export function typedValueSteps(model: Model): CustomRule {
  const cur = termOf(model, "toolstack.cur");
  return {
    kind                : "custom",
    id                  : "paint.typed-value-steps",
    why: "A value typed and committed once is one change, and undo should take it back at once.",
    text: "The keys typed into one field, up to the key or the blur that ends them, leave at most one undo step, wherever the recorder puts the steps",
    reads               : { terms: [cur] },
    accountsForUnsettled: true,
    check: (_model, { trace }) => {
      const runs: TypedRun[] = [];
      const last = new Map<string, TypedRun>();
      // the runs the last blur ended, which a step no input names may still belong to until the
      // next key, pointer or edit input; a late commit is a tool its widget's path names
      let blurred: TypedRun[] = [];
      // every input is read, settled or not: a field that writes each key leaves its steps in
      // inputs still waiting on their tools
      const events = trace ?? [];
      events.forEach((event, i) => {
        const from = event.before.focus;
        const to = event.after.focus;
        if (!event.input.startsWith("other ")) {
          blurred = [];
        }
        if (
          event.input.startsWith("key ") &&
          from !== undefined &&
          last.get(from)?.ended !== false
        ) {
          const run: TypedRun = { field: from, first: i, steps: 0, ended: false };
          runs.push(run);
          last.set(from, run);
          blurred = [];
        }
        const steps = rise(event, cur);
        const owner = steps === 0 ? null : stepOwner(event, from, to);
        if (owner === undefined) {
          for (const run of [...blurred, ...(from === undefined ? [] : [last.get(from)])]) {
            if (run !== undefined) {
              run.unsure ??= i;
            }
          }
        } else if (owner !== null) {
          const run = owner.byPath
            ? [...last.values()].find((r) => r.field.endsWith(owner.field))
            : last.get(owner.field);
          if (run !== undefined && (owner.byPath || !run.ended)) {
            run.steps += steps;
          }
        }
        const left = from === undefined ? undefined : last.get(from);
        if (left !== undefined && !left.ended && to !== from) {
          left.ended = true;
          blurred = END_KEYS.has(event.input) ? [] : [left];
        }
      });
      return runs.map((run) => ({
        ok       : run.steps <= 1,
        undecided: run.steps <= 1 && run.unsure !== undefined,
        subject  : `${run.field} from input ${run.first}`,
        message:
          run.unsure === undefined
            ? `typing one value left ${run.steps} undo steps`
            : `typing one value left ${run.steps} undo steps the trace places, and input ${run.unsure} (${events[run.unsure].input}) left one it does not place`,
        tier     : "trace",
      }));
    },
  };
}

/** The brush's own settings in Properties: its name, type, sizes, colour and falloff. */
const BRUSH_FIELDS = ["name", "type", "radius", "spacing", "strength", "colorText", "falloffText"];

// the input the recorder gives an undo or a redo that started outside every input's dispatch
const UNDO_OR_REDO = "other tool an undo or redo";

/**
 * U27, restated for F19: a change of the brush's settings leaves an undo step exactly when "Undo
 * brush changes" was on. An edit is an input with the inputs after it on the same control and the
 * tools that ran outside any input, and it is judged by the state it changed, so an edit that
 * commits on a later input than its press is judged where it commits. Edits that fold into one
 * step (as they did before J85 and J86 were fixed, and do where an app sets
 * `UIBase.mergeConsecutiveEdits`) read as one edit with one step, so the rule cannot see a fold.
 * A step counts the steps the memory limit dropped, so a step taken past it is not read as none.
 * A step that changes no setting is outside it, such as the one opening the colour picker leaves
 * (J91). A change in the gap between inputs, or in a run that ends in such a tool, is undecided.
 */
export function brushSettingsUndoAlike(model: Model): CustomRule {
  const cur = termOf(model, "toolstack.cur");
  const dropped = termOf(model, "toolstack.dropped");
  const on = termOf(model, "settings.brushUndo");
  const active = termOf(model, "tools.activeBrush");
  const fields = BRUSH_FIELDS.map((field) => termOf(model, `tools.brush.${field}`));
  const label = (term: Term) => term.path.slice("tools.brush.".length);
  return {
    kind                : "custom",
    id                  : "paint.brush-settings-undo-alike",
    why: "Settings side by side that undo differently leave the user unsure what Ctrl+Z will take back.",
    text: "A change of the brush's settings leaves an undo step exactly when Undo brush changes is on",
    reads               : { terms: [cur, dropped, on, active, ...fields] },
    accountsForUnsettled: true,
    check: (_model, { trace }) => {
      const events = trace ?? [];
      const out: CustomResult[] = [];
      // a change between two inputs belongs to no input, so whether it left a step is not known
      for (let n = 1; n < events.length; n++) {
        const was = events[n - 1].after.values;
        const is = events[n].before.values;
        const moved = fields.filter((term) => was.get(term) !== is.get(term));
        if (moved.length > 0) {
          out.push({
            ok       : true,
            undecided: true,
            subject  : `before input ${n} (${events[n].input})`,
            message: `${moved.map(label).join(", ")} changed in the gap before this input, outside any input`,
            tier     : "trace",
          });
        }
      }
      for (let i = 0; i < events.length; i++) {
        let end = i;
        const next = (n: number) => events[n + 1]?.input ?? "";
        const goesOn = (input: string) =>
          input === events[i].input || (input.startsWith("other tool ") && input !== UNDO_OR_REDO);
        while (goesOn(next(end))) {
          end++;
        }
        const span = events.slice(i, end + 1);
        const first = events[i];
        const subject = `input ${i} (${first.input})`;
        i = end;
        // an undo, a redo, another brush chosen or another command changes the settings for
        // reasons of its own
        const otherCommand = span.some(
          (e) =>
            e.input === UNDO_OR_REDO ||
            (e.command !== undefined && !e.command.startsWith("brush.step_radius("))
        );
        if (otherCommand) {
          continue;
        }
        const before = first.before.values;
        const after = events[end].after.values;
        const changed = fields.filter((term) => before.get(term) !== after.get(term));
        if (changed.length === 0) {
          continue;
        }
        const named = changed.map(label).join(", ");
        if (before.get(active) !== after.get(active)) {
          out.push({
            ok       : true,
            undecided: true,
            subject,
            message: `${named} changed as another brush was chosen, so the change may be the choice's`,
            tier   : "trace",
          });
          continue;
        }
        // the states inside a held press are not read, only the one before it and the last one
        if (events[end].settled === false) {
          out.push({
            ok       : true,
            undecided: true,
            subject,
            message: `${named} changed at an input that had not settled`,
            tier   : "trace",
          });
          continue;
        }
        // a tool started outside any input may push its step after the span is recorded
        if (events[end].input.startsWith("other tool ")) {
          out.push({
            ok       : true,
            undecided: true,
            subject,
            message: `${named} changed in a run that ends in ${events[end].input}, which can leave its step after the state was read`,
            tier   : "trace",
          });
          continue;
        }
        // a step pushed past the memory limit drops an old one and leaves cur where it was
        const at = (values: typeof before) => {
          const c = values.get(cur);
          const d = values.get(dropped) ?? 0;
          return typeof c === "number" && typeof d === "number" ? c + d : undefined;
        };
        const from = at(before);
        const to = at(after);
        if (from === undefined || to === undefined) {
          out.push({
            ok       : true,
            undecided: true,
            subject,
            message: `${named} changed, and the trace holds no toolstack.cur to compare`,
            tier   : "trace",
          });
          continue;
        }
        const wanted = before.get(on) === true;
        const stepped = to > from;
        out.push({
          ok: stepped === wanted,
          subject,
          message: `${named} changed with Undo brush changes ${wanted ? "on" : "off"}, and ${stepped ? `${to - from} undo step${to - from === 1 ? " was" : "s were"} left` : "no undo step was left"}`,
          tier   : "trace",
        });
      }
      return out;
    },
  };
}

// the commands that take away what the user made; New is left to paint.new-keeps-unsaved-work
// (U38), because the review's remedy for it is a question before discarding, not an undo step
const REMOVALS = [
  "layer.delete()",
  "layer.clear()",
  "shape.delete()",
  "shape.cut()",
  "brush.delete()",
];

/** U28: a command that takes away the user's work can be undone. */
export const removalsUndoable: CustomRule = {
  kind : "custom",
  id   : "paint.removals-undoable",
  why: "Work taken away by one click, with no undo and no question, is lost to a slip. The rule chose undo as the fix, so a question before the removal, which the review also allows, would still fail it.",
  text : `Each of ${REMOVALS.join(", ")} can be undone`,
  reads: {},
  check: (model) =>
    REMOVALS.map((id) => ({
      ok     : model.commands.get(id)?.undoable === true,
      subject: id,
      message:
        model.commands.get(id) === undefined
          ? "the model has no such command"
          : `undoable is ${String(model.commands.get(id)?.undoable)}`,
    })),
};

/** The brush's settings that New should carry over from the selected brush. */
const BRUSH_SETTINGS = ["type", "radius", "spacing", "strength"].map((s) => `tools.brush.${s}`);

/** U46: New in the brush list makes a new brush active, and gives it the active brush's settings. */
export function newBrushCopiesActive(model: Model): CustomRule {
  const terms = ["tools.activeBrush", ...BRUSH_SETTINGS].map((path) => termOf(model, path));
  return {
    kind                : "custom",
    id                  : "paint.new-brush-copies-the-active",
    why: "A new brush made from the selected one is a variant; a default brush has to be rebuilt by hand.",
    text: "brush.add() makes a new brush active with the settings of the brush active before it",
    reads               : { terms },
    accountsForUnsettled: true,
    check: (_model, { trace }) =>
      settled(trace).flatMap(({ event, i }): CustomResult[] => {
        if (event.command !== "brush.add()" || !event.ran) {
          return [];
        }
        const moved = changedPaths(event.before, event.after);
        const lost = BRUSH_SETTINGS.filter((path) => moved.includes(path));
        // a New that leaves the old brush active would carry its settings trivially
        const made = moved.includes("tools.activeBrush");
        return [
          {
            ok     : made && lost.length === 0,
            subject: `input ${i} (${event.input})`,
            message: !made
              ? "the new brush was not made active"
              : lost.length > 0
                ? `${list(lost)} changed`
                : "the new brush has the active brush's settings",
            tier   : "trace",
          },
        ];
      }),
  };
}

// the recorder's wording for a key a handler saw and let through to the browser
const UNPREVENTED = /saw the key and did not prevent it/;

/** U10: a key that some keymap of the app binds is used or prevented wherever it lands. */
export function boundKeysHeld(model: Model): CustomRule {
  const bound = new Set(
    model.routes.flatMap((r) =>
      r.via === "hotkey" && r.chord !== undefined ? [r.chord.toLowerCase()] : []
    )
  );
  return {
    kind                : "custom",
    id                  : "paint.bound-keys-held",
    why: "A key the app binds that is let through may do the browser's thing instead, as Ctrl+D opens the bookmark dialog. The rule rests on the recorder's wording of a taker, \"saw the key and did not prevent it\".",
    text                : "A key that some keymap binds is never let through to the browser",
    reads               : {},
    accountsForUnsettled: true,
    check: (_model, { trace }) =>
      (trace ?? []).flatMap((event): CustomResult[] => {
        const chord = /^key (.+)$/.exec(event.input)?.[1].toLowerCase();
        return chord === undefined || !bound.has(chord)
          ? []
          : [
              {
                ok     : !UNPREVENTED.test(event.takenBy),
                subject: `key ${chord}`,
                message: `taken by ${event.takenBy}`,
                tier   : "trace",
              },
            ];
      }),
  };
}

const COLOR = "paint_properties/prop:tools.brushes[n].color";

/** U32: the brush's Color control is not shown for a blur brush, which paints no colour. */
export function blurHidesColor(model: Model): CustomRule {
  const type = termOf(model, "tools.brush.type");
  return {
    kind : "custom",
    id   : "paint.blur-hides-color",
    why  : "A Color control on a brush that paints no colour offers a change that does nothing.",
    text : `${COLOR} is absent while tools.brush.type is BLUR`,
    reads: { terms: [type] },
    check: (_model, { snapshot }) => {
      const shown = snapshot?.nodes.get(COLOR)?.present;
      return snapshot?.values.get(type) !== "BLUR" || shown === undefined
        ? []
        : [
            {
              ok     : !shown,
              subject: COLOR,
              message: shown ? "shown for a blur brush" : "hidden for a blur brush",
              tier   : "snapshot",
            },
          ];
    },
  };
}

/**
 * A rule that needs state the app does not hold yet. It reports the missing state on every run,
 * by throwing, until the app adds the state and the rule set builds the rule itself.
 */
export function missingState(id: string, why: string, path: string, wanted: string): CustomRule {
  return {
    kind: "custom",
    id,
    why,
    text : wanted,
    reads: {},
    check: () => {
      throw new Error(`the app holds no ${path}, so "${wanted}" cannot be checked`);
    },
  };
}
