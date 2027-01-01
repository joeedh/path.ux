import type { IContextBase } from "../../core/context_base";
import type { GraphId } from "../../graph/graph_types";
import type { GraphContext } from "./delegate";
import type { NodeGraphView } from "./nodegraphview";

export type ViewGraphContext<CTX extends IContextBase> = CTX & GraphContext;

/** The app's context with a view's selection calls added, which its graph edits run in. */
export function wrapGraphContext<CTX extends IContextBase>(
  view: NodeGraphView<CTX>,
  ctx: any
): ViewGraphContext<CTX> {
  const handlers = {
    toLocked:
      view.ctx.toLocked !== undefined
        ? () => {
            return wrapGraphContext(view, view.ctx.toLocked!());
          }
        : undefined,
    selectNodes: (ids: GraphId[]) => {
      for (const id of ids) {
        view.selection.add(id);
      }
    },
    deselectNodes: (ids: GraphId[]) => {
      for (const id of ids) {
        view.selection.delete(id);
      }
    },
    selectLinks: (ids: string[]) => {
      for (const id of ids) {
        view.linkSelection.add(id as string);
      }
    },
    deselectLinks: (ids: string[]) => {
      for (const id of ids) {
        view.linkSelection.delete(id as string);
      }
    },
    clearSelection: () => {
      view.selection.clear();
      view.linkSelection.clear();
    },
    selectAll: () => {
      // TODO: links? not sure

      const currentGraph = view.currentGraph;
      if (currentGraph === undefined) {
        return;
      }
      view.selection.clear();
      for (const node of currentGraph.nodes) {
        view.selection.add(node.id);
      }
    },
  };

  return new Proxy(ctx, {
    get: (target: any, prop: string | symbol) => {
      if (prop in handlers) {
        return (handlers as any)[prop];
      }
      return target[prop];
    },
    set: (target: any, prop: string | symbol, value: any) => {
      if (prop in handlers) {
        return false;
      }
      target[prop] = value;
      return true;
    },
  }) as unknown as ViewGraphContext<CTX>;
}
