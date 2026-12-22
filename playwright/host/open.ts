import { build } from "esbuild";
import type { Page } from "@playwright/test";
import { PLAYWRIGHT_HOST } from "../location";

let bundle: Promise<string> | undefined;

// bundled once per worker, with the JSX options of buildtools/esbuild.mjs since page.tsx is JSX
function hostBundle() {
  bundle ??= build({
    entryPoints: ["playwright/host/host.ts"],
    bundle     : true,
    write      : false,
    target     : "es2022",
    format     : "esm",
    jsx        : "transform",
    jsxFactory : "jsx",
    jsxFragment: "Fragment",
    external   : ["fs", "path", "electron"],
  }).then((result) => result.outputFiles[0].text);

  return bundle;
}

/** Opens the test host (playwright/host/index.html), serving it a fresh bundle of host.ts. */
export async function openHost(page: Page) {
  const body = await hostBundle();

  await page.route("**/playwright/host/dist/host.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body })
  );
  await page.goto(`${PLAYWRIGHT_HOST}/playwright/host/index.html`);
}
