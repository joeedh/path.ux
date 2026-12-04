import esbuild from "esbuild";
import fs from "fs";
import path from "path";

const watch = process.argv.includes("--watch");

const external = ["fs", "path", "electron"];

let onEndPlugin = {
  name: "onEndPlugin",
  setup(build) {
    build.onEnd((result) => {
      fs.writeFileSync("dist/pathux.meta.json", JSON.stringify(result.metafile));
    });
  },
};

// Each app is bundled to dist/<name>/app.js and copied into <name>/dist, so its
// host pages load it relative to the app's own folder
const apps = [
  { name: "example", entry: "example/core/app.ts" },
  { name: "paint", entry: "paint/app.ts" },
];

function copyAppPlugin(name) {
  return {
    name: `copyAppPlugin:${name}`,
    setup(build) {
      build.onEnd(() => {
        console.log(`built ${name}`);
        fs.mkdirSync(`${name}/dist`, { recursive: true });

        for (let file of ["app.js", "app.js.map"]) {
          let src = path.join("dist", name, file);
          if (fs.existsSync(src)) {
            fs.copyFileSync(src, path.join(name, "dist", file));
          }
        }
      });
    },
  };
}

const libCtx = await esbuild.context({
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
      entryPoints: [{ in: app.entry, out: `${app.name}/app` }],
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
      plugins    : [copyAppPlugin(app.name)],
    })
  );
}

if (watch) {
  await libCtx.watch();
  for (const ctx of appCtxs) {
    await ctx.watch();
  }
} else {
  await libCtx.rebuild();
  libCtx.dispose();

  for (const ctx of appCtxs) {
    await ctx.rebuild();
    ctx.dispose();
  }
}
