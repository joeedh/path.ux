import { simple } from "path.ux";

import { ShowcaseContext } from "./context";
import { ShowcaseDoc } from "./doc";
import { AboutEditor } from "../sections/about/about";

const FILE_VERSION: [number, number, number] = [0, 0, 1];

/** Finds the document among the objects a loaded file holds. */
function readDoc(file: { objects: unknown[] }): ShowcaseDoc {
  const doc = file.objects.find((ob) => ob instanceof ShowcaseDoc);
  if (!doc) {
    throw new Error("the file holds no document");
  }
  return doc;
}

/** Owns the document and the file format. Every section reads the document through the context. */
export class ShowcaseAppState extends simple.AppState {
  doc = ShowcaseDoc.create();

  constructor() {
    super(ShowcaseContext);

    this.fileMagic = "SHWC";
    this.fileVersion = [...FILE_VERSION];
    this.fileExt = "showcase";
    this.defaultEditorClass = AboutEditor;
  }

  override saveFileSync(_objects: unknown[] | undefined, args: Record<string, unknown> = {}) {
    return super.saveFileSync([this.doc], args);
  }

  override loadFileSync(data: unknown, args: Record<string, unknown> = {}) {
    const file = super.loadFileSync(data, args);
    this.doc = readDoc(file);
    return file;
  }

  override createNewFile() {
    this.doc = ShowcaseDoc.create();
    this.reset();
  }
}
