import { build } from "esbuild";
import type { Page } from "@playwright/test";
import { SHOWCASE_PAGE } from "../location";

let bundle: Promise<string> | undefined;

// bundled once per worker, so a stale showcase/dist/app.js cannot pass a spec
function showcaseBundle() {
  bundle ??= build({
    entryPoints: ["showcase/app.ts"],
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

/** Opens the showcase page, serving it a fresh bundle of showcase/app.ts. */
export async function openShowcase(page: Page) {
  const body = await showcaseBundle();

  await page.route("**/showcase/dist/app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body })
  );
  await page.goto(SHOWCASE_PAGE);
}
