import { type Finding } from "./check";
import { handlerWritesId } from "./check_frame";
import { unsureWrites } from "./instances";
import { summarize, tally, type Tally } from "./trace_parts";
import { fault, noInstance, notCompared, type TraceInput, type TraceRun } from "./trace_run";
import { rowHandler } from "./trace_writes";

/** What the handler check says of one input, for the checks that rest on it. */
export interface HandlerRead {
  /** The handler of the row the input fired. */
  readonly own: ReturnType<typeof rowHandler>;
  /** Whether the input leaves the handler's declaration in doubt, so that it answers nothing. */
  readonly doubted: boolean;
  /** What the handler changed outside its writes, which this check reports. */
  readonly stray: readonly string[];
}

/** Holds each handler that declares its writes to them, where no command shares the input. */
export class HandlerWrites {
  /** One tally for each handler, keyed by the claim's id. */
  private readonly _handlers = new Map<
    string,
    { readonly subject: string; readonly tally: Tally }
  >();

  constructor(private readonly _run: TraceRun) {}

  read(input: TraceInput): HandlerRead {
    const { at, event, changed, missing, open } = input;
    const { model, derived } = this._run;
    const own = rowHandler(model, event);
    if (own?.writes === undefined) {
      return { own, doubted: false, stray: [] };
    }
    const id = handlerWritesId(own.machine, own.name);
    const entry = this._handlers.get(id) ?? {
      subject: `the handler ${own.name} of ${own.machine}`,
      tally  : tally(),
    };
    this._handlers.set(id, entry);

    const command = event.command === undefined ? undefined : model.commands.get(event.command);
    const declared = [...own.writes, ...(command?.writes ?? [])];
    const allowed = new Set(declared.map((term) => term.path));
    const unsure = unsureWrites(event, declared);
    const outside = (paths: readonly string[]) =>
      paths.filter((path) => !allowed.has(path) && !derived.has(path));
    const stray = outside(changed).filter((path) => !unsure.has(path));
    const untold = outside(changed).filter((path) => unsure.has(path));
    const unseen = outside(missing);

    if (stray.length > 0 && event.command === undefined) {
      fault(
        entry.tally,
        `${at}: ${entry.subject} changed ${stray.join(", ")}, which it does not declare`,
        open
      );
    } else if (stray.length > 0) {
      // a command that declares writes carries the violation, which names this handler's
      // declaration too
      const why =
        command?.writes === undefined
          ? `and ${event.command} declares no writes`
          : `which is reported against ${event.command}`;
      entry.tally.doubts.push(
        `${at}: ${stray.join(", ")} changed, ${why}, so the change is not attributed to the handler`
      );
    } else if (unseen.length > 0) {
      entry.tally.doubts.push(`${at}: ${notCompared(unseen)}`);
    } else if (untold.length > 0) {
      entry.tally.doubts.push(`${at}: ${noInstance(event, untold)}`);
    } else if (open === undefined) {
      entry.tally.checked++;
    } else {
      entry.tally.doubts.push(`${at}: not compared, because ${open}`);
    }
    return {
      own,
      doubted: stray.length + unseen.length + untold.length > 0,
      stray  : event.command === undefined ? stray : [],
    };
  }

  findings(): Finding[] {
    return [...this._handlers].flatMap(([id, entry]) =>
      summarize(id, entry.subject, entry.tally, "the handler changed only what it declares")
    );
  }
}
