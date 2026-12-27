import type { GalleryItem } from "path.ux";

/** How many swatches the gallery holds. Enough that the grid has to virtualize. */
export const SWATCH_COUNT = 240;

const THUMB = 64;

/** The hue of swatch `i`, in degrees. */
export function swatchHue(i: number): number {
  return Math.round((i * 360) / SWATCH_COUNT);
}

function hueName(hue: number): string {
  const names = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"];
  return names[Math.floor(((hue + 22) % 360) / 45)];
}

/** Draws one swatch: a gradient of its hue with a ring, so neighbours are told apart. */
function drawSwatch(i: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = THUMB;
  const g = canvas.getContext("2d")!;
  const hue = swatchHue(i);

  const fill = g.createLinearGradient(0, 0, THUMB, THUMB);
  fill.addColorStop(0, `hsl(${hue} 80% 70%)`);
  fill.addColorStop(1, `hsl(${hue} 80% 35%)`);
  g.fillStyle = fill;
  g.fillRect(0, 0, THUMB, THUMB);

  g.strokeStyle = "rgba(255, 255, 255, 0.8)";
  g.lineWidth = 3;
  g.beginPath();
  g.arc(THUMB / 2, THUMB / 2, 8 + (i % 6) * 3, 0, Math.PI * 2);
  g.stroke();
  return canvas;
}

/**
 * The gallery's items. Each image is a thunk, so a swatch is drawn only when a cell binds it,
 * which for the grid is the few dozen on screen and not all of them.
 */
export function makeSwatches(count = SWATCH_COUNT): GalleryItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id        : `swatch-${i}`,
    label     : `Swatch ${i}`,
    tooltip   : `Swatch ${i}, hue ${swatchHue(i)} degrees`,
    searchTags: [hueName(swatchHue(i))],
    image     : async () => drawSwatch(i),
  }));
}
