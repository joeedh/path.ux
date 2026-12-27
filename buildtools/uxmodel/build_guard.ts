import fs from "node:fs";
import path from "node:path";

import { servesCheckout } from "./port.ts";

// A spec's guard against the two failures that pass in silence: a bundle older than the source,
// and a server on the port that belongs to another checkout

/** What the guard needs to know about the app, as paths relative to its root. */
export interface GuardSettings {
  readonly root: string;
  readonly bundles: readonly string[];
  readonly sourceDirs: readonly string[];
  readonly skipDirs: readonly string[];
  readonly runDir: string;
  readonly port: number;
}

/** The newest modification time of a .ts or .js file under the source folders. */
export function newestSource({ root, sourceDirs, skipDirs }: GuardSettings): number {
  const skipped = new Set(skipDirs);
  let newest = 0;
  const walk = (rel: string) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = rel === "." ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!skipped.has(child) && entry.name !== "node_modules") walk(child);
      } else if (/\.(ts|js)$/.test(entry.name)) {
        newest = Math.max(newest, fs.statSync(path.join(root, child)).mtimeMs);
      }
    }
  };
  sourceDirs.forEach(walk);
  return newest;
}

const olderThanSource = (bundle: string) => `${bundle} is older than the source; rebuild it`;

/** Why the bundles cannot be trusted, or null when each is newer than the source. */
export function staleBuild(
  settings: GuardSettings,
  message: (bundle: string) => string = olderThanSource
): string | null {
  const source = newestSource(settings);
  for (const bundle of settings.bundles) {
    const file = path.join(settings.root, bundle);
    if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < source) return message(bundle);
  }
  return null;
}

/** Why the server on the port cannot be trusted, or null when it serves this checkout. */
export async function foreignServer(settings: GuardSettings): Promise<string | null> {
  if (await servesCheckout(settings.root, settings.runDir, settings.port)) return null;
  return `port ${settings.port} is served by another checkout or program; set PLAYWRIGHT_PORT to a free port`;
}
