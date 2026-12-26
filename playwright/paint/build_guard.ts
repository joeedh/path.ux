import config from "../../uxmodel.config.ts";
import {
  foreignServer as foreign,
  staleBuild as stale,
} from "../../buildtools/uxmodel/build_guard.ts";
import { runDir } from "../../buildtools/uxmodel/config.ts";
import { PLAYWRIGHT_PORT } from "../location";

// The paint specs' guard against the two failures that pass in silence: a bundle older than the
// source, and a server on the port that belongs to another checkout

const settings = () => ({
  // the specs read their views relative to the checkout root, which Playwright runs from
  root      : process.cwd(),
  bundles   : config.build.bundles,
  sourceDirs: config.build.sourceDirs,
  skipDirs  : config.build.skipDirs,
  runDir    : runDir(config),
  port      : PLAYWRIGHT_PORT,
});

/** Why the paint bundles cannot be trusted, or null when both are newer than the source. */
export function staleBuild(): string | null {
  return stale(settings(), () => "paint/dist is older than the source; run pnpm run build");
}

/** Why the server on the port cannot be trusted, or null when it serves this checkout. */
export function foreignServer(): Promise<string | null> {
  return foreign(settings());
}
