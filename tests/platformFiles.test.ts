import vm from "node:vm";
import { afterEach, describe, expect, test, vi } from "vitest";

import { platform as NWJSPlatform } from "../scripts/platforms/nwjs/nwjs_api";
import { platform as WebPlatform } from "../scripts/platforms/web/web_api";
import { FilePath } from "../scripts/platforms/platform_base";

// What the platforms promise the simple framework's file ops about reading and writing

describe("web: canWriteFile", () => {
  test("a file from a picker can be written, and a downloaded one cannot", () => {
    const picked = new FilePath({ createWritable: async () => ({}) }, "picked.data");
    const downloaded = new FilePath(undefined, "downloaded.data");

    expect(WebPlatform.canWriteFile(picked)).toBe(true);
    expect(WebPlatform.canWriteFile(downloaded)).toBe(false);
  });

  test("a write to a downloaded file is refused, as canWriteFile said", async () => {
    const downloaded = new FilePath(undefined, "downloaded.data");

    await expect(WebPlatform.writeFile("text", downloaded, "text/plain")).rejects.toThrow(
      "cannot be written"
    );
  });
});

describe("web: the name a save offers", () => {
  const picker = window as { showSaveFilePicker?: unknown };
  const filters = [{ name: "File", mime: "application/x-octet-stream", extensions: [".pxpaint"] }];
  const args = (defaultPath?: string) => ({
    multi          : false,
    addToRecentList: false,
    defaultPath,
    filters,
  });
  const names: [string | undefined, string][] = [
    ["sketch.pxpaint", "sketch.pxpaint"],
    ["/home/me/sketch.pxpaint", "sketch.pxpaint"],
    ["C:\\pictures\\sketch.pxpaint", "sketch.pxpaint"],
    [undefined, "untitled.pxpaint"],
    ["", "untitled.pxpaint"],
  ];

  afterEach(() => {
    delete picker.showSaveFilePicker;
    vi.restoreAllMocks();
  });

  test.each(names)("a download of %s is named %s", async (from, name) => {
    const downloads: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloads.push(this.download);
    });
    const path = await WebPlatform.showSaveDialog("Save As", () => "data", args(from));
    expect(downloads).toEqual([name]);
    expect(path.filename).toBe(name);
  });

  test.each(names)("the save picker given %s suggests %s", async (from, name) => {
    const written: unknown[] = [];
    const handle = {
      name          : "chosen.pxpaint",
      createWritable: async () => ({
        write: async (data: unknown) => written.push(data),
        close: async () => {},
      }),
    };
    const show = vi.fn(async (_options: unknown) => handle);
    picker.showSaveFilePicker = show;
    const path = await WebPlatform.showSaveDialog("Save As", () => "data", args(from));
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: name }));
    expect(written).toEqual(["data"]);
    expect(path.filename).toBe("chosen.pxpaint");
  });
});

describe("NW.js: readFile", () => {
  const global = globalThis as { require?: unknown };
  const saved = global.require;

  afterEach(() => {
    global.require = saved;
  });

  test("bytes come back in the page's own ArrayBuffer, not Node's", async () => {
    // Node's Buffer lives in another realm under NW.js, as a vm context's does here
    const foreign = vm.runInNewContext("new Uint8Array([1, 2, 3, 250])") as Uint8Array;
    expect(foreign.buffer instanceof ArrayBuffer).toBe(false);
    global.require = (mod: string) => {
      expect(mod).toBe("fs");
      return { readFileSync: () => foreign };
    };

    const data = await NWJSPlatform.readFile(
      new FilePath("/files/a.data", "a.data"),
      "application/x-octet-stream"
    );

    expect(data).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(data as ArrayBuffer))).toEqual([1, 2, 3, 250]);
  });
});
