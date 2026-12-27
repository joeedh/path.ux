import {
  Area,
  NodeEditor,
  addGroupMenuTemplate,
  addNodeMenuTemplate,
  createMenu,
  nstructjs,
  type IAreaDef,
  type DataAPI,
  type DataStruct,
  type IContextBase,
  type MenuTemplate,
} from "path.ux";

import { registerSection } from "../registry";
import { evaluate } from "./nodes";
import "./nodes";

/** The datapath the context mounts the document's graph at. */
const GRAPH_PATH = "nodegraph";

/** The context members this section reads. */
interface NodeCtx extends IContextBase {
  nodegraph?: import("path.ux").nodegraph.Graph;
  doc?: { groups: { ref: string }[] };
}

/**
 * The node editor of path.ux, hosted on the document's graph. It evaluates the graph after any
 * change, since the library resolves values along links but runs no node.
 */
export class ShowcaseNodeEditor<CTX extends IContextBase = IContextBase> extends NodeEditor<CTX> {
  static define(): IAreaDef {
    return {
      tagname : "showcase-node-editor-x",
      areaname: "showcase_node_editor",
      uiname  : "Node Editor",
      icon    : -1,
    };
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    st.int("_area_id", "areaId", "Area Id").readOnly().noUndo();
    return st;
  }

  init() {
    super.init();

    const add = this.headerRow.menu("Add", []).playwrightId("showcase-add-menu");
    add.template = () => this._addTemplate();
  }

  /** Attaches the editor to the document's graph, again when a load replaces it. */
  override update() {
    super.update();

    const ctx = this.ctx as unknown as NodeCtx | undefined;
    const graph = ctx?.nodegraph;
    if (!graph) {
      return;
    }

    if (graph !== this.view.rootGraph) {
      this.setGraph(graph, GRAPH_PATH);
      evaluate(graph);
      // instances render unresolved until the document's store answers
      void graph.resolveGroups().then(() => {
        evaluate(graph);
        this.view.syncGraph();
      });
    }

    // a value or link edit, an undo and a redo all flag nodes dirty
    if (graph.dirtyNodes.size > 0) {
      evaluate(graph);
      for (const node of [...graph.dirtyNodes]) {
        node.clearDirty();
      }
    }
  }

  private _addTemplate(): MenuTemplate {
    const ctx = this.ctx as unknown as NodeCtx;
    const refs = (ctx.doc?.groups ?? []).map((g) => g.ref);
    const groups = createMenu(
      this.ctx,
      "Group",
      addGroupMenuTemplate(refs, (ref) => void this.view.addGroupAt(ref))
    );
    return [...addNodeMenuTemplate((typeName) => void this.view.addNodeAt(typeName)), groups];
  }
}
ShowcaseNodeEditor.STRUCT =
  nstructjs.inherit(ShowcaseNodeEditor, NodeEditor, "showcase.NodeEditor") +
  `
}
`;
nstructjs.register(ShowcaseNodeEditor);
Area.register(ShowcaseNodeEditor);

registerSection({
  name   : "Node Editor",
  summary: "Node types, sockets, groups and an evaluator, on a graph the document saves",
  doc    : "documentation/NodeEditor.md",
});
