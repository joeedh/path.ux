import { fileURLToPath } from "node:url";

import { READY_PATH } from "./serve.ts";

// What an app's playwright.config.ts needs from the runner. Stage 4 of the consumer plan re-homes
// these into path.ux/uxmodel/harness

/** The port the specs' server listens on; the runner sets PLAYWRIGHT_PORT. */
export const uxmodelPort = () => Number(process.env.PLAYWRIGHT_PORT ?? 5050);

/** The origin of that server. */
export const uxmodelHost = () => `http://localhost:${uxmodelPort()}`;

const SERVE = fileURLToPath(new URL("./serve.ts", import.meta.url));

/**
 * The `webServer` entry for an app that serves its own root. A server another checkout started on
 * the port is reused unless pnpm run uxmodel chose the port, so a stale one fails the run.
 */
export function uxmodelWebServer(root: string) {
  return {
    command            : `node "${SERVE}" "${root}" ${uxmodelPort()}`,
    url                : `${uxmodelHost()}${READY_PATH}`,
    reuseExistingServer: !process.env.CI && !process.env.UXMODEL_OWN_PORT,
  };
}
