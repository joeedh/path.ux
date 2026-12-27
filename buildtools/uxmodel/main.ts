import path from "node:path";
import { pathToFileURL } from "node:url";

import { configArg, parseArgs, usage, UsageError } from "./args.ts";
import { runCli } from "./cli.ts";
import { commandOf, helpFor, masterUsage } from "./commands.ts";
import { configRoot, type UxModelConfig } from "./config.ts";
import { runInit } from "./init.ts";

// The uxmodel command line: `main.ts [command] [options]`. See commands.ts for the commands.
// `run` loads the app's config, default ./uxmodel.config.ts in the working folder, and runs cli.ts
// for it. Help and `init` load none, since `init` writes one

const argv = process.argv.slice(2);
const choice = commandOf(argv);

if (choice.kind === "error") {
  console.error(`uxmodel: ${choice.message}\n\n${masterUsage}`);
  process.exit(2);
}
if (choice.kind === "help") {
  console.log(helpFor(choice.topic));
  process.exit(0);
}
if (choice.kind === "init") {
  process.exit(runInit(choice.args));
}

// a usage error or a request for help is answered before the config is looked for
try {
  if (parseArgs(choice.args).help) {
    console.log(usage());
    process.exit(0);
  }
} catch (e) {
  if (!(e instanceof UsageError)) throw e;
  console.error(`uxmodel: ${e.message}\n\n${usage()}`);
  process.exit(2);
}

const file = path.resolve(configArg(choice.args) ?? "uxmodel.config.ts");
let config: UxModelConfig;
try {
  config = ((await import(pathToFileURL(file).href)) as { default: UxModelConfig }).default;
} catch (e) {
  console.error(`uxmodel: cannot load the config ${file}: ${e instanceof Error ? e.message : e}`);
  process.exit(3);
}
process.exitCode = await runCli(choice.args, { config, root: configRoot(file, config) });
