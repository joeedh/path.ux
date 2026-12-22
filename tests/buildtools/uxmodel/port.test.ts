// @vitest-environment node
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { findFreePort, portFree, servesCheckout } from "../../../buildtools/uxmodel/port.ts";

const RUN_DIR = "run";

/** Listens on a free port on one address, resolving the port. */
function listen(server: net.Server, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port: 0, host }, () => resolve((server.address() as net.AddressInfo).port));
  });
}

const close = (server: net.Server) => new Promise<void>((resolve) => server.close(() => resolve()));

describe("the port probe", () => {
  const servers: net.Server[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(close));
  });

  test("a server on ::1 only makes the port busy", async () => {
    const server = net.createServer();
    servers.push(server);
    let port: number;
    try {
      port = await listen(server, "::1");
    } catch {
      return; // no IPv6 on this machine
    }
    expect(await portFree(port)).toBe(false);
  });

  test("a server on 127.0.0.1 only makes the port busy", async () => {
    const server = net.createServer();
    servers.push(server);
    expect(await portFree(await listen(server, "127.0.0.1"))).toBe(false);
  });

  test("a closed port is free, and the search finds it", async () => {
    const server = net.createServer();
    const port = await listen(server, "127.0.0.1");
    await close(server);
    expect(await portFree(port)).toBe(true);
    expect(await findFreePort(port, 1)).toBe(port);
  });
});

describe("servesCheckout", () => {
  let root = "";
  let server: http.Server | null = null;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "uxmodel-port-"));
  });
  afterEach(async () => {
    if (server) await close(server);
    server = null;
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** A server on localhost answering each request with `answer`. */
  async function serve(answer: (url: string) => { status: number; body: string }) {
    server = http.createServer((req, res) => {
      const { status, body } = answer(req.url ?? "");
      res.writeHead(status);
      res.end(body);
    });
    return listen(server, "localhost");
  }

  test("a server that serves the checkout's files answers with the token", async () => {
    const port = await serve((url) => ({
      status: 200,
      body  : fs.readFileSync(path.join(root, url), "utf8"),
    }));
    expect(await servesCheckout(root, RUN_DIR, port)).toBe(true);
    expect(fs.existsSync(path.join(root, RUN_DIR, "server-id.txt"))).toBe(false);
  });

  test("a wrong token is another checkout", async () => {
    const port = await serve(() => ({ status: 200, body: "0123" }));
    expect(await servesCheckout(root, RUN_DIR, port)).toBe(false);
  });

  test("a 404 is another checkout", async () => {
    const port = await serve(() => ({ status: 404, body: "" }));
    expect(await servesCheckout(root, RUN_DIR, port)).toBe(false);
  });
});
