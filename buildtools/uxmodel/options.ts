import { parseArgs } from "node:util";

// The options engine of the uxmodel command line: a command declares its options once, and the
// parsing, the checks and the help text all read that declaration

/** A command line that cannot be run, with the reason. */
export class UsageError extends Error {}

/** One option a command takes. */
export interface OptionSpec {
  /** The long name, without the dashes. */
  readonly name: string;
  /** The one-letter form, without the dash. */
  readonly short?: string;
  /** The name of its value in the help. Absent for a flag that takes none. */
  readonly value?: string;
  /** The value a bare `--name` stands for, for an option whose value is optional. */
  readonly bare?: string;
  /** What the option does, for the help. */
  readonly summary: string;
  /** Throws a `UsageError` when a given value is not one the option takes. */
  readonly check?: (value: string, flag: string) => void;
}

/** What a command line gave, in the order it gave it. */
export class Parsed {
  /** Every occurrence of a value option, and a `true` for each time a flag was set. */
  readonly seen: readonly { readonly name: string; readonly value: string | true }[];

  constructor(seen: Parsed["seen"]) {
    this.seen = seen;
  }

  /** Whether the flag or the option was given at all. */
  has(name: string): boolean {
    return this.seen.some((s) => s.name === name);
  }

  /** The values an option was given, in order. */
  all(name: string): string[] {
    return this.seen.flatMap((s) => (s.name === name && s.value !== true ? [s.value] : []));
  }

  /** The value an option was given last, or undefined. */
  last(name: string): string | undefined {
    return this.all(name).at(-1);
  }
}

/**
 * Reads `argv` against `spec`. It judges the tokens itself, because `node:util` gives one error
 * code to a missing value, a value on a flag and a value that looks like an option.
 */
export function parseOptions(spec: readonly OptionSpec[], argv: readonly string[]): Parsed {
  const byName = new Map(spec.map((o) => [o.name, o]));
  const args = argv.map((a) => {
    const option = byName.get(a.replace(/^--/, ""));
    return option?.bare !== undefined && a === `--${option.name}` ? `${a}=${option.bare}` : a;
  });

  const { tokens } = parseArgs({
    args,
    options: Object.fromEntries(
      spec.map((o) => [
        o.name,
        {
          type    : o.value === undefined ? "boolean" : "string",
          multiple: true,
          ...(o.short === undefined ? {} : { short: o.short }),
        },
      ])
    ),
    allowPositionals: true,
    strict          : false,
    tokens          : true,
  });

  const seen: { name: string; value: string | true }[] = [];
  for (const token of tokens) {
    if (token.kind === "positional" || token.kind === "option-terminator") {
      throw new UsageError(`unknown argument "${args[token.index]}"`);
    }
    const option = byName.get(token.name);
    if (token.kind !== "option" || option === undefined) {
      throw new UsageError(`unknown argument "${args[token.index]}"`);
    }
    const flag = `--${option.name}`;
    if (option.value === undefined) {
      if (token.value !== undefined) {
        throw new UsageError(`${flag} takes no value`);
      }
      seen.push({ name: option.name, value: true });
      continue;
    }
    const value = token.value;
    // a value that is the next argument and looks like an option is the next option
    if (value === undefined || (!token.inlineValue && value.startsWith("--"))) {
      throw new UsageError(`${flag} needs a value`);
    }
    option.check?.(value, flag);
    seen.push({ name: option.name, value });
  }
  return new Parsed(seen);
}

/** The option lines of a usage text, with the summaries lined up. */
export function optionsHelp(spec: readonly OptionSpec[]): string {
  const left = spec.map((o) => {
    const short = o.short === undefined ? "" : `-${o.short}, `;
    const shown =
      o.value === undefined ? "" : o.bare === undefined ? ` <${o.value}>` : `[=${o.value}]`;
    return `${short}--${o.name}${shown}`;
  });
  const width = Math.max(...left.map((l) => l.length));
  return spec
    .map((o, i) => {
      const [first, ...rest] = o.summary.split("\n");
      const pad = " ".repeat(width + 4);
      return [`  ${left[i].padEnd(width)}  ${first}`, ...rest.map((r) => `${pad}${r}`)].join("\n");
    })
    .join("\n");
}
