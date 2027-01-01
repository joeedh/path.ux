import type { IContextBase } from "../../core/context_base";
import type { Graph } from "../../graph/graph";
import type { GraphId } from "../../graph/graph_types";
import { GroupNode } from "../../graph/group";
import type { GroupDef } from "../../graph/group";
import type { NodeGraphView } from "./nodegraphview";

/** One step of the view's descent: a group node, and which of its two graphs it leads into. */
export interface DescentEntry {
  nodeId: GraphId;
  into: "instance" | "definition";
}

/** The view state an embedding editor persists: camera plus descent stack. */
export interface NodeGraphViewState {
  pan: [number, number];
  zoom: number;
  descent: DescentEntry[];
}

/**
 * What the view is showing: the root graph, a definition whose edits reach every
 * instance, or one instance shown for its values only. An instance nested inside
 * another instance's copy carries no definition of its own.
 */
export type Level =
  | { kind: "root" }
  | { kind: "definition"; node: GroupNode; ref: string; def: GroupDef }
  | { kind: "instance"; node: GroupNode; ref: string; def: GroupDef | undefined };

/** The text of the pill after the crumb trail, per level kind. */
export const LEVEL_PILL_TEXT = {
  definition: "definition · edits reach every instance",
  instance  : "instance · values only",
} as const;

/**
 * What a definition edit must change for its instances to need reconciling: node
 * identity, sockets and links, plus the exposed rows. Positions are left out, so a
 * drag inside a definition is carried by the exit pass rather than saved per frame.
 */
function definitionSignature(def: GroupDef): string {
  const parts: unknown[] = [];
  for (const n of def.subgraph.nodes) {
    parts.push(n.id, n.def.typeName, n.label ?? "");
    parts.push(Object.keys(n.inputs).join(","), Object.keys(n.outputs).join(","));
    for (const key in n.inputs) {
      for (const e of n.inputs[key].edges) {
        parts.push(`${String(e.owningNode?.id)}:${e.name}>${String(n.id)}:${key}`);
      }
    }
  }
  for (const e of def.exposed) {
    parts.push(e.kind, e.nodeId, e.propKey, e.label);
  }
  return JSON.stringify(parts);
}

/** One resolved step of a descent: the entry, its group node, and the graph it leads into. */
export interface DescentStep {
  entry: DescentEntry;
  node: GroupNode;
  graph: Graph;
}

/** How far a descent resolves. */
export interface DescentWalk {
  steps: DescentStep[];
  complete: boolean;
}

/**
 * Resolves the descent step by step. Stops short where an entry names no group
 * node in its graph, or a definition entry whose instance has not resolved.
 */
export function walkDescent(
  root: Graph | undefined,
  descent: readonly DescentEntry[]
): DescentWalk {
  const steps: DescentStep[] = [];
  let g = root;
  for (const entry of descent) {
    const node = g?.nodeIdMap.get(entry.nodeId);
    if (!(node instanceof GroupNode)) {
      return { steps, complete: false };
    }
    const into = entry.into === "definition" ? node.definition?.subgraph : node.subgraph;
    if (into === undefined) {
      return { steps, complete: false };
    }
    steps.push({ entry, node, graph: into });
    g = into;
  }
  return { steps, complete: true };
}

/** What a walked descent shows. One that stops short reads as the root. */
export function levelOf(walk: DescentWalk): Level {
  const tail = walk.steps[walk.steps.length - 1];
  if (!walk.complete || tail === undefined) {
    return { kind: "root" };
  }
  const node = tail.node;
  if (tail.entry.into === "definition") {
    return { kind: "definition", node, ref: node.ref, def: node.definition! };
  }
  return { kind: "instance", node, ref: node.ref, def: node.definition };
}

/**
 * Saves a view's edited definitions and resolves its group instances. A save-and-resolve pass runs
 * when a definition changes or is left, and when an unresolved instance appears at the root.
 */
export class LevelPasses<CTX extends IContextBase = IContextBase> {
  /** The definition signature the current level was last reconciled at. */
  private signature = "";

  /** Instances a root-level resolve was already attempted for, so a failed load does not retry per notification. */
  private tried = new WeakSet<GroupNode>();

  constructor(private readonly view: NodeGraphView<CTX>) {}

  /** Takes the level on screen as reconciled. */
  entered(): void {
    const level = this.view.currentLevel();
    this.signature = level.kind === "definition" ? definitionSignature(level.def) : "";
  }

  /** The pass in flight, or an already-settled promise. */
  settled(): Promise<void> {
    return this.view.pendingResolve ?? Promise.resolve();
  }

  /** The pass a level being left owes: a definition saves and propagates, anything else owes nothing. */
  leave(): Promise<void> {
    const level = this.view.currentLevel();
    return level.kind === "definition" ? this.run(level) : this.settled();
  }

  /**
   * Saves def through the root graph's groupSaver (when the level is a definition),
   * reconciles every instance through resolveGroups, then repaints and notifies the
   * root path so another view of the same graph redraws too. Passes queue behind one
   * another, so two never interleave; a failure is reported, not thrown.
   */
  run(def?: { ref: string; def: GroupDef }): Promise<void> {
    const root = this.view.rootGraph;
    const ctx = this.view.ctx;
    if (root === undefined || ctx === undefined) {
      return this.settled();
    }

    const run = async () => {
      try {
        if (def !== undefined && root.groupSaver !== undefined) {
          await root.groupSaver(def.ref, def.def);
        }
        await root.resolveGroups();
      } catch (err) {
        console.warn(err instanceof Error ? err.message : String(err));
      }
      if (this.view.rootGraph === root) {
        this.view.syncGraph();
      }
      ctx.api.notifyChange(this.view.graphPath);
    };

    const pass = this.settled().then(run);
    this.view.pendingResolve = pass;
    const clear = () => {
      if (this.view.pendingResolve === pass) {
        this.view.pendingResolve = undefined;
      }
    };
    void pass.then(clear, clear);
    return pass;
  }

  /** Starts the pass the level on screen has come to need, if it has. */
  check() {
    const level = this.view.currentLevel();
    if (level.kind === "definition") {
      const sig = definitionSignature(level.def);
      if (sig !== this.signature) {
        this.signature = sig;
        void this.run(level);
      }
    } else if (level.kind === "root") {
      this.resolveNewInstances();
    }
  }

  private resolveNewInstances() {
    const root = this.view.rootGraph;
    if (root === undefined) {
      return;
    }
    let found = false;
    for (const node of root.nodes) {
      if (
        node instanceof GroupNode &&
        node.ref !== "" &&
        node.definition === undefined &&
        !this.tried.has(node)
      ) {
        this.tried.add(node);
        found = true;
      }
    }
    if (found) {
      void this.run();
    }
  }
}
