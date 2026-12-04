import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { PLAYWRIGHT_HOST } from "../location";
import type {} from "./web_dialogs_fixture";

// The web platform's file dialogs, driven in Chromium

let bundle: string;

test.beforeAll(async () => {
  bundle = (
    await build({
      entryPoints: ["playwright/platform/web_dialogs_fixture.ts"],
      bundle     : true,
      write      : false,
      target     : "es2022",
      format     : "esm",
      external   : ["fs", "path", "electron"],
    })
  ).outputFiles[0].text;
});

async function openPage(page: Page, opts: { removePickers: boolean }) {
  if (opts.removePickers) {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      delete w.showOpenFilePicker;
      delete w.showSaveFilePicker;
      delete w.showDirectoryPicker;
    });
  }

  await page.route("**/web_dialogs.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: bundle })
  );
  await page.goto(`${PLAYWRIGHT_HOST}/playwright/platform/web_dialogs.html`);
  await page.waitForFunction(() => window.webDialogs !== undefined);
}

test("a file filter gets one dot in front of each extension", async ({ page }) => {
  await openPage(page, { removePickers: false });

  const types = await page.evaluate(() =>
    window.webDialogs.getWebFilters([
      { name: "Paint", mime: "application/x-octet-stream", extensions: [".pxpaint", "png"] },
    ])
  );

  expect(types).toEqual([
    { description: "Paint", accept: { "application/x-octet-stream": [".pxpaint", ".png"] } },
  ]);
});

test("a cancelled open picker rejects its promise", async ({ page }) => {
  await openPage(page, { removePickers: false });

  const outcome = await page.evaluate(async () => {
    (window as unknown as Record<string, unknown>).showOpenFilePicker = () =>
      Promise.reject(new DOMException("The user aborted a request.", "AbortError"));

    try {
      await window.webDialogs.platform.showOpenDialog("Open");
      return "resolved";
    } catch (error) {
      return (error as DOMException).name;
    }
  });

  expect(outcome).toBe("AbortError");
});

test("a cancelled save picker rejects its promise", async ({ page }) => {
  await openPage(page, { removePickers: false });

  const outcome = await page.evaluate(async () => {
    (window as unknown as Record<string, unknown>).showSaveFilePicker = () =>
      Promise.reject(new DOMException("The user aborted a request.", "AbortError"));

    try {
      await window.webDialogs.platform.showSaveDialog("Save", () => new Uint8Array([1]));
      return "resolved";
    } catch (error) {
      return (error as DOMException).name;
    }
  });

  expect(outcome).toBe("AbortError");
});

test("save and writeFile finish only after the file is written and closed", async ({ page }) => {
  await openPage(page, { removePickers: false });

  const log = await page.evaluate(async () => {
    const events: string[] = [];
    const later = (name: string) =>
      new Promise<void>((resolve) =>
        setTimeout(() => {
          events.push(name);
          resolve();
        }, 20)
      );

    const handle = {
      name          : "picture.pxpaint",
      getFile       : () => Promise.resolve(new File([], "picture.pxpaint")),
      createWritable: () =>
        Promise.resolve({
          write: (data: Uint8Array) => later(`write ${data.length}`),
          close: () => later("close"),
        }),
    };
    (window as unknown as Record<string, unknown>).showSaveFilePicker = () =>
      Promise.resolve(handle);

    const { platform } = window.webDialogs;

    // a view over a larger buffer: only its own bytes may be written
    const big = new Uint8Array(100);
    const path = await platform.showSaveDialog("Save", () => big.subarray(10, 13));
    events.push(`saved ${path.filename}`);

    await platform.writeFile(new Uint8Array(5), path, "application/x-octet-stream");
    events.push("written");

    return events;
  });

  expect(log).toEqual(["write 3", "close", "saved picture.pxpaint", "write 5", "close", "written"]);
});

test("without the pickers, save falls back to a download", async ({ page }) => {
  await openPage(page, { removePickers: true });

  const downloadPromise = page.waitForEvent("download");
  const result = await page.evaluate(async () => {
    const { platform, FileDialogArgs } = window.webDialogs;
    const args = new FileDialogArgs();
    args.filters = [
      { name: "Paint", mime: "application/x-octet-stream", extensions: [".pxpaint"] },
    ];

    const big = new Uint8Array(64).fill(7);
    const path = await platform.showSaveDialog("Save", () => big.subarray(0, 4), args);

    let canWrite = true;
    try {
      await platform.writeFile(new Uint8Array(1), path, "application/x-octet-stream");
    } catch {
      canWrite = false;
    }

    return { filename: path.filename, canWrite };
  });

  const download = await downloadPromise;
  const bytes = readFileSync(await download.path());

  expect(download.suggestedFilename()).toBe("untitled.pxpaint");
  expect(Array.from(bytes)).toEqual([7, 7, 7, 7]);
  expect(result).toEqual({ filename: "untitled.pxpaint", canWrite: false });
});

test("without the pickers, open falls back to a file input", async ({ page }) => {
  await openPage(page, { removePickers: true });

  const chooserPromise = page.waitForEvent("filechooser");
  const opened = page.evaluate(async () => {
    const { platform, FileDialogArgs } = window.webDialogs;
    const args = new FileDialogArgs();
    args.filters = [
      { name: "Paint", mime: "application/x-octet-stream", extensions: [".pxpaint"] },
    ];

    const paths = await platform.showOpenDialog("Open", args);
    const data = await platform.readFile(paths[0], "application/x-octet-stream");

    return { name: paths[0].filename, bytes: Array.from(new Uint8Array(data as ArrayBuffer)) };
  });

  const chooser = await chooserPromise;
  expect(await chooser.element().getAttribute("accept")).toBe(".pxpaint");
  await chooser.setFiles({
    name    : "picture.pxpaint",
    mimeType: "application/x-octet-stream",
    buffer  : Buffer.from([1, 2, 3]),
  });

  expect(await opened).toEqual({ name: "picture.pxpaint", bytes: [1, 2, 3] });
});
