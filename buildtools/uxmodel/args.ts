// The command line of pnpm run uxmodel, read into a typed RunOptions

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

export const usage = (name: string) => `Usage: pnpm run uxmodel [options]

Builds ${name}, runs the UX model checker's specs and unit tests, and reports which views changed.

Options:
  --update             rewrite the saved views (UPDATE_VIEWS=1, vitest -u)
  --traces[=all]       record every ${name} spec and run the rules over the traces, desktop only
                       or with the Mobile Chrome pair too (about 20 minutes)
  --only <parts>       run only these parts, a comma list of model, desktop, touch, unit
  --port <n>           serve on this port; a busy one must be this checkout's own server
  --serial             run Playwright and vitest one after the other
  --config <file>      the app's config, default ./uxmodel.config.ts
  --dry-run            print the steps and their commands, and run nothing
  --verbose            show the children's output as well as logging it
  --help               show this text

Exit codes: 0 passed, 1 a test failed or a view is stale, 2 usage error, 3 could not run,
130 interrupted.`;

/** A command line that cannot be run, with the reason. */
export class UsageError extends Error {}

/** The file `--config` names, found before the rest is checked, or null when it is not there. */
export function configArg(argv: readonly string[]): string | null {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--config") return argv[i + 1] ?? null;
    if (argv[i].startsWith("--config=")) return argv[i].slice("--config=".length);
  }
  return null;
}

/** Reads the arguments after the script name. */
export function parseArgs(argv: readonly string[]): RunOptions {
  let update = false;
  let traces: Traces = "none";
  let parts: Part[] | null = null;
  let port: number | null = null;
  let serial = false;
  let config: string | null = null;
  let dryRun = false;
  let verbose = false;
  let help = false;

  const value = (i: number, flag: string, inline: string | undefined) => {
    const v = inline ?? argv[i + 1];
    if (v === undefined || (inline === undefined && v.startsWith("--"))) {
      throw new UsageError(`${flag} needs a value`);
    }
    return v;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf("=");
    const flag = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const noValue = () => {
      if (inline !== undefined) throw new UsageError(`${flag} takes no value`);
    };

    switch (flag) {
      case "--update":
        noValue();
        update = true;
        break;
      case "--traces":
        if (inline === undefined || inline === "desktop") traces = "desktop";
        else if (inline === "all") traces = "all";
        else throw new UsageError(`--traces takes desktop or all, not "${inline}"`);
        break;
      case "--only": {
        const v = value(i, flag, inline);
        if (inline === undefined) i++;
        const names = v.split(",").map((s) => s.trim());
        for (const name of names) {
          if (!(PARTS as readonly string[]).includes(name)) {
            throw new UsageError(`--only takes ${PARTS.join(", ")}, not "${name}"`);
          }
        }
        parts = PARTS.filter((p) => names.includes(p) || parts?.includes(p));
        break;
      }
      case "--port": {
        const v = value(i, flag, inline);
        if (inline === undefined) i++;
        const n = Number(v);
        if (!/^\d+$/.test(v) || n < 1 || n > 65535) {
          throw new UsageError(`--port takes a port number, not "${v}"`);
        }
        port = n;
        break;
      }
      case "--serial":
        noValue();
        serial = true;
        break;
      case "--config":
        config = value(i, flag, inline);
        if (inline === undefined) i++;
        break;
      case "--dry-run":
        noValue();
        dryRun = true;
        break;
      case "--verbose":
        noValue();
        verbose = true;
        break;
      case "--help":
      case "-h":
        help = true;
        break;
      default:
        throw new UsageError(`unknown argument "${arg}"`);
    }
  }

  if (parts && traces !== "none") {
    throw new UsageError("--only cannot be used with --traces, whose record run covers every spec");
  }
  return {
    update,
    traces,
    parts: parts ?? PARTS,
    only : parts !== null,
    port,
    serial,
    config,
    dryRun,
    verbose,
    help,
  };
}
