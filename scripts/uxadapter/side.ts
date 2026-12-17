import { type Model, type RouteDef } from "../uxmodel/model";
import { type ChromeCount, type CommandFacts, type Provenance, type ToolSort } from "./types";

/** What a control showed a person, kept beside the model, which has no field for most of it. */
export interface ControlText {
  readonly label?: string;
  readonly tooltip?: string;
  readonly hotkey?: string;
}

/** How a bound control's write reaches the app. */
export interface WriteMode {
  /** True when the write runs a tool and leaves an undo step. */
  readonly undoable: boolean;
  /** The tool the write runs, when it runs one. */
  readonly runs?: string;
  /** The source that decides it. */
  readonly decidedBy: string;
}

/** The facts the model has no place for, keyed so a later step can join them to it. */
export interface SideTables {
  readonly states: string[];
  /** Label, tooltip and hotkey text, by node id. */
  readonly text: Record<string, ControlText>;
  /** The element tag of each control, by node id. */
  readonly tags: Record<string, string>;
  /**
   * The states each control was built in, drawn in, and present in (drawn, or on a page of a
   * tab container that was not open), with how many areas drew it in each state.
   */
  readonly presence: Record<
    string,
    { builtIn: string[]; shownIn: string[]; presentIn: string[]; drawn: Record<string, number> }
  >;
  /** The keymaps each scope's editor returned in each state, in order. */
  readonly chainsByState: Record<string, Record<string, string[]>>;
  /** The caller's invariants, which the model also holds as guarantees. */
  readonly invariants: { id: string; text: string; why: string }[];
  /** Data API paths left out of the model's terms, with their value in each state. */
  readonly notModelled: { path: string; why: string; values: Record<string, unknown> }[];
  /** Terms that constrain each other in a way the predicate language cannot write. */
  readonly untoldTies: { terms: string[]; why: string }[];
  /** Tools declared to finish later whose exec is not an async function, by class path. */
  readonly finishesLater: Record<string, string>;
  /** Values the caller read in each state for the side tables, by state. */
  readonly stateExtras: Record<string, Record<string, unknown>>;
  /** The area ids each control was seen in, so instances can be told apart later. */
  readonly areaIds: Record<string, number[]>;
  /** Every datapath a bound control was seen bound to, by node id. */
  readonly boundPaths: Record<string, string[]>;
  /** How each bound control's write reaches the app, by node id. */
  readonly writeMode: Record<string, WriteMode>;
  /** Terms whose property is read-only; a control bound to one only shows it. */
  readonly readOnlyTerms: string[];
  /** Terms read through a selecting term, as the caller declared them. */
  readonly views: { through?: string; terms: string[]; note: string }[];
  /** The states each scope's `getKeyMaps()` returned a keymap in, by keymap id and scope. */
  readonly keymapPresence: Record<string, Record<string, string[]>>;
  readonly commandFacts: Record<string, CommandFacts>;
  /** Why no closed precondition is written for each opaque command, by command id. */
  readonly opaque: Record<string, string>;
  /** The protocol claims the caller declared, with the reason for each. */
  readonly claims: { protocol: string; scope: string; as?: string; why: string }[];
  /** Protocols not claimed, with the reason for each. */
  readonly notClaimed: { protocol: string; why: string }[];
  /** Invariants a file the app loads can break, by invariant id, with the file that breaks it. */
  readonly brokenByLoading: Record<string, string>;
  /** Registered tools that no route the adapter read names, each with the caller's sort. */
  readonly unrouted: { tool: string; sort?: ToolSort; why?: string }[];
  /** The input of each family's command that names the member, by family. */
  readonly familyCommands: Record<string, { command: string; memberArg: string }>;
  /** Conditions on a family's press the model cannot hold yet, by family. */
  readonly requiresLater: Record<string, string>;
  /** Controls the language cannot describe, kept out of the model. */
  readonly undescribed: { control: string; selector: string; why: string }[];
  /**
   * Drawn chrome the adapter does not describe, by scope and state; the screen's borders are
   * under the scope `screen`. Each sort is listed in `undescribed` with the reason.
   */
  readonly chrome: Record<string, Record<string, ChromeCount>>;
  readonly provenance: Record<string, Provenance>;
  /** State under a list member, which the model cannot hold until keyed state exists. */
  readonly keyedTerms: { path: string; type?: string; none?: number; why?: string }[];
  /** For each enum term, the number the app holds for each name. */
  readonly enumValues: Record<string, Record<string, number>>;
  /** Facts the language could not hold, each with an example from the app. */
  readonly unfit: { fact: string; example: string; why: string }[];
  /**
   * Menu entries, machines' gestures and other things the adapter could not read without running
   * code.
   */
  readonly unreadable: { where: string; why: string }[];
  /** What the adapter found wrong or incomplete, apart from the model's own problems. */
  readonly issues: string[];
  /** How many things of each sort the caller wrote by hand. */
  readonly declared: Record<string, number>;
  /** How many elements each family's or undescribed control's selector matched, by state. */
  readonly familyMatches: Record<string, Record<string, number>>;
}

export function record(side: SideTables, key: string, source: Provenance["from"], where: string) {
  side.provenance[key] = { from: source, where };
}

function routeKey(route: RouteDef): string {
  return `route:${route.command} ${route.via} ${route.node ?? `${route.scope} ${route.chord ?? ""}`}`;
}

export function addRoute(model: Model, side: SideTables, route: RouteDef, source: Provenance) {
  model.addRoute(route);
  side.provenance[routeKey(route)] = source;
}
