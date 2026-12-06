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

/**
 * Names an input's taker in a sentence where it is the subject: its spelling, or for an unknown
 * taker words that say the trace does not know it, with the reason.
 */
export function takerPhrase(takenBy: string): string {
  return takenBy.startsWith("unknown ")
    ? `a taker the trace does not name (${takenBy.slice("unknown ".length)})`
    : takenBy;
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
 * One unverified `well-formed` result for each input or taker spelled wrongly, and one
 * unverified `conformance.takers` result that counts the inputs whose taker is unknown, so that a
 * trace that says `unknown` everywhere is not quiet.
 */
export function traceFormFindings(model: Model, trace: readonly TraceEvent[]): Finding[] {
  const out = trace.flatMap((event, i): Finding[] => {
    const problem =
      inputProblem(event.input) ??
      gestureStepProblem(event.input, event.step) ??
      takerProblem(model, event.takenBy);
    return problem === undefined
      ? []
      : [
          {
            rule   : "well-formed",
            status : "unverified",
            tier   : "trace",
            subject: `input ${i} (${event.input})`,
            message: `the trace ${problem}, so what reads the input or its taker was not checked at this input`,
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

/**
 * Whether an input is one the language has no word for, spelled `other <event> <detail>`: a
 * `keyup`, a tool a timer or code outside any dispatch started, a programmatic event. It is a
 * record like any other, with its states, its command and whether it settled, so a change across
 * it is not a change outside any input. Nothing about dispatch is read of it. The checks that
 * still apply:
 *
 * - a command it names is held to its `writes` and, through the answers its states record, to
 *   its `requires`;
 * - every invariant and definition is tested on its states, and so is declared presence;
 * - watchers of a watched term it changed are to be told, and an opaque answer that flips is to
 *   follow its reads;
 * - a machine step it names is checked as any step is, and a trace rule's pattern on states,
 *   commands or steps matches it as any input.
 *
 * Unverified, with the input named: a change it made with no command, since no declaration of
 * the model could have covered it, and a pattern on whether it ran, when it names no command.
 * A host cannot hide a violation of a declared command or invariant by calling an input `other`,
 * since none of the checks of those reads the input's spelling.
 *
 * `other` may not name an event the language has an input for, so a key cannot be respelled to
 * escape the key order: `keydown` and `keypress` (a key), `click`, `input`, `beforeinput` and
 * `change` (an edit), `pointerdown`, `pointermove`, `pointerup`, `pointercancel` and `wheel`, and
 * their mouse and touch forms. Its words are separated by one space, so a tab cannot hide the
 * event either. Such an input is a problem of the trace, as a wrongly spelled taker is.
 */
export function otherInput(event: TraceEvent): boolean {
  return /^other\s/.test(event.input);
}

const LANGUAGE_EVENTS = [
  "keydown",
  "keypress",
  "click",
  "input",
  "beforeinput",
  "change",
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "wheel",
  "mousedown",
  "mousemove",
  "mouseup",
  "touchstart",
  "touchmove",
  "touchend",
  "touchcancel",
];

/** What is wrong with an input's spelling, of the forms the checks read; undefined for none. */
export function inputProblem(input: string): string | undefined {
  if (!/^other(\s|$)/.test(input)) {
    return undefined;
  }
  const spelled = JSON.stringify(input);
  const [, event, ...detail] = input.trim().split(/\s+/);
  if (event === undefined || detail.length === 0) {
    return `spells the input ${spelled}, and other has to be followed by the event and what it was about`;
  }
  if (LANGUAGE_EVENTS.includes(event.toLowerCase())) {
    return `spells the input ${spelled}, and ${event} is an event the language has an input for`;
  }
  return input === ["other", event, ...detail].join(" ")
    ? undefined
    : `spells the input ${spelled}, and the words of an input are separated by one space`;
}

/**
 * Says what is wrong with an `other gesture <machine> <row>` record, which a host writes for a
 * machine step that happened apart from any input: it carries the step, and the step names the
 * same machine and row. The row's own event is not the record's input and is not compared with it.
 */
export function gestureStepProblem(
  input: string,
  step: { readonly machine?: unknown; readonly row?: unknown } | undefined
): string | undefined {
  if (!input.startsWith("other gesture ")) {
    return undefined;
  }
  const [machine, row, ...rest] = input.slice("other gesture ".length).split(" ");
  const spelled = JSON.stringify(input);
  if (row === undefined || rest.length > 0 || !/^\d+$/.test(row)) {
    return `spells the input ${spelled}, and a gesture record names a machine and a row number`;
  }
  if (step === undefined) {
    return `spells the input ${spelled}, and the record carries no step`;
  }
  return step.machine === machine && step.row === Number(row)
    ? undefined
    : `spells the input ${spelled}, and its step is row ${String(step.row)} of ${String(step.machine)}`;
}

/**
 * The tool an input started that had not ended when its state was recorded, or undefined. Such
 * an input is recorded with `ran: false`, no refusal, `settled: false` and the tool in
 * `waitingOn`, and its `ran` is not an outcome: the tool neither refused nor finished. Only the
 * input's own command counts: an input that names none, or another tool in `waitingOn`, leaves
 * the input's own outcome read as recorded.
 */
export function toolStillRunning(event: TraceEvent): string | undefined {
  const own = event.command;
  if (event.ran || event.refusal !== undefined || event.settled !== false || own === undefined) {
    return undefined;
  }
  return event.waitingOn?.some((waiting) => waiting.kind === "tool" && waiting.command === own)
    ? own
    : undefined;
}

/**
 * Why a trace leaves an input's outcome unread, so that its `ran` says neither that it ran nor
 * that it did not, nor that it refused; undefined where `ran` is read as recorded. That holds of
 * an input whose tool was still running, and of an `other` input that names no command, which
 * ran nothing the model knows of.
 */
export function outcomeUnread(event: TraceEvent): string | undefined {
  const tool = toolStillRunning(event);
  if (tool !== undefined) {
    return `the tool ${tool} was still running when the input was recorded`;
  }
  return otherInput(event) && event.command === undefined
    ? `${event.input} is an input the language has no word for, and names no command`
    : undefined;
}
