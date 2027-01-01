import type { IContextBase } from "../../core/context_base";
import type { GraphId } from "../../graph/graph_types";
import type { Node as GraphNode } from "../../graph/node";
import { linkDistance } from "./linkcanvas";
import type { LinkSegment } from "./linkcanvas";
import { socketAnchor, socketRow } from "./nodeframe";
import type { FrameMetrics, NodeFrame } from "./nodeframe";
import type { NodeGraphView } from "./nodegraphview";

/** One link, named by its two endpoints. */
export interface LinkRef {
  srcNode: GraphId;
  srcSocket: string;
  dstNode: GraphId;
  dstSocket: string;
}

/** Screen-pixel radius within which a press picks a link. */
export const LINK_PICK_PX = 18;

/** Identifies a link across a rebuild, for the view's link selection. */
export function linkKey(ref: LinkRef): string {
  return JSON.stringify([ref.srcNode, ref.srcSocket, ref.dstNode, ref.dstSocket]);
}

/** A link and the curve that shows it, in the pan/zoom widget's space. */
export interface ScreenLink {
  ref: LinkRef;
  seg: LinkSegment;
}

/** Finds where every link of the graph on screen runs, from the sockets of the frames. */
export function layoutLinks<CTX extends IContextBase>(view: NodeGraphView<CTX>): ScreenLink[] {
  // metrics() measures every row, so each frame is asked once
  const measured = new Map<NodeFrame<CTX>, FrameMetrics>();
  const metricsOf = (frame: NodeFrame<CTX>) => {
    let m = measured.get(frame);
    if (m === undefined) {
      m = frame.metrics();
      measured.set(frame, m);
    }
    return m;
  };

  const graph = view.currentGraph;
  const links: ScreenLink[] = [];
  const tf = view.panzoom.transform;

  if (graph !== undefined) {
    for (const node of graph.nodes) {
      const dstFrame = view.frames.get(node.id);
      if (dstFrame === undefined) {
        continue;
      }

      for (const key of Object.keys(node.inputs)) {
        const sock = node.inputs[key];
        const dstRow = socketRow(node, "in", key);

        for (const edge of sock.edges) {
          const srcNode = edge.owningNode as GraphNode | undefined;
          if (srcNode === undefined) {
            continue;
          }
          const srcFrame = view.frames.get(srcNode.id);
          const srcRow = socketRow(srcNode, "out", edge.name);
          if (srcFrame === undefined || srcRow < 0 || dstRow < 0) {
            continue;
          }

          const ref: LinkRef = {
            srcNode  : srcNode.id,
            srcSocket: edge.name,
            dstNode  : node.id,
            dstSocket: key,
          };
          const a = tf.project(socketAnchor(metricsOf(srcFrame), "out", srcRow));
          const b = tf.project(socketAnchor(metricsOf(dstFrame), "in", dstRow));
          links.push({
            ref,
            seg: {
              x1      : a[0],
              y1      : a[1],
              x2      : b[0],
              y2      : b[1],
              selected: view.linkSelection.has(linkKey(ref)),
            },
          });
        }
      }
    }
  }

  return links;
}

/** The link nearest to a widget-local point, within LINK_PICK_PX. */
export function pickLink(
  links: readonly ScreenLink[],
  local: readonly [number, number]
): LinkRef | undefined {
  let best: LinkRef | undefined;
  let bestDist = LINK_PICK_PX;

  for (const link of links) {
    const dist = linkDistance(link.seg, local[0], local[1]);
    if (dist <= bestDist) {
      bestDist = dist;
      best = link.ref;
    }
  }
  return best;
}
