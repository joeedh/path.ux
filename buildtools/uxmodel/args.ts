// The command line of the run command, read into a typed RunOptions

import { optionsHelp, parseOptions, UsageError, type OptionSpec } from "./options.ts";

export { UsageError };

/** A part of the default run that `--only` can pick. */
export type Part = "model" | "desktop" | "touch" | "unit";

export const PARTS: readonly Part[] = ["model", "desktop", "touch", "unit"];

/** Which trace pairs `--traces` runs, or none. */
export type Traces = "none" | "desktop" | "all";

/** What one invocation asks for. */
export interface RunOptions {
  readonly update: boolean;
  readonly traces: Traces;
  /** The parts to run; every part unless `--only` names some. */
  readonly parts: readonly Part[];
  readonly only: boolean;
  /** The port the user named, or null to search for a free one. */
  readonly port: number | null;
  readonly serial: boolean;
  /** The config file the user named, or null for ./uxmodel.config.ts. */
  readonly config: string | null;
  readonly dryRun: boolean;
  readonly verbose: boolean;
  readonly help: boolean;
}

const partsOf = (text: string) => text.split(",").map((s) => s.trim());

/** The options of the run command, declared once for the parser and the help. */
export const RUN_OPTIONS: readonly OptionSpec[] = [
  { name: "update", summary: "rewrite the saved views (UPDATE_VIEWS=1, vitest -u)" },
  {
    name   : "traces",
    value  : "all",
    bare   : "desktop",
    summary:
      "record every app spec and run the rules over the traces, desktop only\nor with the Mobile Chrome pair too (about 20 minutes)",
    check: (value, flag) => {
      if (value !== "desktop" && value !== "all") {
        throw new UsageError(`${flag} takes desktop or all, not "${value}"`);
      }
    },
  },
  {
    name   : "only",
    value  : "parts",
    summary: "run only these parts, a comma list of model, desktop, touch, unit",
    check: (value, flag) => {
      for (const name of partsOf(value)) {
        if (!(PARTS as readonly string[]).includes(name)) {
          throw new UsageError(`${flag} takes ${PARTS.join(", ")}, not "${name}"`);
        }
      }
    },
  },
  {
    name   : "port",
    value  : "n",
    summary: "serve on this port; a busy one must be this checkout's own server",
    check: (value, flag) => {
      const n = Number(value);
      if (!/^\d+$/.test(value) || n < 1 || n > 65535) {
        throw new UsageError(`${flag} takes a port number, not "${value}"`);
      }
    },
  },
  { name: "serial", summary: "run Playwright and vitest one after the other" },
  { name: "config", value: "file", summary: "the app's config, default ./uxmodel.config.ts" },
  { name: "dry-run", summary: "print the steps and their commands, and run nothing" },
  { name: "verbose", summary: "show the children's output as well as logging it" },
  { name: "help", short: "h", summary: "show this text" },
];

/** The usage text of the run command. `name` is the app's, or "the app" when none is loaded. */
export const usage = (name = "the app") => `Usage: uxmodel [run] [options]

Builds ${name}, runs the UX model checker's specs and unit tests, and reports which views changed.

Options:
${optionsHelp(RUN_OPTIONS)}

Exit codes: 0 passed, 1 a test failed or a view is stale, 2 usage error, 3 could not run,
130 interrupted.`;

/** The file `--config` names, found before the rest is checked, or null when it is not there. */
export function configArg(argv: readonly string[]): string | null {
  let found: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--config") found = argv[i + 1] ?? null;
    else if (argv[i].startsWith("--config=")) found = argv[i].slice("--config=".length);
  }
  return found;
}

/** Reads the arguments after the command word. */
export function parseArgs(argv: readonly string[]): RunOptions {
  const parsed = parseOptions(RUN_OPTIONS, argv);

  const named = parsed.all("only").flatMap(partsOf);
  const only = parsed.has("only");
  const traces = (parsed.last("traces") ?? "none") as Traces;
  if (only && traces !== "none") {
    throw new UsageError("--only cannot be used with --traces, whose record run covers every spec");
  }
  const port = parsed.last("port");
  return {
    update: parsed.has("update"),
    traces,
    parts: only ? PARTS.filter((p) => named.includes(p)) : PARTS,
    only,
    port   : port === undefined ? null : Number(port),
    serial : parsed.has("serial"),
    config : parsed.last("config") ?? null,
    dryRun : parsed.has("dry-run"),
    verbose: parsed.has("verbose"),
    help   : parsed.has("help"),
  };
}
