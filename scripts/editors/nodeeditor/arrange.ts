import type { IContextBase } from "../../core/context_base";
import type { Graph } from "../../graph/graph";
import type { GraphId, SocketDir } from "../../graph/graph_types";
import type { Node as GraphNode } from "../../graph/node";
import {
  PackNode,
  PackNodeVertex,
  graphGetIslands,
  graphPack,
} from "../../path-controller/util/graphpack";
import type { NodeMove } from "./delegate";
import { socketAnchor, socketRow } from "./nodeframe";
import type { NodeFrame } from "./nodeframe";

/**
 * Packs a graph's nodes with graphpack, one island at a time, and lays the islands out left to
 * right so that they stay disjoint. The solver is randomized.
 */
export function packNodes<CTX extends IContextBase>(
  graph: Graph,
  frames: ReadonlyMap<GraphId, NodeFrame<CTX>>
): NodeMove[] {
  const packs = new Map<GraphId, PackNode>();
  for (const node of graph.nodes) {
    const frame = frames.get(node.id);
    const r = frame?.rect() ?? { x: node.pos[0], y: node.pos[1], width: 140, height: 64 };
    const pn = new PackNode();
    pn.pos.loadXY(r.x, r.y);
    pn.oldpos.load(pn.pos);
    pn.size.loadXY(r.width, r.height);
    packs.set(node.id, pn);
  }

  const relAnchor = (frame: NodeFrame<CTX>, dir: SocketDir, row: number): [number, number] => {
    const m = frame.metrics();
    const a = socketAnchor(m, dir, row);
    return [a[0] - m.x, a[1] - m.y];
  };

  for (const node of graph.nodes) {
    const dstPn = packs.get(node.id)!;
    const dstFrame = frames.get(node.id);

    for (const key of Object.keys(node.inputs)) {
      for (const edge of node.inputs[key].edges) {
        const srcNode = edge.owningNode as GraphNode | undefined;
        const srcPn = srcNode !== undefined ? packs.get(srcNode.id) : undefined;
        if (srcNode === undefined || srcPn === undefined) {
          continue;
        }
        const srcFrame = frames.get(srcNode.id);

        const srcOff =
          srcFrame !== undefined
            ? relAnchor(srcFrame, "out", socketRow(srcNode, "out", edge.name))
            : ([0, 0] as [number, number]);
        const dstOff =
          dstFrame !== undefined
            ? relAnchor(dstFrame, "in", socketRow(node, "in", key))
            : ([0, 0] as [number, number]);

        const v1 = new PackNodeVertex(srcPn, srcOff);
        const v2 = new PackNodeVertex(dstPn, dstOff);
        srcPn.verts.push(v1);
        dstPn.verts.push(v2);
        v1.edges.push(v2);
        v2.edges.push(v1);
      }
    }
  }

  const islands = graphGetIslands([...packs.values()]);
  let cursorX = 0;
  for (const island of islands) {
    graphPack(island, { margin: 20, steps: 8 });
    // graphPack normalizes the island's min corner to the origin.
    let maxX = cursorX;
    for (const pn of island) {
      pn.pos[0] += cursorX;
      maxX = Math.max(maxX, pn.pos[0] + pn.size[0]);
    }
    cursorX = maxX + 40;
  }

  const moves: NodeMove[] = [];
  for (const [nid, pn] of packs) {
    moves.push({ nodeId: nid, x: pn.pos[0], y: pn.pos[1] });
  }
  return moves;
}
