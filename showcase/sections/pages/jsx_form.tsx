import { jsx } from "path.ux";

/** The same form as the xmlpage template, written as JSX. `mount` compiles it to that template. */
export function JsxForm() {
  return (
    <column>
      <panel label="JSX" closed="false">
        <prop path="doc.formName" />
        <prop path="doc.formCount" />
        <prop path="doc.formEnabled" />
      </panel>
    </column>
  );
}
