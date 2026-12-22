/**
 * The test host's tab layout. It is mounted with `mount()`, so a browser test runs the JSX
 * front end. Tabs that the markup cannot express are filled through `ref` callbacks.
 */

import { jsx } from "../../scripts/pathux";
import type { Container, UIBase } from "../../scripts/pathux";

export interface HostPageRefs {
  // a custom tag types as UIBase in JSX, so the consumer narrows it
  themeEditor: (ed: UIBase) => void;
  eventStrip: (con: Container) => void;
  galleryTab: (tab: Container) => void;
  richTextTab: (tab: Container) => void;
  markdownTab: (tab: Container) => void;
}

export function HostPage(refs: HostPageRefs) {
  return (
    <tabs pos="left" style="overflow-y : scroll">
      <tab label="Theme" data-testid="tab-theme">
        <theme-editor-x ref={refs.themeEditor}></theme-editor-x>
      </tab>
      <tab label="Tab" data-testid="tab-tab" showLabel="true">
        <panel label="Panel" closed="false" path="data" showLabel="true">
          <strip mode="vertical" showLabel="true">
            <prop path="angle1" />
            <prop path="angle2" />
          </strip>
          <prop path="vector_test" />
          <column>
            <pathlabel path="vector_test[0]" />
            <pathlabel path="vector_test[1]" />
          </column>
          <row>
            <pathlabel path="vector_test[2]" />
            <pathlabel path="vector_test[3]" />
          </row>
          <strip ref={refs.eventStrip} />
        </panel>
      </tab>
      <tab label="Curve Mapping" data-testid="tab-curve-mapping">
        <prop path="data.curvemap" />
      </tab>
      <tab label="Gallery" ref={refs.galleryTab} data-testid="tab-gallery" />
      <tab label="Rich Text" ref={refs.richTextTab} data-testid="tab-richtext" />
      <tab label="Markdown" ref={refs.markdownTab} data-testid="tab-markdown" />
      <tab label="Last Command" data-testid="tab-last-command">
        <last-tool-panel-x />
      </tab>
    </tabs>
  );
}
