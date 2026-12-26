// Bundles the notes app and its UX model reader. A consumer copies this file and changes one
// line: PATHUX, the folder holding the pinned path.ux checkout (a submodule, such as
// "extern/path.ux"). Run it from the consumer's root: node uxconsumer/build.mjs
import esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// in the path.ux repo the fixture sits one folder below the checkout
const PATHUX = path.resolve(here, "..");

// "path.ux" is the library entry and "path.ux/<rest>" a file of the checkout, as the package's
// `exports` map them, with `./uxadapter` and `./uxadapter/input_tap` named entries
const entries = {
  ""                    : "scripts/pathux.ts",
  "/uxadapter"          : "scripts/uxadapter/index.ts",
  "/uxadapter/input_tap": "scripts/uxadapter/input_tap.ts",
};

const pathux = {
  name: "pathux",
  setup(build) {
    build.onResolve({ filter: /^path\.ux(\/.*)?$/ }, (args) => {
      const sub = args.path.slice("path.ux".length);
      return { path: path.join(PATHUX, entries[sub] ?? sub) };
    });
  },
};

for (const [entry, out] of [
  ["app.ts", "app"],
  ["uxmodel/page.ts", "uxmodel"],
]) {
  await esbuild.build({
    entryPoints: [{ in: path.join(here, entry), out }],
    outdir     : path.join(here, "dist"),
    sourcemap  : "linked",
    bundle     : true,
    target     : "es2022",
    format     : "esm",
    jsx        : "transform",
    jsxFactory : "jsx",
    jsxFragment: "Fragment",
    external   : ["fs", "path", "electron"],
    treeShaking: false,
    plugins    : [pathux],
  });
  console.log(`built uxconsumer/dist/${out}.js`);
}
