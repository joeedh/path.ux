import esbuild from "esbuild";
import fs from "fs";
import path from "path";

const watch = process.argv.includes("--watch");
// --paint builds only paint's two bundles, which bundle the library from source, and leaves the
// tracked dist/pathux.* files alone; pnpm run uxmodel builds this way
const paintOnly = process.argv.includes("--paint");

const external = ["fs", "path", "electron"];

let onEndPlugin = {
  name: "onEndPlugin",
  setup(build) {
    build.onEnd((result) => {
      fs.writeFileSync("dist/pathux.meta.json", JSON.stringify(result.metafile));
    });
  },
};

// Each app is bundled to dist/<name>/<out>.js and copied into <name>/dist, so its
// host pages load it relative to the app's own folder. paint's uxmodel bundle (the app
// plus the reader a test calls) goes straight to the git-ignored paint/dist and so
// stays out of the package, which ships all of dist
const apps = [
  { name: "paint", entry: "paint/app.ts", out: "app" },
  { name: "showcase", entry: "showcase/app.ts", out: "app" },
  { name: "paint", entry: "paint/uxmodel/page.ts", out: "uxmodel", outdir: "paint/dist" },
  // the Playwright test host, for opening by hand; its specs bundle it themselves
  { name: "host", entry: "playwright/host/host.ts", out: "host", outdir: "playwright/host/dist" },
].filter((app) => !paintOnly || app.name === "paint");

function copyAppPlugin(name, out) {
  return {
    name: `copyAppPlugin:${name}:${out}`,
    setup(build) {
      build.onEnd(() => {
        console.log(`built ${name}/${out}`);
        fs.mkdirSync(`${name}/dist`, { recursive: true });

        for (let file of [`${out}.js`, `${out}.js.map`]) {
          let src = path.join("dist", name, file);
          if (fs.existsSync(src)) {
            fs.copyFileSync(src, path.join(name, "dist", file));
          }
        }
      });
    },
  };
}

const libCtx = paintOnly
  ? undefined
  : await esbuild.context({
      entryPoints: ["scripts/pathux.ts"],
      outdir     : "dist",
      sourcemap  : "linked",
      bundle     : true,
      target     : "es2022",
      format     : "esm",
      jsx        : "transform",
      jsxFactory : "jsx",
      jsxFragment: "Fragment",
      external,
      treeShaking: false,
      metafile   : true,
      plugins    : [onEndPlugin],
    });

const appCtxs = [];

for (const app of apps) {
  appCtxs.push(
    await esbuild.context({
      entryPoints: [{ in: app.entry, out: app.outdir ? app.out : `${app.name}/${app.out}` }],
      outdir     : app.outdir ?? "dist",
      sourcemap  : "linked",
      bundle     : true,
      target     : "es2022",
      format     : "esm",
      jsx        : "transform",
      jsxFactory : "jsx",
      jsxFragment: "Fragment",
      external,
      treeShaking: false,
      plugins    : app.outdir ? [] : [copyAppPlugin(app.name, app.out)],
    })
  );
}

if (watch) {
  await libCtx?.watch();
  for (const ctx of appCtxs) {
    await ctx.watch();
  }
} else {
  await libCtx?.rebuild();
  libCtx?.dispose();

  for (const ctx of appCtxs) {
    await ctx.rebuild();
    ctx.dispose();
  }
}
