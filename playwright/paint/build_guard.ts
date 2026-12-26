import fs from "node:fs";
import path from "node:path";

import config from "../../uxmodel.config.ts";
import { runDir } from "../../buildtools/uxmodel/config.ts";
import { servesCheckout } from "../../buildtools/uxmodel/port.ts";
import { PLAYWRIGHT_PORT } from "../location";

// The paint specs' guard against the two failures that pass in silence: a bundle older than the
// source, and a server on the port that belongs to another checkout

// the specs read their views relative to the checkout root, which Playwright runs from
const ROOT = process.cwd();
const SOURCE_DIRS = ["paint", "scripts"];
const SKIPPED = new Set(["paint/dist", "paint/artifacts", "node_modules"]);

/** The newest modification time of a .ts or .js file under the source folders. */
function newestSource(): number {
  let newest = 0;
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIPPED.has(child) && entry.name !== "node_modules") walk(child);
      } else if (/\.(ts|js)$/.test(entry.name)) {
        newest = Math.max(newest, fs.statSync(path.join(ROOT, child)).mtimeMs);
      }
    }
  };
  SOURCE_DIRS.forEach(walk);
  return newest;
}

/** Why the paint bundles cannot be trusted, or null when both are newer than the source. */
export function staleBuild(): string | null {
  const source = newestSource();
  for (const bundle of config.build.bundles) {
    const file = path.join(ROOT, bundle);
    if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < source) {
      return "paint/dist is older than the source; run pnpm run build";
    }
  }
  return null;
}

/** Why the server on the port cannot be trusted, or null when it serves this checkout. */
export async function foreignServer(): Promise<string | null> {
  if (await servesCheckout(ROOT, runDir(config), PLAYWRIGHT_PORT)) return null;
  return `port ${PLAYWRIGHT_PORT} is served by another checkout or program; set PLAYWRIGHT_PORT to a free port`;
}
