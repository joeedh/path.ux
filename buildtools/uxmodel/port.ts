import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

// Choosing a port, and telling this checkout's server from another's. pnpm serv listens on
// localhost, which resolves to ::1 here, so a bind test alone passes while it holds the port

/** The first port searched when no --port is given. */
export const FIRST_PORT = 5070;

// the ports Chromium refuses to load from (net/base/port_util.cc) at 1024 and above; 5060 and
// 5061 are SIP's, which is why the search starts at 5070
const CHROMIUM_UNSAFE = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
]);

/** Whether Chromium would refuse to load a page from the port (ERR_UNSAFE_PORT). */
export function chromiumRefuses(port: number): boolean {
  return port < 1024 || CHROMIUM_UNSAFE.has(port);
}

/** Resolves true when something accepts a connection on host:port. */
function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (busy: boolean) => {
      socket.destroy();
      resolve(busy);
    };
    socket.setTimeout(1000, () => done(true));
    socket.once("connect", () => done(true));
    // refused, or no such address (a machine without IPv6)
    socket.once("error", () => done(false));
  });
}

function bindable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "localhost", exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

/** Whether nothing answers on the port on either loopback address, and it can be bound. */
export async function portFree(port: number): Promise<boolean> {
  const [v6, v4] = await Promise.all([answers("::1", port), answers("127.0.0.1", port)]);
  return !v6 && !v4 && (await bindable(port));
}

/** Whether anything answers on the port. */
export async function portAnswers(port: number): Promise<boolean> {
  const [v6, v4] = await Promise.all([answers("::1", port), answers("127.0.0.1", port)]);
  return v6 || v4;
}

/** The first free port from `start`, searching `count` ports. */
export async function findFreePort(start = FIRST_PORT, count = 100): Promise<number | null> {
  for (let port = start; port < start + count; port++) {
    if (!chromiumRefuses(port) && (await portFree(port))) return port;
  }
  return null;
}

/** GETs a path from localhost:port, resolving its status and body, or null when it fails. */
export function httpGet(
  port: number,
  urlPath: string,
  timeout = 3000
): Promise<{ status: number; body: string } | null> {
  return new Promise((resolve) => {
    const req = http.get({ host: "localhost", port, path: urlPath, timeout }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      res.on("error", () => resolve(null));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

/**
 * Whether the server on the port serves this checkout: a random token is written under the
 * checkout and fetched back through the port, which only this checkout's server can answer.
 */
export async function servesCheckout(root: string, runDir: string, port: number): Promise<boolean> {
  const token = crypto.randomBytes(16).toString("hex");
  // a file per call, since the paint specs' workers check at once
  const name = `server-id-${token}.txt`;
  const file = path.join(root, runDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token);
  try {
    const got = await httpGet(port, `/${runDir}/${name}`);
    return got !== null && got.status === 200 && got.body.trim() === token;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** The pids netstat lists as listening on the port for one protocol. */
function netstatPids(proto: "TCP" | "TCPv6", port: number): number[] {
  return execFileSync("netstat", ["-ano", "-p", proto], { encoding: "utf8" })
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter((cols) => cols[3] === "LISTENING" && cols[1]?.endsWith(`:${port}`))
    .map((cols) => Number(cols[4]));
}

/** The pids listening on a port, read from netstat or lsof; empty when neither says. */
export function listeningPids(port: number): number[] {
  try {
    if (process.platform === "win32") {
      return [...new Set([...netstatPids("TCP", port), ...netstatPids("TCPv6", port)])];
    }
    const out = execFileSync("lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
    return out.split(/\s+/).filter(Boolean).map(Number);
  } catch {
    return [];
  }
}
