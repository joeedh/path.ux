import { afterEach, describe, expect, test, vi } from "vitest";
import {
  ensureMeta,
  PathToolMeta,
  StdUXMeta,
  type MetaOwner,
} from "../scripts/core/base/ui_meta_tags";
import { helpText, pickDescribed } from "../scripts/screen/tooltip_viewer";
import "../scripts/pathux";

// what the help picker shows for a control: its meta tag's lines, or else its title

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function control(title: string) {
  const elem = document.createElement("div");
  elem.title = title;
  document.body.appendChild(elem);
  return elem;
}

describe("helpText", () => {
  test("a tag with a description shows it", () => {
    const elem = control("Title");
    ensureMeta(elem as MetaOwner, StdUXMeta).description = "Paints with the brush";
    expect(helpText(elem, undefined)).toBe("Paints with the brush");
  });

  test("an enabled control whose tag holds only a refusal shows its title", () => {
    const elem = control("Title");
    ensureMeta(elem as MetaOwner, StdUXMeta).refusal = { reason: "No layer" };
    expect(helpText(elem, undefined)).toBe("Title");
  });

  test("a disabled control shows why it refuses", () => {
    const elem = control("Title");
    const tag = ensureMeta(elem as MetaOwner, StdUXMeta);
    tag.description = "Deletes the layer";
    tag.refusal = { reason: "the last layer stays" };
    tag.enabled = false;
    expect(helpText(elem, undefined)).toBe("Deletes the layer\nUnavailable: the last layer stays");
  });
});

describe("pickDescribed", () => {
  test("passes over a control with nothing to show for one around it that has", () => {
    const outer = control("The panel");
    const inner = document.createElement("div");
    outer.appendChild(inner);
    ensureMeta(inner as MetaOwner, StdUXMeta).refusal = { reason: "No layer" };
    // the walk goes down from the outermost element under the point, through its shadow
    vi.spyOn(document, "elementFromPoint").mockReturnValue(outer);
    Object.assign(outer, { shadow: { elementFromPoint: () => inner } });

    expect(helpText(inner, undefined)).toBe("");
    expect(pickDescribed(0, 0)).toBe(outer);
  });

  test("picks nothing when the only control under the point has nothing to show", () => {
    const elem = document.createElement("div");
    document.body.appendChild(elem);
    ensureMeta(elem as MetaOwner, StdUXMeta).refusal = { reason: "No layer" };
    vi.spyOn(document, "elementFromPoint").mockReturnValue(elem);

    expect(pickDescribed(0, 0)).toBeUndefined();
  });

  test("looks up no hotkey while it walks the controls under the point", () => {
    const outer = control("");
    const inner = document.createElement("div");
    outer.appendChild(inner);
    for (const elem of [outer, inner]) {
      const tag = ensureMeta(elem as MetaOwner, StdUXMeta);
      tag.description = "Paints";
      tag.tools.push(new PathToolMeta("paint.stroke()", undefined, { fullPath: "paint.stroke()" }));
    }
    vi.spyOn(document, "elementFromPoint").mockReturnValue(outer);
    Object.assign(outer, { shadow: { elementFromPoint: () => inner } });

    const getToolPathHotkey = vi.fn(() => "P");
    const ctx = { api: { getToolPathHotkey } } as unknown as Parameters<typeof helpText>[1];
    expect(pickDescribed(0, 0)).toBe(inner);
    expect(getToolPathHotkey).not.toHaveBeenCalled();
    expect(helpText(inner, ctx)).toBe("Paints\nShortcut: P");
    expect(getToolPathHotkey).toHaveBeenCalledTimes(1);
  });
});
