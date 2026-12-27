import { optionsHelp, parseOptions, UsageError, type OptionSpec } from "./options.ts";

// The command lines of `export` and `check`, each read into its own typed options

const COMMON: readonly OptionSpec[] = [
  { name: "config", value: "file", summary: "the app's config, default ./uxmodel.config.ts" },
  { name: "dry-run", summary: "print the steps and their commands, and run nothing" },
  { name: "verbose", summary: "show the children's output as well as logging it" },
  { name: "help", short: "h", summary: "show this text" },
];

export const EXPORT_OPTIONS: readonly OptionSpec[] = [
  {
    name   : "out",
    value  : "file",
    summary: "where to write the export, default the config's exportFile or the artifacts folder",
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
  ...COMMON,
];

export const CHECK_OPTIONS: readonly OptionSpec[] = [
  {
    name   : "from",
    value  : "file",
    summary: "the export to check, default the config's exportFile or the artifacts folder",
  },
  ...COMMON,
];

/** What `export` was asked for. */
export interface ExportOptions {
  readonly config: string | null;
  readonly out: string | null;
  readonly port: number | null;
  readonly dryRun: boolean;
  readonly verbose: boolean;
  readonly help: boolean;
}

/** What `check` was asked for. */
export interface CheckOptions {
  readonly config: string | null;
  readonly from: string | null;
  readonly dryRun: boolean;
  readonly verbose: boolean;
  readonly help: boolean;
}

export const exportUsage = `Usage: uxmodel export [options]

Builds the app, opens its reader page in a browser, and writes the model it reads to a file.
\`uxmodel check\` holds that file to the app's rules with no browser.

Options:
${optionsHelp(EXPORT_OPTIONS)}

Exit codes: 0 written, 1 the read failed, 2 usage error, 3 could not run, 130 interrupted.`;

export const checkUsage = `Usage: uxmodel check [options]

Holds an exported model to the app's rules. It needs Playwright but no browser, and checks the
static tier only: it takes no snapshots, so the conformance rules are not run. Run
\`uxmodel export\` first, and again after the app changes.

Options:
${optionsHelp(CHECK_OPTIONS)}

Exit codes: 0 passed, 1 a finding failed, 2 usage error, 3 the file or the config is not usable.`;

/** Reads the arguments after `export`. */
export function parseExportArgs(argv: readonly string[]): ExportOptions {
  const parsed = parseOptions(EXPORT_OPTIONS, argv);
  const port = parsed.last("port");
  return {
    config : parsed.last("config") ?? null,
    out    : parsed.last("out") ?? null,
    port   : port === undefined ? null : Number(port),
    dryRun : parsed.has("dry-run"),
    verbose: parsed.has("verbose"),
    help   : parsed.has("help"),
  };
}

/** Reads the arguments after `check`. */
export function parseCheckArgs(argv: readonly string[]): CheckOptions {
  const parsed = parseOptions(CHECK_OPTIONS, argv);
  return {
    config : parsed.last("config") ?? null,
    from   : parsed.last("from") ?? null,
    dryRun : parsed.has("dry-run"),
    verbose: parsed.has("verbose"),
    help   : parsed.has("help"),
  };
}
