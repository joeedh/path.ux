import path from "node:path";
import { pathToFileURL } from "node:url";

import { configArg } from "./args.ts";
import { runCli } from "./cli.ts";
import { configRoot, type UxModelConfig } from "./config.ts";
import { runInit } from "./init.ts";

// pnpm run uxmodel [--config <file>]: loads the app's config, default ./uxmodel.config.ts in the
// working folder, and runs cli.ts for it. `init` runs first and loads none, since it writes one

if (process.argv[2] === "init") {
  process.exit(runInit(process.argv.slice(3)));
}

const file = path.resolve(configArg(process.argv.slice(2)) ?? "uxmodel.config.ts");
let config: UxModelConfig;
try {
  config = ((await import(pathToFileURL(file).href)) as { default: UxModelConfig }).default;
} catch (e) {
  console.error(`uxmodel: cannot load the config ${file}: ${e instanceof Error ? e.message : e}`);
  process.exit(3);
}
process.exitCode = await runCli(process.argv.slice(2), { config, root: configRoot(file, config) });
