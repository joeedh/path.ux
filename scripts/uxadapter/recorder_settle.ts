import { type Model } from "../uxmodel/model";
import { type Waiting } from "../uxmodel/trace_settle";
import { type OpenTool, type SettleState } from "../path-controller/toolsys/activity";
import { commandId } from "./commands";
import { type AdapterContext } from "./read_app";

/** The screen's update passes ended when a change first read as settled, and one in progress. */
export interface PassMark {
  readonly ended: number;
  readonly running: boolean;
}

/**
 * A change not yet drawn, which the next input inherits: it is drawn two whole update passes
 * after `mark`, or, with no mark, after the next input's own first settled read.
 */
export interface Undrawn {
  readonly mark?: PassMark;
}

/** Counts the screen's update passes, which run from a timer and rebuild what a change showed. */
export class UpdatePasses {
  private ended = 0;
  private gen: object | undefined;

  constructor(private readonly ctx: AdapterContext) {}

  /** Reads the screen's pass in progress, counting the passes that ended since the last read. */
  watch(): PassMark {
    const gen = (this.ctx.screen as { _update_gen?: object })._update_gen;
    if (gen !== this.gen) {
      if (this.gen !== undefined) {
        this.ended++;
      }
      this.gen = gen;
    }
    return { ended: this.ended, running: gen !== undefined };
  }

  /** Whether two whole passes have begun and ended since `mark`. */
  waited(mark: PassMark | undefined): boolean {
    return mark !== undefined && this.ended - mark.ended - (mark.running ? 1 : 0) >= 2;
  }
}

/** What an input's state after waits on, and whether it waits on the update passes. */
export interface WaitFacts {
  readonly model: Model;
  readonly state: SettleState;
  /** Tools of other inputs that ran on under this one, and have since ended or come to wait. */
  readonly progressed: readonly OpenTool[];
  /** The input's own tools that have not finished, as they were written. */
  readonly unfinished: readonly (string | undefined)[];
  readonly holding: boolean;
  readonly passesOwed: boolean;
}

/** Names what an input that has not settled waits on, in the trace's spelling. */
export function waitingOn(facts: WaitFacts): Waiting[] {
  const { model, state } = facts;
  const out: Waiting[] = [];
  let named = 0;
  const waitOn = (written: string | undefined, stage: string) => {
    const id = written === undefined ? undefined : commandId(written);
    if (id !== undefined && model.commands.has(id)) {
      const kind = stage === "canRun" ? "answer" : "tool";
      if (!out.some((w) => (w.kind === "answer" || w.kind === "tool") && w.command === id)) {
        out.push({ kind, command: id });
      }
      named += stage === "canRun" ? 1 : 0;
    } else {
      // the trace names a waited tool by its command, and this tool is none of the model's
      const name = `the tool ${written ?? "of an undo or redo"}, which the model does not declare`;
      if (!out.some((w) => w.kind === "timer" && w.name === name)) {
        out.push({ kind: "timer", name });
      }
    }
  };
  const running = state.tools.filter((tool) => !tool.awaitsInput);
  // a tool of another input that ran on under this one is waited on, though it now waits itself
  for (const tool of [...running, ...facts.progressed]) {
    waitOn(tool.start.command ?? tool.start.toolpath, tool.stage);
  }
  // the input's own tools that have not ended, which a stopped tracker no longer lists
  for (const written of facts.unfinished) {
    waitOn(written, "running");
  }
  if (state.canRun > named) {
    out.push({
      kind: "timer",
      name: `${state.canRun - named} canRun answers of tools the library does not name`,
    });
  }
  if (running.length === 0 && state.locks > 0) {
    out.push({ kind: "timer", name: "the toolstack's lock" });
  }
  if (state.handlers > 0) {
    out.push({ kind: "timer", name: `${state.handlers} modal event handlers still running` });
  }
  if (state.paths.flushScheduled || state.paths.dirty.length > 0) {
    out.push({ kind: "flush" });
  }
  if (state.paths.debounced.length > 0) {
    out.push({ kind: "timer", name: `the debounce of ${state.paths.debounced.join(", ")}` });
  }
  if (facts.holding) {
    out.push({ kind: "timer", name: "the release of the press, still held" });
  }
  if (state.idle && facts.passesOwed) {
    out.push({ kind: "timer", name: "the screen's update pass" });
  }
  return out;
}
