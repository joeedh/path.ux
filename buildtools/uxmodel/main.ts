import path from "node:path";
import { pathToFileURL } from "node:url";

import { configArg } from "./args.ts";
import { runCli } from "./cli.ts";
import { configRoot, type UxModelConfig } from "./config.ts";

// pnpm run uxmodel [--config <file>]: loads the app's config, default ./uxmodel.config.ts in the
// working folder, and runs cli.ts for it

const file = path.resolve(configArg(process.argv.slice(2)) ?? "uxmodel.config.ts");
let config: UxModelConfig;
try {
  config = ((await import(pathToFileURL(file).href)) as { default: UxModelConfig }).default;
} catch (e) {
  console.error(`uxmodel: cannot load the config ${file}: ${e instanceof Error ? e.message : e}`);
  process.exit(3);
}
process.exitCode = await runCli(process.argv.slice(2), { config, root: configRoot(file, config) });
