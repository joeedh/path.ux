// The rule language and the declarations beside a model's controls, split out of model.ts
import { type Model, type Snapshot, type Via } from "./model";
import { type Pred, type Term } from "./predicate";
import { type TraceEvent } from "./trace";
import { type Kind } from "./types";

export type CommandSelector =
  { readonly ids: readonly string[] } | { readonly all: true; readonly except?: readonly string[] };

/** Picks the steps of pointer machines that an event pattern speaks about. */
export interface StepPattern {
  /** The machine's id. A rule checked for each machine leaves it out. */
  readonly machine?: string;
  /** The event name, such as `press`. */
  readonly on?: string;
  /** True picks the rows marked as restoring. */
  readonly restores?: boolean;
  /** Whether the step starts at the machine's start state or away from it. */
  readonly from?: "start" | "away";
  /** Whether the step ends at the machine's start state or away from it. */
  readonly to?: "start" | "away";
}

/**
 * Picks recorded inputs. Every part that is present has to match. `before` and `after` are
 * tested on the state on either side of the input, so a change of state is the pair of them.
 */
export interface EventPattern {
  readonly step?: StepPattern;
  /**
   * The command the input reached, whether it ran or refused. A rule checked for each command
   * leaves it out.
   */
  readonly command?: string;
  /** False picks the inputs on which no command ran, whatever took them. */
  readonly ran?: boolean;
  /**
   * Picks the inputs the trace says should change nothing: one whose command refused it, whatever
   * taker the record names, and one nothing took. An input an unknown taker took with no command
   * matches unknowably.
   */
  readonly refusedOrUntaken?: true;
  /**
   * Picks the inputs whose taker declares it writes one of these terms. With a command, that is
   * what `keeps.exceptWrites` leaves out: the command's writes and its row handler's. A refused
   * command matches too, since it reached a command that may write the term, and a cleared mark
   * only says less. With no command, it is what the control, field or machine row that took the
   * input declares. An input matches unknowably where the writes are not known: a command or
   * handler that declares none, a control or a field that is one of a family or declares no
   * writes, a keymap's handler, an unnamed row, a raw taker or an unknown one.
   */
  readonly writes?: readonly Term[];
  readonly before?: Pred;
  readonly after?: Pred;
}

/** The state a trace rule asks to keep its value. */
export type TermSelector =
  | { readonly terms: readonly Term[] }
  | {
      readonly all: true;
      /**
       * Leaves out what the command of the input and its row's handler declare they write, or,
       * with no command, what took the input declares it writes. Where those writes are not known,
       * a change at the input is left undecided. Where what took it runs nothing of the app's,
       * such as focus, an opener or a machine row with no handler, nothing is left out.
       */
      readonly exceptWrites?: boolean;
      /** Leaves out state defined by a predicate over other state. */
      readonly exceptDerived?: boolean;
      /**
       * Leaves out these terms, and the terms derived from them, as the model's
       * `refusalWrites` are left out at a refused input. A term of an instanced scope is left out
       * in the input's own instance only: another instance's copy of it is still kept, and an
       * input that names no instance leaves out no copy.
       */
      readonly except?: readonly Term[];
    };

/** An earlier point in a trace that a later input is compared with. */
export interface TraceMark {
  /** The latest input that matches sets the mark. */
  readonly event: EventPattern;
  /**
   * Which side of that input the values are taken from. A mark taken before an input serves
   * that input as well, and a mark taken after one serves only later inputs.
   */
  readonly state: "before" | "after";
  /** An input that matches clears the mark, after it has been compared. */
  readonly until?: EventPattern;
}

/** A lint rule, held as data so that a rule set can be printed, compared and transformed. */
export type Rule =
  | {
      readonly kind: "route";
      readonly id: string;
      readonly why: string;
      readonly commands: CommandSelector;
      readonly anyOf: readonly Via[];
      /** Counts only routes a user can take from this scope. Absent counts every route. */
      readonly scope?: string;
      /**
       * Counts only routes that work in every valid state where this holds. Absent, a route
       * counts when it works in some valid state, as a key binding with a condition does.
       */
      readonly when?: Pred;
    }
  | {
      readonly kind: "enabled";
      readonly id: string;
      readonly why: string;
      readonly command: string;
      readonly when: Pred;
      /** True requires the command to be enabled while `when` holds; false forbids it. */
      readonly expect: boolean;
    }
  | { readonly kind: "invariant"; readonly id: string; readonly why: string; readonly holds: Pred }
  | { readonly kind: "unique-keys"; readonly id: string; readonly why: string }
  | { readonly kind: "no-dead-bindings"; readonly id: string; readonly why: string }
  | {
      readonly kind: "consistent-chords";
      readonly id: string;
      readonly why: string;
      readonly protocol: string;
      readonly action: string;
    }
  | { readonly kind: "valid-state"; readonly id: string; readonly why: string }
  | { readonly kind: "machines-sound"; readonly id: string; readonly why: string }
  | { readonly kind: "surfaces-declared"; readonly id: string; readonly why: string }
  | { readonly kind: "controls-follow-commands"; readonly id: string; readonly why: string }
  | { readonly kind: "quiet-press"; readonly id: string; readonly why: string }
  | {
      readonly kind: "press-covered";
      readonly id: string;
      readonly why: string;
      /** The presses the rule speaks about, as a predicate over the event's facts. */
      readonly within: Pred;
    }
  | { readonly kind: "no-borrowed-keys"; readonly id: string; readonly why: string }
  | {
      /** Every editor that claims the protocol offers the action by at least one common route. */
      readonly kind: "consistent-via";
      readonly id: string;
      readonly why: string;
      readonly protocol: string;
      readonly action: string;
    }
  | { readonly kind: "min-target"; readonly id: string; readonly why: string; readonly min: number }
  | {
      readonly kind: "max-controls";
      readonly id: string;
      readonly why: string;
      /** The role counted, such as `tool-button`. */
      readonly role: string;
      readonly max: number;
    }
  | {
      /**
       * At every recorded input that matches `at`, the state in `keeps` has the value it had
       * before that input, or at the mark when `since` names one, and `ensures` holds in the
       * state after it. An input with no mark set is not compared. A rule states at least one
       * of `keeps` and `ensures`.
       */
      readonly kind: "trace";
      readonly id: string;
      readonly why: string;
      /** Checks the rule once for each machine, or once for each command that declares writes. */
      readonly each?: "machine" | "command";
      readonly at: EventPattern;
      readonly keeps?: TermSelector;
      readonly since?: TraceMark;
      /** Read over the state after the input, and over the facts of the input. */
      readonly ensures?: Pred;
    }
  | {
      /**
       * A check written as code, for what the other kinds cannot say. It cannot be transformed.
       * A check that throws gives one unverified finding with the error's text.
       */
      readonly kind: "custom";
      readonly id: string;
      readonly why: string;
      /** The rule in words, for the text form. */
      readonly text: string;
      /**
       * The terms and kinds the check names in code. On a model read from JSON a custom rule
       * without them decides nothing, since it may name one the reader rebuilt. On any model, a
       * lookup of evidence or of a binding by a second object at a path the model, the evidence
       * or `reads` already hold leaves the rule unverified. A kind or a term the check compares with `===` itself is taken on faith.
       */
      readonly reads?: CustomReads;
      /**
       * True when the check reads each traced input's `settled` mark itself, and does not judge a
       * state that had not settled. Run on a trace with an unsettled input, a rule without it has
       * its violated and observed results made unverified; a proof is left as it is.
       */
      readonly accountsForUnsettled?: boolean;
      readonly check: (model: Model, evidence: CustomEvidence) => readonly CustomResult[];
    };

/** What a custom rule's code names, which the checker compares with the model's own objects. */
export interface CustomReads {
  readonly terms?: readonly Term[];
  readonly kinds?: readonly Kind[];
}

/** The evidence a check was run with, which a custom rule may read. */
export interface CustomEvidence {
  readonly snapshot?: Snapshot;
  readonly trace?: readonly TraceEvent[];
}

/**
 * One result of a custom rule. A result read from the model alone proves or refutes, and one
 * read from a snapshot or a trace is observed or refutes.
 */
export interface CustomResult {
  readonly ok: boolean;
  /** The rule could not tell from its evidence; the finding is unverified, whatever `ok` says. */
  readonly undecided?: boolean;
  readonly subject: string;
  readonly message: string;
  /** The evidence the result was read from. Absent means the model alone. */
  readonly tier?: "static" | "snapshot" | "trace";
}

/** An exemption from one rule for one subject, with the reason the application gives. */
export interface Waiver {
  readonly rule: string;
  /** The subject of the finding to waive, such as a command id. */
  readonly subject: string;
  readonly why: string;
  /**
   * The profiles the reason was judged for. Absent means the profile of the rule set the
   * application wrote it against, and a rule set moved to another profile does not carry it.
   * An empty list means the reason was judged for no profile, so the waiver excuses nothing.
   */
  readonly profiles?: readonly string[];
}

/** A boolean state whose value is a closed predicate over other state. */
export interface Definition {
  readonly term: Term;
  readonly is: Pred;
}

/** Reads one piece of live state for a snapshot. */
export interface Binding {
  readonly term: Term;
  readonly read: () => unknown;
  /** False when nothing signals a change, so that a consumer has to poll. */
  readonly watched: boolean;
}

/** The fallbacks the global key handler runs after an editor's own chain. */
export interface KeyFallbacks {
  /** The id of the keymap tried after every editor chain. */
  readonly screenKeymap?: string;
  /** True when a key that nothing matched is offered to every other editor's chain. */
  readonly otherEditors: boolean;
}
