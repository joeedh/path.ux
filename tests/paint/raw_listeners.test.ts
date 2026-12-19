import fs from "fs";
import path from "path";
import { Linter, type Rule } from "eslint";
import tseslint from "typescript-eslint";
import { expect, test } from "vitest";

import noRawInputListeners from "../../buildtools/eslint-rules/no-raw-input-listeners.mjs";

// Acceptance row 14 (documentation/plans/2026-12-09-paint-app-acceptance-results.md): every raw
// listener the lint reports under paint/, each with the declaration that covers it or the reason
// none does. A listener added or removed without this list changing fails the test

const ROOT = path.resolve(__dirname, "../..");

/** Each reported listener, as `file method event`, with what covers it. */
const LISTENERS: Record<string, string> = {
  "editors/canvas/canvas_editor.ts _watchSpace keyup":
    "covered: the handlers declaration for Space on paint_canvas, whose note names this listener",
  "editors/canvas/canvas_view.ts constructor pointermove":
    "not covered: the hover cursor, which house.surfaces-declared counts as code the model cannot read",
  "editors/canvas/canvas_view.ts constructor pointerleave":
    "not covered: the hover's end, counted the same way",
  "editors/canvas/canvas_view.ts constructor wheel":
    "not covered: the wheel zoom, counted the same way",
  "editors/canvas/canvas_view.ts constructor contextmenu":
    "not covered: it only keeps the browser's menu away, counted the same way",
  "editors/layers/layer_list.ts _makeShapeRow pointerenter":
    "not covered: a shape row's hover colour, which is no input of the model",
  "editors/layers/layer_list.ts _makeShapeRow pointerleave": "not covered: the hover colour's end",
  "editors/layers/layer_list.ts _makeShapeRow click":
    "not covered: the shape row is undescribed item:Shape/*, as a family cannot narrow to the shapes of open layers",
  "editors/layers/layer_list.ts _makeCheck click":
    "not covered: the touch shell's check box toggles an undescribed item:Shape/*, as the row's Shift+click does",
  "editors/layers/layer_list.ts _makeDisclosure click":
    "not covered: the disclosure is undescribed disclosure:Layer/*, as only a vector layer with shapes has one",
  "editors/layers/layer_list.ts _makeDisclosure dblclick":
    "not covered: it only keeps a double-click from the row's rename",
  "editors/layers/layer_list.ts _makeRow pointerenter":
    "not covered: a layer row's hover colour, which is no input of the model",
  "editors/layers/layer_list.ts _makeRow pointerleave"     : "not covered: the hover colour's end",
  "editors/layers/layer_list.ts _makeRow click":
    "covered: the family item:Layer/* (layer.set_active)",
  "editors/layers/layer_list.ts _makeToggle click":
    "covered: the families visible:Layer/* and locked:Layer/*",
  "editors/layers/layer_list.ts _makeToggle dblclick":
    "not covered: it only keeps a double-click from the row's rename",
  "editors/layers/layer_list.ts _makeNameEditor keydown":
    "covered: the family name:Layer/*, whose rename field takes Enter and Escape",
  "editors/layers/layer_list.ts _makeNameEditor click":
    "not covered: it only keeps a click in the field from making the layer active",
};

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "dist" || entry.name === "artifacts" ? [] : sources(full);
    }
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

/** The method or function whose body holds `line`: the nearest declaration above it. */
function enclosing(lines: readonly string[], line: number): string {
  for (let i = line - 1; i >= 0; i--) {
    const found = /^ {2}(?:private |static |async |get )*([A-Za-z_]\w*)\s*\(/.exec(lines[i]);
    if (found) {
      return found[1];
    }
  }
  return "(top)";
}

test("each raw listener under paint/ is listed, covered or with the reason it is not", () => {
  const linter = new Linter({ configType: "flat" });
  const config: Linter.Config[] = [
    {
      files          : ["**/*.ts"],
      languageOptions: { parser: tseslint.parser as Linter.Parser },
      plugins: {
        pathux: { rules: { "no-raw-input-listeners": noRawInputListeners as Rule.RuleModule } },
      },
      rules          : { "pathux/no-raw-input-listeners": "warn" },
    },
  ];
  const found: string[] = [];
  for (const file of sources(path.join(ROOT, "paint"))) {
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    const name = path.relative(path.join(ROOT, "paint"), file).split(path.sep).join("/");
    for (const message of linter.verify(text, config, file)) {
      const event = /raw '(\w+)'/.exec(message.message)?.[1];
      expect(event, message.message).toBeDefined();
      found.push(`${name} ${enclosing(lines, message.line - 1)} ${event}`);
    }
  }
  expect(found.sort()).toEqual(Object.keys(LISTENERS).sort());
});
