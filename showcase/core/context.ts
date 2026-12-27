import { nodegraph, type DataAPI, type DataStruct } from "path.ux";

import { ShowcaseDoc } from "./doc";
import type { ShowcaseAppState } from "./appstate";

/**
 * The app's context class. The simple framework wraps it and adds `screen`, `api`,
 * `toolstack`, `state` and the message functions.
 */
export class ShowcaseContext {
  declare readonly state: ShowcaseAppState;

  /** The document being edited. */
  get doc(): ShowcaseDoc {
    return this.state.doc;
  }

  /** The node editor's graph, which the document owns. */
  get nodegraph(): nodegraph.Graph {
    return this.state.doc.graph;
  }

  static defineAPI(api: DataAPI, st: DataStruct): DataStruct {
    st.struct("doc", "doc", "Document", api.mapStruct(ShowcaseDoc, true));
    st.struct("nodegraph", "nodegraph", "Node Graph", nodegraph.defineGraphAPI(api));
    return st;
  }
}
