import { type CustomResult, type Model, nodeId, type Rule } from "./model";
import { eq, type Term } from "./predicate";
import { type TraceEvent } from "./trace";

// Review rules that name nothing of one app: the ones an app lists in its rule set when it wants the
// checks paint's UX review found worth making. Each takes an `id`, so an app that has recorded
// views or waivers under another id keeps it. They are opt-in; houseReviewRules lists the lot

type CustomRule = Extract<Rule, { kind: "custom" }>;

/** The text a control showed, as the adapter's side tables hold it. */
export interface ControlTextLike {
  readonly label?: string;
  readonly tooltip?: string;
  readonly hotkey?: string;
}

/** The text each control showed, by node id. */
export type ControlTexts = Readonly<Record<string, ControlTextLike>>;

/** The id a rule takes, if the app chose one. */
export interface RuleIdOption {
  /** The rule's id; `house.<name>` if omitted. */
  readonly id?: string;
}

/** The term that holds the reason a command was refused, which the rules about refusals read. */
export interface RefusalOption extends RuleIdOption {
  /** The path of the term that holds the latest refusal's text, and is empty when there is none. */
  readonly refusal: string;
}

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

/** In each scope, controls that run different commands show different labels, and different tooltips. */
export function distinctNames(text: ControlTexts, options: RuleIdOption = {}): CustomRule {
  return {
    kind : "custom",
    id   : options.id ?? "house.distinct-names",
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
 * Every hotkey text is written in the style most of them use. Either style passes when it is used
 * throughout; a text that joins its parts both ways never does.
 */
export function hotkeyText(text: ControlTexts, options: RuleIdOption = {}): CustomRule {
  return {
    kind : "custom",
    id   : options.id ?? "house.hotkey-text",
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

/** A control that does what a hotkey does names that hotkey in its tooltip. */
export function tooltipNamesHotkey(text: ControlTexts, options: RuleIdOption = {}): CustomRule {
  return {
    kind : "custom",
    id   : options.id ?? "house.tooltip-names-hotkey",
    why  : "A tooltip is where a user learns the key for what they just clicked.",
    text: "A control whose command, or the value it sets, has a hotkey names the hotkey in its tooltip",
    reads: {},
    check: (model) =>
      Object.entries(text).flatMap((entry): CustomResult[] => {
        const [id, shown] = entry;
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

/** Every reason the app shows for a refusal is a sentence that ends with a period. */
export function refusalText(model: Model, options: RefusalOption): CustomRule {
  const refusal = termOf(model, options.refusal);
  return {
    kind                : "custom",
    id                  : options.id ?? "house.refusal-text",
    why                 : "Reasons punctuated two ways read as written by two hands.",
    text                : `Every value ${options.refusal} takes ends with a period`,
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

/** A command that runs clears the refusal the status line shows. */
export function refusalClears(model: Model, options: RefusalOption): Rule {
  return {
    kind   : "trace",
    id     : options.id ?? "house.refusal-clears",
    why: "A refusal left in the status line after a command runs describes a state that has gone. The rule chose that a command that runs clears it; a refusal tied to the moment it happened, which the review also allows, would still fail it.",
    at     : { ran: true },
    ensures: eq(termOf(model, options.refusal), ""),
  };
}

/** What `quietPress` takes: the refusal term, and the prefix of its two ids. */
export interface QuietPressOption {
  readonly refusal: string;
  /** The ids are `<prefix>.quiet-press.start` and `<prefix>.quiet-press.away`; `house` if omitted. */
  readonly prefix?: string;
}

/**
 * The library's `trace.quiet-press`, narrowed. A press that leaves its machine in the start state,
 * refused or done at once, changes nothing but the refusal it shows. A press that starts a gesture
 * may change what its command declares, since the machine's restoring row can call the gesture off
 * and `trace.restoring-rows` holds that row to putting everything back.
 */
export function quietPress(model: Model, options: QuietPressOption): Rule[] {
  const prefix = options.prefix ?? "house";
  return [
    {
      kind : "trace",
      id   : `${prefix}.quiet-press.start`,
      why: "A press that starts nothing has nothing to call off, so it may only show why it was refused.",
      at   : { step: { on: "press", to: "start" } },
      keeps: { all: true, except: [termOf(model, options.refusal)] },
    },
    {
      kind : "trace",
      id   : `${prefix}.quiet-press.away`,
      why: "A press that starts a gesture may change what its command declares, and Escape takes it back.",
      at   : { step: { on: "press", to: "away" } },
      keeps: { all: true, exceptWrites: true },
    },
  ];
}

const UNPREVENTED = /saw the key and did not prevent it/;

/** A key that some keymap of the app binds is used or prevented wherever it lands. */
export function boundKeysHeld(model: Model, options: RuleIdOption = {}): CustomRule {
  const bound = new Set(
    model.routes.flatMap((r) =>
      r.via === "hotkey" && r.chord !== undefined ? [r.chord.toLowerCase()] : []
    )
  );
  return {
    kind                : "custom",
    id                  : options.id ?? "house.bound-keys-held",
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

/** A command that takes away the user's work can be undone. */
export function removalsUndoable(
  commands: readonly string[],
  options: RuleIdOption = {}
): CustomRule {
  return {
    kind : "custom",
    id   : options.id ?? "house.removals-undoable",
    why: "Work taken away by one click, with no undo and no question, is lost to a slip. The rule chose undo as the fix, so a question before the removal, which the review also allows, would still fail it.",
    text : `Each of ${commands.join(", ")} can be undone`,
    reads: {},
    check: (model) =>
      commands.map((id) => ({
        ok     : model.commands.get(id)?.undoable === true,
        subject: id,
        message:
          model.commands.get(id) === undefined
            ? "the model has no such command"
            : `undoable is ${String(model.commands.get(id)?.undoable)}`,
      })),
  };
}

/** What `houseReviewRules` needs, and the parts that are left out without it. */
export interface HouseReviewOptions {
  /** The text each control showed; the rules about names, hotkeys and tooltips need it. */
  readonly text?: ControlTexts;
  /** The commands that take away the user's work. */
  readonly removals?: readonly string[];
  /** The refusal term's path; the rules about refusals are left out without it. */
  readonly refusal?: string;
}

/** The review rules above that the options leave an app able to run, for it to list in its set. */
export function houseReviewRules(model: Model, options: HouseReviewOptions = {}): Rule[] {
  const { text, removals, refusal } = options;
  const refuses = refusal !== undefined && model.terms.has(refusal);
  return [
    ...(text === undefined
      ? []
      : [distinctNames(text), hotkeyText(text), tooltipNamesHotkey(text)]),
    boundKeysHeld(model),
    ...(removals === undefined ? [] : [removalsUndoable(removals)]),
    ...(refuses
      ? [
          refusalText(model, { refusal }),
          refusalClears(model, { refusal }),
          ...quietPress(model, { refusal }),
        ]
      : []),
  ];
}
