// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { findFreePort } from "../../../buildtools/uxmodel/port.ts";
import { startServer } from "../../../buildtools/uxmodel/serve.ts";

/** One request, with the path sent as written (a client library would tidy `..` away). */
function get(
  port: number,
  target: string
): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .request({ host: "localhost", port, path: target }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            type  : String(res.headers["content-type"]),
            body,
          })
        );
      })
      .on("error", reject)
      .end();
  });
}

describe("serve.ts", () => {
  let dir = "";
  let server: http.Server | undefined;
  let port = 0;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-serve-"));
    fs.mkdirSync(path.join(dir, "root/sub"), { recursive: true });
    fs.writeFileSync(path.join(dir, "root/app.js"), "export {}");
    fs.writeFileSync(path.join(dir, "root/sub/index.html"), "<p>hi</p>");
    fs.writeFileSync(path.join(dir, "secret.txt"), "outside");
    port = (await findFreePort()) ?? 0;
    server = startServer(path.join(dir, "root"), port);
    await new Promise((resolve) => server?.once("listening", resolve));
  });
  afterEach(async () => {
    await new Promise((resolve) => server?.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("serves a file with its type, and a folder's index", async () => {
    const js = await get(port, "/app.js?x=1");
    expect(js).toMatchObject({ status: 200, type: "application/javascript", body: "export {}" });
    expect((await get(port, "/sub/")).body).toBe("<p>hi</p>");
  });

  test("answers /__ready with 200 even when the root has no index page", async () => {
    expect(await get(port, "/__ready")).toMatchObject({ status: 200, body: "ready" });
    expect((await get(port, "/")).status).toBe(404);
  });

  test("answers 404 for a file that is not there", async () => {
    expect((await get(port, "/nope.js")).status).toBe(404);
  });

  test("refuses a path that leaves the root", async () => {
    for (const target of ["/../secret.txt", "/%2e%2e/secret.txt", "/sub/../../secret.txt"]) {
      const got = await get(port, target);
      expect([403, 404]).toContain(got.status);
      expect(got.body).not.toBe("outside");
    }
  });
});
