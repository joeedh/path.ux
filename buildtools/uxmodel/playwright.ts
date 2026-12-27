import path from "node:path";

import { READY_PATH } from "./ready.ts";

// What an app's playwright.config.ts needs from the runner. Stage 4 of the consumer plan re-homes
// these into path.ux/uxmodel/harness

/** The port the specs' server listens on; the runner sets PLAYWRIGHT_PORT. */
export const uxmodelPort = () => Number(process.env.PLAYWRIGHT_PORT ?? 5050);

/** The origin of that server. */
export const uxmodelHost = () => `http://localhost:${uxmodelPort()}`;

/**
 * The `webServer` entry for an app that serves its own root. `serve` is the path of path.ux's
 * `buildtools/uxmodel/serve.ts`, which the caller gives because this file cannot find its own
 * place: Playwright loads it as CommonJS where the app's package is not a module, and import.meta
 * cannot be compiled there. A server another checkout started on the port is reused unless
 * pnpm run uxmodel chose the port, so a stale one fails the run.
 */
export function uxmodelWebServer(root: string, serve: string) {
  return {
    command            : `node "${path.resolve(serve)}" "${root}" ${uxmodelPort()}`,
    url                : `${uxmodelHost()}${READY_PATH}`,
    reuseExistingServer: !process.env.CI && !process.env.UXMODEL_OWN_PORT,
  };
}
