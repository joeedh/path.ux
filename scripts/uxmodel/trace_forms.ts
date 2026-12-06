import { type Finding } from "./check_frame";
import { normalizeChord } from "./keys";
import { familyMember, type Model } from "./model";
import { type TraceEvent } from "./trace";

// the spellings of a traced input's taker and of the input itself, and the forms in which a
// recorder that cannot know everything says what it does not know

/**
 * The spellings of `takenBy`. Each but `nothing` and `focus` is a word, one space, and the text
 * after it:
 *
 * - `nothing`: no part of the dispatch took the input.
 * - `focus`: a press moved the focus into a text field.
 * - `field <node>`, `control <node>`, `opener <node>`: a text field, a control, or the control
 *   that opens a popup, each a node the model declares.
 * - `keymap <id>`, `machine <id>`: a keymap or a machine the model declares.
 * - `raw <where>`: code the model cannot read took it.
 * - `unknown <reason>`: the trace does not know what took it, and says why. Every check that
 *   reads the taker is unverified with the reason; every other check still applies.
 *
 * A spelling outside these, one with stray spaces, or one naming what the model does not have is
 * a problem of the trace: the JSON form refuses it, and a trace held in memory gets one
 * unverified `well-formed` result, and no check reads the taker of that input.
 */
const TAKER_WORDS = ["field", "control", "opener", "keymap", "machine", "raw", "unknown"];

/** What is wrong with a `takenBy`, or undefined for a spelling the language has. */
export function takerProblem(model: Model, takenBy: string): string | undefined {
  if (takenBy === "nothing" || takenBy === "focus") {
    return undefined;
  }
  const space = takenBy.indexOf(" ");
  const word = space < 0 ? takenBy : takenBy.slice(0, space);
  const named = space < 0 ? "" : takenBy.slice(space + 1);
  const spelled = JSON.stringify(takenBy);
  if (!TAKER_WORDS.includes(word)) {
    return `spells the taker ${spelled}, which is none of nothing, focus, or ${TAKER_WORDS.join(", ")} followed by what it names`;
  }
  if (named.trim() === "") {
    return `spells the taker ${spelled}, and ${word} has to be followed by ${word === "unknown" ? "the reason" : "what it names"}`;
  }
  if (named !== named.trim()) {
    return `spells the taker ${spelled}, with space around what it names`;
  }
  const declared =
    word === "keymap"
      ? model.keymaps.has(named)
      : word === "machine"
        ? model.machines.has(named)
        : word === "raw" || word === "unknown"
          ? true
          : model.nodes.has(named) ||
            model.families.some((family) => familyMember(family, named) !== undefined);
  return declared
    ? undefined
    : `spells the taker ${spelled}, and the model declares no ${word === "keymap" || word === "machine" ? word : "node"} ${named}`;
}

/**
 * Why the trace does not say what took an input, or undefined where it names the taker or spells
 * it wrongly, which `traceFormFindings` reports.
 */
export function unknownTaker(event: TraceEvent): string | undefined {
  return event.takenBy.startsWith("unknown ") && event.takenBy.length > "unknown ".length
    ? `the trace does not say what took it: ${event.takenBy.slice("unknown ".length)}`
    : undefined;
}

const MODIFIERS = ["control", "shift", "alt", "meta"];

/**
 * Whether a key input's chord is a modifier alone, as `ctrl+Control` or `shift+Shift`: the
 * browser reporting a modifier going down. Unless a keymap of the model binds that chord, the
 * language says nothing of what takes one, so its dispatch is not compared. Every other check
 * reads it as it reads any key.
 */
export function bareModifier(model: Model, chord: string): boolean {
  const key = chord.split("+").at(-1)!.toLowerCase();
  return (
    MODIFIERS.includes(key) &&
    ![...model.keymaps.values()].some((keymap) =>
      keymap.bindings.some((binding) => normalizeChord(binding.chord) === chord)
    )
  );
}

/**
 * One unverified `well-formed` result for each input whose taker is spelled wrongly, and one
 * unverified `conformance.takers` result that counts the inputs whose taker is unknown, so that a
 * trace that says `unknown` everywhere is not quiet.
 */
export function traceFormFindings(model: Model, trace: readonly TraceEvent[]): Finding[] {
  const out = trace.flatMap((event, i): Finding[] => {
    const problem = takerProblem(model, event.takenBy);
    return problem === undefined
      ? []
      : [
          {
            rule   : "well-formed",
            status : "unverified",
            tier   : "trace",
            subject: `input ${i} (${event.input})`,
            message: `the trace ${problem}, so what reads the taker was not checked at this input`,
          },
        ];
  });
  const unknown = trace.flatMap((event, i) =>
    unknownTaker(event) === undefined ? [] : [`input ${i} (${event.input})`]
  );
  if (unknown.length > 0) {
    out.push({
      rule   : "conformance.takers",
      status : "unverified",
      tier   : "trace",
      subject: "trace",
      message: `${unknown.length} of ${trace.length} input(s) do not say what took them, the first ${unknown[0]}, so what reads the taker was not checked there`,
    });
  }
  return out;
}

/** Whether a taker is spelled as the language has it and names what the model declares. */
export function wellTaken(model: Model, event: TraceEvent): boolean {
  return takerProblem(model, event.takenBy) === undefined;
}
