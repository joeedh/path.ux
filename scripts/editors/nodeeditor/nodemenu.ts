import type { IContextBase } from "../../core/context_base";
import type { GraphId } from "../../graph/graph_types";
import { GroupNode } from "../../graph/group";
import { proxyEditRefused } from "../../graph/proxies";
import type { NodePropName } from "../../graph/node";
import type { ProxyEditKind } from "../../graph/proxies";
import type { MenuTemplate } from "../../menu/menu_types";
import { PLACEHOLDER_CLASS } from "./editorloader";
import type { NodeFrame } from "./nodeframe";
import type { NodeGraphView } from "./nodegraphview";

export /** The prop key of the frame's prop row under a pointer event, if it sits on one. */
function propRowKey(e: Event): NodePropName | undefined {
  for (const el of e.composedPath()) {
    if (
      el instanceof HTMLElement &&
      (el.classList.contains("nodeeditor-prop-row") || el.classList.contains(PLACEHOLDER_CLASS))
    ) {
      const key = el.dataset.propKey;
      return key === undefined ? undefined : (key as unknown as NodePropName);
    }
  }
  return undefined;
}

/** Deletes one node, named by the node menu rather than the selection. */
async function deleteNode<CTX extends IContextBase>(
  view: NodeGraphView<CTX>,
  nodeId: GraphId
): Promise<void> {
  await view._dispatch({ kind: "deleteNode", graphPath: view.currentGraphPath, nodeId });
  view.syncGraph();
}

/** Duplicates one node, offset from the frame the node menu opened on. */
async function duplicateNode<CTX extends IContextBase>(
  view: NodeGraphView<CTX>,
  frame: NodeFrame<CTX>
): Promise<void> {
  await view._dispatch({
    kind     : "duplicateNode",
    graphPath: view.currentGraphPath,
    nodeId   : frame.node.id,
    x        : frame.node.pos[0] + 20,
    y        : frame.node.pos[1] + 20,
  });
  view.syncGraph();
}

/**
 * The context menu for one node: delete, duplicate, replace; a group adds Edit
 * Group, Show Instance and Ungroup, and any node adds Group Selected while
 * something is selected.
 */
export function nodeMenuTemplate<CTX extends IContextBase>(
  view: NodeGraphView<CTX>,
  frame: NodeFrame<CTX>,
  replace: () => void
): MenuTemplate {
  const nid = frame.node.id;
  const node = frame.node;
  const template: MenuTemplate = [];

  if (node instanceof GroupNode) {
    template.push(
      {
        name    : "Edit Group",
        tooltip:
          node.definition !== undefined
            ? "Open this group's definition; edits there reach every instance"
            : "This group's definition has not loaded, so it cannot be edited here",
        callback: () => void view.enterDefinition(node),
      },
      {
        name    : "Show Instance",
        tooltip : "Look inside this one instance; it takes value edits only",
        callback: () => void view.enterInstance(node),
      },
      {
        name    : "Ungroup",
        tooltip : "Replace this group with a copy of what it contains",
        callback: () => void view.ungroupNode(nid),
      }
    );
  }
  if (view.selection.size > 0) {
    template.push({
      name    : "Group Selected",
      tooltip : "Move the selected nodes into a new group",
      callback: () => void view.groupSelected(),
    });
  }

  const graph = view.currentGraph;
  const allowed = (kind: ProxyEditKind) =>
    graph === undefined || proxyEditRefused(graph, nid, kind) === undefined;
  if (allowed("deleteNode")) {
    template.push({
      name    : "Delete",
      tooltip : "Delete this node",
      callback: () => void deleteNode(view, nid),
    });
  }
  if (allowed("duplicateNode")) {
    template.push({
      name    : "Duplicate",
      tooltip : "Duplicate this node, keeping its overridden values",
      callback: () => void duplicateNode(view, frame),
    });
  }
  if (allowed("replaceNode")) {
    template.push({
      name    : "Replace…",
      id      : "replace",
      tooltip : "Swap this node's type, keeping links where sockets match",
      callback: replace,
    });
  }
  return template;
}
