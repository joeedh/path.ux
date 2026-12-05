import vm from "node:vm";
import { afterEach, describe, expect, test } from "vitest";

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
