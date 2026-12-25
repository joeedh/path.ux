/**
 * Saves, opens and exports a paint file by path in a running NW.js or Electron app, over CDP.
 * Only the native dialog is stood in for; the platform's reads and writes by path are real.
 * Start the app with `pnpm nwjs --app=paint --port=9333` (or `pnpm electron`), then run
 *   node buildtools/paint-desktop-files.mjs --runtime=nw|electron --port=9333 --dir=<folder>
 * and pass --other=<file> to also open a file the other runtime saved there.
 */
import fs from "node:fs";
import path from "node:path";

// each `--name=value`, split at its first "=" so a value may hold another
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const at = a.indexOf("=");
    return at < 0
      ? [a.replace(/^--/, ""), ""]
      : [a.slice(0, at).replace(/^--/, ""), a.slice(at + 1)];
  })
);
const runtime = args.runtime;
if (!["nw", "electron"].includes(runtime) || !args.dir) {
  console.log(
    "usage: node buildtools/paint-desktop-files.mjs --runtime=nw|electron --dir=<folder> [--port=9333] [--other=<file>]"
  );
  process.exit(2);
}
const dir = path.resolve(args.dir);
fs.mkdirSync(dir, { recursive: true });

const { connectApp } = await import(new URL("./cdp.mjs", import.meta.url).href);
const { browser, page } = await connectApp({ port: Number(args.port ?? 9333) });

const run = (toolpath) => page.evaluate((p) => window.C.api.execTool(window.C, p), toolpath);

/** The document, the tool settings and the canvases' views, as plain values. */
const record = () =>
  page.evaluate(() => {
    const C = window.C;
    const hash = (px) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i], 0x01000193);
      return h >>> 0;
    };
    return {
      layers: C.doc.layers.map((l) => ({
        cls    : l.constructor.name,
        id     : l.id,
        name   : l.name,
        opacity: l.opacity,
        pixels : l.pixels ? hash(l.pixels) : undefined,
        shapes : l.shapes?.map((s) => [s.constructor.name, s.id, s.x1, s.y1, s.x2, s.y2]),
      })),
      active   : C.doc.activeLayer,
      selection: Array.from(C.doc.selection),
      brushes  : C.tools.brushes.map((b) => [b.name, b.type, b.radius]),
      views: C.screen.sareas
        .map((s) => s.area)
        .filter((a) => a?.constructor.define().areaname === "paint_canvas")
        .map((a) => [a.panX, a.panY, a.zoom]),
    };
  });

/** Answers the next file dialog with `file`, then runs `toolpath`. */
async function withDialog(toolpath, file) {
  if (runtime === "electron") {
    await page.evaluate((file) => {
      const { ipcRenderer } = window.require("electron");
      if (!ipcRenderer.__realInvoke) {
        ipcRenderer.__realInvoke = ipcRenderer.invoke;
        ipcRenderer.invoke = function (channel, eargs, thenKey, ...rest) {
          const answer = window.__dialogAnswer;
          if (answer && (channel === "show-open-dialog" || channel === "show-save-dialog")) {
            window.__dialogAnswer = undefined;
            const result =
              channel === "show-open-dialog"
                ? { canceled: false, filePaths: [answer] }
                : { canceled: false, filePath: answer };
            setTimeout(() => ipcRenderer.emit("invoke-menu-callback", {}, thenKey, [result]));
            return Promise.resolve();
          }
          return ipcRenderer.__realInvoke.call(this, channel, eargs, thenKey, ...rest);
        };
      }
      window.__dialogAnswer = file;
    }, file);
    await run(toolpath);
    return;
  }

  // NW.js asks through a file input, whose files carry the path NW's own dialog fills in
  await page.evaluate((file) => {
    if (!HTMLInputElement.prototype.__realClick) {
      const proto = HTMLInputElement.prototype;
      proto.__realClick = proto.click;
      proto.click = function () {
        const answer = window.__dialogAnswer;
        if (this.type !== "file" || !answer) {
          return proto.__realClick.call(this);
        }
        window.__dialogAnswer = undefined;
        const name = answer.split(/[\\/]/).pop();
        Object.defineProperty(this, "files", { value: [{ name, path: answer }] });
        setTimeout(() => this.dispatchEvent(new Event("change")));
      };
    }
    window.__dialogAnswer = file;
  }, file);
  await run(toolpath);
}

async function waitFor(fn, what) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timed out waiting for " + what);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const report = [];

try {
  await run("app.new()");
  await run("layer.add(type='VECTOR')");
  await run("shape.add(type=0 x1=100 y1=100 x2=300 y2=250)");
  await run("shape.add(type=2 x1=50 y1=600 x2=900 y2=650)");
  await run("layer.add(type='RASTER')");
  await page.evaluate(async () => {
    const C = window.C;
    const op = C.api.createTool(C, "paint.stroke()");
    op.inputs.layer.setValue(C.doc.activeLayer);
    op.inputs.radius.setValue(30);
    op.inputs.strength.setValue(1);
    op.inputs.points.setValue([100, 100, 500, 400, 900, 200]);
    await C.toolstack.execTool(C, op, undefined, { modal: false });
  });
  await run("brush.add(type='BLUR')");

  const file = path.join(dir, `${runtime}.pxpaint`);
  fs.rmSync(file, { force: true });

  // Save As through the dialog
  await withDialog("app.save_as()", file);
  await waitFor(() => fs.existsSync(file) && fs.statSync(file).size > 100, "Save As");
  report.push(`save as: wrote ${fs.statSync(file).size} bytes to ${file}`);

  // an edit, then Save to the remembered path with no dialog
  const vectorId = await page.evaluate(
    () => window.C.doc.layers.find((l) => Array.isArray(l.shapes)).id
  );
  await run(`layer.set_active(id=${vectorId})`);
  await run("shape.add(type=1 x1=600 y1=300 x2=800 y2=450)");
  const sizeBefore = fs.statSync(file).size;
  const mtimeBefore = fs.statSync(file).mtimeMs;
  await run("app.save()");
  await waitFor(() => fs.statSync(file).mtimeMs !== mtimeBefore, "Save");
  report.push(`save: rewrote by path, ${sizeBefore} -> ${fs.statSync(file).size} bytes`);

  const saved = await record();
  fs.writeFileSync(file + ".json", JSON.stringify(saved));

  // a new document, then Open through the dialog
  await run("app.new()");
  if (same(await record(), saved)) throw new Error("app.new changed nothing");
  await withDialog("app.open()", file);
  await waitFor(async () => same(await record(), saved), "Open to bring the file back");
  const remembered = await page.evaluate(() => window.C.state.currentFileRef?.filename);
  report.push(`open: the file came back whole; remembered file ${remembered}`);

  // a file another runtime wrote
  if (args.other) {
    const expected = JSON.parse(fs.readFileSync(args.other + ".json", "utf8"));
    await withDialog("app.open()", args.other);
    await waitFor(async () => {
      const got = await record();
      return same(got.layers, expected.layers) && same(got.brushes, expected.brushes);
    }, "the other runtime's file");
    report.push(`open: ${path.basename(args.other)} from the other runtime came back whole`);
  }

  // Export PNG through the save dialog
  const png = path.join(dir, `${runtime}.png`);
  fs.rmSync(png, { force: true });
  await withDialog("paint.export_png()", png);
  await waitFor(() => fs.existsSync(png) && fs.statSync(png).size > 100, "Export PNG");
  const head = fs.readFileSync(png);
  if (head.readUInt32BE(0) !== 0x89504e47) throw new Error("the export is not a PNG");
  report.push(
    `export: ${fs.statSync(png).size} bytes, ${head.readUInt32BE(16)} x ${head.readUInt32BE(20)}`
  );

  console.log("PASS\n" + report.join("\n"));
} catch (err) {
  console.log("FAIL: " + (err?.stack ?? err) + "\n" + report.join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
}
