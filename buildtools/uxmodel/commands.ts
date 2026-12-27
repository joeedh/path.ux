import { initUsage } from "./init.ts";
import { usage } from "./args.ts";
import { checkUsage, exportUsage } from "./export_args.ts";

// The commands of the uxmodel command line, and how an argument list picks one

/** A command a person can name first. */
export interface CommandInfo {
  readonly name: "run" | "init" | "export" | "check" | "help";
  readonly summary: string;
}

export const COMMANDS: readonly CommandInfo[] = [
  { name: "run", summary: "build the app and run the checker's specs and tests (the default)" },
  { name: "init", summary: "write the files an app needs to use the checker" },
  { name: "export", summary: "read the running app's model and write it to a file" },
  { name: "check", summary: "hold an exported model to the app's rules, with no browser" },
  { name: "help", summary: "show this text, or the options of one command" },
];

/** What an argument list asks for. */
export type Dispatch =
  | { readonly kind: "run" | "init" | "export" | "check"; readonly args: readonly string[] }
  | { readonly kind: "help"; readonly topic: CommandInfo["name"] | null }
  | { readonly kind: "error"; readonly message: string };

const isCommand = (word: string): word is CommandInfo["name"] =>
  COMMANDS.some((c) => c.name === word);

/**
 * Picks the command. A list that is empty or starts with `-` is `run`, so the options of the run
 * command work with no command word. `--help` or `-h` first is the master help.
 */
export function commandOf(argv: readonly string[]): Dispatch {
  const [first, ...rest] = argv;
  if (first === undefined || (first.startsWith("-") && first !== "--help" && first !== "-h")) {
    return { kind: "run", args: argv };
  }
  if (first === "--help" || first === "-h") {
    return { kind: "help", topic: null };
  }
  if (first === "run" || first === "init" || first === "export" || first === "check") {
    return { kind: first, args: rest };
  }
  if (first === "help") {
    if (rest.length === 0) return { kind: "help", topic: null };
    if (rest.length > 1) return { kind: "error", message: "help takes at most one command" };
    if (!isCommand(rest[0])) return { kind: "error", message: `unknown command "${rest[0]}"` };
    return { kind: "help", topic: rest[0] };
  }
  return { kind: "error", message: `unknown command "${first}"` };
}

/** The usage text of the whole command line. */
export const masterUsage = `Usage: uxmodel <command> [options]

Commands:
${COMMANDS.map((c) => `  ${c.name.padEnd(6)}  ${c.summary}`).join("\n")}

With no command, run is the default, so \`uxmodel --traces\` is \`uxmodel run --traces\`.
\`uxmodel help <command>\` shows the options of one command.
Run it as: node <path.ux>/buildtools/uxmodel/main.ts <command>`;

/** The help for a topic: one command's usage, or the master usage for none. */
export function helpFor(topic: CommandInfo["name"] | null): string {
  if (topic === "run") return usage();
  if (topic === "init") return initUsage;
  if (topic === "export") return exportUsage;
  if (topic === "check") return checkUsage;
  return masterUsage;
}
