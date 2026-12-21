// Colour-space sampling curves and the cached hue and sat/val field images

import * as util from "../../path-controller/util/util";
import { hsv_to_rgb } from "../../path-controller/util/colorutils";

const UPW = 1.25;
const VPW = 0.75;

//*
const sample_rets = new util.cachering<number[]>(() => [0, 0], 64);

export function inv_sample(u: number, v: number): number[] {
  const ret = sample_rets.next();

  ret[0] = Math.pow(u, UPW);
  ret[1] = Math.pow(v, VPW);

  return ret;
}

export function sample(u: number, v: number): number[] {
  const ret = sample_rets.next();

  ret[0] = Math.pow(u, 1.0 / UPW);
  ret[1] = Math.pow(v, 1.0 / VPW);

  return ret;
}

//*/

const fieldrand = new util.MersenneRandom(0);

const huefields: Record<string, HTMLCanvasElement> = {};

export function getHueField(width: number, height: number, dpi: number): HTMLCanvasElement {
  const key = width + ":" + height + ":" + dpi.toFixed(4);

  if (key in huefields) {
    return huefields[key];
  }

  const imageData = new ImageData(width, height);
  const idata = imageData.data;

  for (let i = 0; i < width * height; i++) {
    const ix = i % width;
    const idx = i * 4;

    const rgb = hsv_to_rgb(ix / width, 1, 1);

    idata[idx] = rgb[0] * 255;
    idata[idx + 1] = rgb[1] * 255;
    idata[idx + 2] = rgb[2] * 255;
    idata[idx + 3] = 255;
  }

  //*
  const canvas = document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const g = canvas.getContext("2d")!;
  g.putImageData(imageData, 0, 0);
  //*/

  huefields[key] = canvas;
  return canvas;
}

export interface FieldImage {
  width: number;
  height: number;
  image: ImageData;
  canvas: HTMLCanvasElement;
  scale: number;
  params: {
    box: { x: number; y: number; width: number; height: number };
  };
  x2sat(x: number): number;
  y2val(y: number): number;
  sat2x(s: number): number;
  val2y(v: number): number;
}

const fields: Record<string, FieldImage> = {};

export function getFieldImage(
  fieldsize: number,
  width: number,
  height: number,
  hsva: ArrayLike<number>
): FieldImage {
  fieldrand.seed(0);

  /* render field at half res and upscale via canvas2d */
  const fieldsize2 = fieldsize >> 1;

  const hue = hsva[0];
  const key = fieldsize + ":" + (width >> 1) + ":" + (height >> 1) + ":" + hue.toFixed(5);

  if (key in fields) return fields[key];

  const size2 = fieldsize2;
  const valpow = 0.75;

  const image: FieldImage = {
    width,
    height,
    image : new ImageData(fieldsize2, fieldsize2),
    canvas: null as unknown as HTMLCanvasElement, // assigned below
    scale : 0, // assigned below
    params: {
      box: { x: 0, y: 0, width, height },
    },

    x2sat(x: number) {
      return Math.min(Math.max(x / width, 0), 1);
    },
    y2val(y: number) {
      const yn = 1.0 - Math.min(Math.max(y / height, 0), 1);
      return yn === 0.0 ? 0.0 : yn ** valpow;
    },
    sat2x(s: number) {
      return s * width;
    },
    val2y(v: number) {
      if (v === 0) return height;

      const vp = v ** (1.0 / valpow);
      return (1.0 - vp) * height;
    },
  };

  const idata = image.image.data;
  for (let i = 0; i < idata.length; i += 4) {
    const i2 = i / 4;
    const x = i2 % size2;
    const y = ~~(i2 / size2);

    const v = 1.0 - y / size2;
    const s = x / size2;

    const rgb = hsv_to_rgb(hsva[0], s, v ** valpow);

    idata[i] = rgb[0] * 255;
    idata[i + 1] = rgb[1] * 255;
    idata[i + 2] = rgb[2] * 255;
    idata[i + 3] = 255;
  }

  //*
  const image2 = document.createElement("canvas");
  image2.width = size2;
  image2.height = size2;
  const g = image2.getContext("2d")!;
  g.putImageData(image.image, 0, 0);
  //*/
  image.canvas = image2;
  image.scale = width / size2;

  fields[key] = image;
  return image;
}
