// @vitest-environment node
import path from "node:path";
import { build } from "esbuild";
import { expect, test } from "vitest";

// A cycle of imports runs one of its modules before the modules it needs, and which one depends on
// where the app enters. esbuild drops type-only imports, so its metafile holds the edges that run

const root = path.resolve(import.meta.dirname, "../..");

type Graph = ReadonlyMap<string, readonly string[]>;

/** The groups of files that import each other in a circle, each sorted (Tarjan's algorithm). */
function findCycles(graph: Graph): string[][] {
  const order = new Map<string, number>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (file: string): number => {
    const own = order.size;
    let lowest = own;
    order.set(file, own);
    stack.push(file);
    for (const next of graph.get(file) ?? []) {
      if (!order.has(next)) {
        lowest = Math.min(lowest, visit(next));
      } else if (stack.includes(next)) {
        lowest = Math.min(lowest, order.get(next)!);
      }
    }
    if (lowest === own) {
      const group = stack.splice(stack.indexOf(file));
      if (group.length > 1 || graph.get(file)?.includes(file)) {
        cycles.push(group.sort());
      }
    }
    return lowest;
  };

  for (const file of graph.keys()) {
    if (!order.has(file)) visit(file);
  }
  return cycles;
}

test("the finder reports each circle once and nothing else", () => {
  const graph = new Map([
    ["entry", ["a", "leaf"]],
    ["a", ["b"]],
    ["b", ["c", "leaf"]],
    ["c", ["a"]],
    ["self", ["self"]],
    ["leaf", []],
  ]);
  expect(findCycles(graph)).toEqual([["a", "b", "c"], ["self"]]);
});

test("no module of the library, the ux entries or paint imports itself through others", async () => {
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: [
      "scripts/pathux.ts",
      "scripts/uxadapter/index.ts",
      "scripts/uxmodel/index.ts",
      "paint/app.ts",
    ],
    bundle       : true,
    write        : false,
    metafile     : true,
    format       : "esm",
    outdir       : "unused",
    packages     : "external",
    external     : ["electron", "fs", "path", "child_process"],
    logLevel     : "error",
  });
  const graph = new Map(
    Object.entries(metafile.inputs).map(([file, input]) => [
      file,
      input.imports.filter((i) => !i.external).map((i) => i.path),
    ])
  );
  expect(graph.size).toBeGreaterThan(300);
  expect(findCycles(graph)).toEqual([]);
});
