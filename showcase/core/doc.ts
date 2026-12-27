import { simple, nstructjs, nodegraph, Vector4, type DataAPI, type DataStruct } from "path.ux";

import {
  StoredGroup,
  SCALE_OFFSET,
  bindGroupStore,
  makeScaleOffset,
} from "../sections/nodeeditor/groups";
import { makeStartGraph } from "../sections/nodeeditor/start_graph";

/** The values of the Forms section's mode enum. */
export const FormModes = { Fast: 0, Balanced: 1, Precise: 2 } as const;

/**
 * The document the showcase saves. Each section adds the fields it needs, so a section's
 * state survives Save and Open like any app's would.
 */
export class ShowcaseDoc extends simple.DataModel {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
showcase.ShowcaseDoc {
  title  : string;
  groups : array(showcase.StoredGroup);
  graph  : pathux.Graph;
  depToggle : bool;
  depTarget : float;
  depColor  : vec4;
  richText     : string;
  markdown     : string;
  formName     : string;
  formCount    : int;
  formStrength : float;
  formMode     : int;
  formEnabled  : bool;
  formColor    : vec4;
}
`
  );

  title = "Untitled showcase";
  /** The node editor's group definitions. The graph's store seams read and write this list. */
  groups: StoredGroup[] = [];
  /** The node editor's graph. */
  graph: nodegraph.Graph = new nodegraph.Graph();
  /** The Dependencies section: a switch, a slider and a color the widgets there follow. */
  depToggle = true;
  depTarget = 50;
  depColor = new Vector4([0.2, 0.5, 0.9, 1]);
  /** The Rich Text section: one field in the plain format, one in markdown. */
  richText = "Edit this text. Select a word and press Ctrl+B.";
  markdown = "# Notes\n\nA *bound* markdown field. Its value is the **source**.\n";
  /** The Forms section. */
  formName = "Sample";
  formCount = 3;
  formStrength = 0.5;
  formMode: number = FormModes.Balanced;
  formEnabled = true;
  formColor = new Vector4([0.9, 0.4, 0.2, 1]);

  static create() {
    const doc = new ShowcaseDoc();
    doc.groups.push(new StoredGroup(SCALE_OFFSET, makeScaleOffset()));
    doc.graph = makeStartGraph(doc.groups);
    bindGroupStore(doc.graph, doc.groups);
    return doc;
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
    // the seams are functions, so a graph read from a file has none
    bindGroupStore(this.graph, this.groups);
  }

  static defineAPI(_api: DataAPI, st: DataStruct) {
    st.string("title", "title", "Title");
    st.bool("depToggle", "depToggle", "Show details");
    st.float("depTarget", "depTarget", "Target").range(0, 100).noUnits();
    st.color4("depColor", "depColor", "Color");

    const rich = st.textblock("richText", "richText", "Plain Text");
    rich.data.text.ui.richText = true;
    const markdown = st.textblock("markdown", "markdown", "Markdown");
    markdown.data.text.ui.richText = true;
    markdown.data.text.richTextFormat = "markdown";

    st.string("formName", "formName", "Name");
    st.int("formCount", "formCount", "Count").range(0, 20);
    st.float("formStrength", "formStrength", "Strength").range(0, 1).noUnits();
    st.enum("formMode", "formMode", FormModes, "Mode");
    st.bool("formEnabled", "formEnabled", "Enabled");
    st.color4("formColor", "formColor", "Color");
    return st;
  }
}
simple.DataModel.register(ShowcaseDoc);
