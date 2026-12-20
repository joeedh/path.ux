import { platform, type PlatformAPI } from "path.ux";

import type { PaintDocument } from "../model/document";
import { drawLayers } from "./view_render";

/** How an export makes its image and writes it. A test replaces it with a stub. */
export interface ExportBackend {
  /** The document as PNG bytes. */
  encode(doc: PaintDocument): Promise<Uint8Array>;
  /**
   * Asks for a file, offering `name`, and writes `data` to it. Resolves with the name it got, or
   * undefined when dismissed.
   */
  save(data: Uint8Array, name: string): Promise<string | undefined>;
}

const PNG_FILTER = { name: "PNG image", mime: "image/png", extensions: ["png"] };

/** The document at its own size: the background and every visible layer, without the pattern. */
export function compositeDocument(doc: PaintDocument): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = doc.width;
  canvas.height = doc.height;

  const g = canvas.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  drawLayers(g, doc);
  return canvas;
}

function encodePNG(doc: PaintDocument): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    compositeDocument(doc).toBlob((blob) => {
      if (!blob) {
        reject(new Error("the image could not be encoded as PNG"));
        return;
      }
      blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, "image/png");
  });
}

// a dismissed dialog rejects with this on every platform
function isCancel(err: unknown) {
  return err === "cancel" || (err instanceof DOMException && err.name === "AbortError");
}

async function savePNG(data: Uint8Array, name: string): Promise<string | undefined> {
  const api = (await platform.getPlatformAsync()) as typeof PlatformAPI;
  try {
    const path = await api.showSaveDialog("Export PNG", () => data, {
      multi          : false,
      addToRecentList: false,
      filters        : [PNG_FILTER],
      defaultPath    : name,
    });
    return path.filename;
  } catch (err) {
    if (isCancel(err)) {
      return undefined;
    }
    throw err;
  }
}

const defaultBackend: ExportBackend = { encode: encodePNG, save: savePNG };
let backend = defaultBackend;

/** Replaces how an export encodes and saves; with no argument, puts the real one back. */
export function setExportBackend(next?: ExportBackend) {
  backend = next ?? defaultBackend;
}

/** Composites the document, encodes it and asks where to save it, offering `name`. */
export async function exportPNG(doc: PaintDocument, name: string): Promise<string | undefined> {
  return backend.save(await backend.encode(doc), name);
}
