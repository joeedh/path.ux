import type { RasterLayer } from "../model/layer";

interface CacheEntry {
  canvas: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  revision: number;
}

// keyed by the layer object, so a new document never meets an old document's cache
const caches = new WeakMap<RasterLayer, CacheEntry>();

/**
 * The canvas that holds a raster layer's pixels, shared by every view. When the layer's
 * revision has moved it copies the layer's dirty rectangle in and clears it.
 */
export function layerCanvas(layer: RasterLayer, width: number, height: number): HTMLCanvasElement {
  let entry = caches.get(layer);
  const fits = entry?.canvas.width === width && entry.canvas.height === height;

  if (!entry || !fits) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    entry = { canvas, g: canvas.getContext("2d")!, revision: -1 };
    caches.set(layer, entry);
    layer.markAllDirty(width, height);
  }

  if (entry.revision !== layer.revision) {
    const d = layer.dirty;
    if (d && d.x2 > d.x1 && d.y2 > d.y1 && layer.pixels.length === width * height * 4) {
      // the model always allocates its own buffer, never a view into another
      const pixels = layer.pixels as Uint8ClampedArray<ArrayBuffer>;
      const image = new ImageData(pixels, width, height);
      entry.g.putImageData(image, 0, 0, d.x1, d.y1, d.x2 - d.x1, d.y2 - d.y1);
    }

    layer.dirty = undefined;
    entry.revision = layer.revision;
  }

  return entry.canvas;
}
