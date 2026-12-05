// Telling a saved file's format from its bytes. Internal: the simple barrel does not re-export
// this module, so nothing here becomes public API

/** Whether `data` is an ArrayBuffer from any realm; Node's under NW.js fails `instanceof`. */
export function isArrayBuffer(data: unknown): data is ArrayBuffer {
  return (
    data instanceof ArrayBuffer || Object.prototype.toString.call(data) === "[object ArrayBuffer]"
  );
}

/** The bytes of a binary file as a DataView, keeping the offset of any view it was given. */
export function toDataView(data: unknown): DataView {
  if (data instanceof DataView) {
    return data;
  }
  if (Array.isArray(data)) {
    return new DataView(new Uint8Array(data as number[]).buffer);
  }
  if (isArrayBuffer(data)) {
    return new DataView(data);
  }
  // a Uint8Array, or Node's Buffer, which is one
  if (ArrayBuffer.isView(data)) {
    return new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  throw new Error("a binary file must be an ArrayBuffer, a typed array or a DataView");
}

/** The bytes of `data` when it is a binary form, or undefined for a string or an object. */
export function asBytes(data: unknown): Uint8Array | undefined {
  if (isArrayBuffer(data) || ArrayBuffer.isView(data) || Array.isArray(data)) {
    const view = toDataView(data);
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  return undefined;
}

const OPEN_BRACE = 0x7b;
// space, tab, carriage return and line feed
const WHITE_SPACE = new Set([0x20, 0x09, 0x0d, 0x0a]);
const BOM = "﻿";

/** Whether `bytes` begin with the four characters of `magic`, as a binary save writes them. */
function startsWithMagic(bytes: Uint8Array, magic: string): boolean {
  if (bytes.length < magic.length) {
    return false;
  }
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

/** Whether `bytes` hold JSON text: after a byte-order mark and white space, a "{". */
function bytesAreJSON(bytes: Uint8Array): boolean {
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    i = 3;
  }
  while (i < bytes.length && WHITE_SPACE.has(bytes[i])) {
    i++;
  }
  return bytes[i] === OPEN_BRACE;
}

/** JSON text parsed, after any byte-order mark, with an error that says what the file is. */
function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text.startsWith(BOM) ? text.slice(BOM.length) : text);
  } catch (err) {
    throw new Error("the file is not valid JSON: " + (err as Error).message, { cause: err });
  }
}

export type FileFormat = { json: true; data: unknown } | { json: false; data: DataView };

/**
 * The file in the form its format reads: a DataView for a binary file, a parsed object for a
 * JSON one. Bytes that start with `magic` are binary, whatever else they look like; other bytes
 * are JSON when they look like it, and refused otherwise.
 */
export function readFormat(data: unknown, magic: string): FileFormat {
  if (typeof data === "string") {
    return { json: true, data: parseJSON(data) };
  }

  const bytes = asBytes(data);
  if (bytes === undefined) {
    // an object a caller already parsed
    return { json: true, data };
  }
  if (bytes.length === 0) {
    throw new Error("the file is empty");
  }
  if (startsWithMagic(bytes, magic)) {
    return { json: false, data: toDataView(data) };
  }
  if (bytesAreJSON(bytes)) {
    return { json: true, data: parseJSON(new TextDecoder().decode(bytes)) };
  }
  throw new Error(`the file is not one this app saved: it does not start with "${magic}"`);
}

/**
 * The data a file read as bytes is handed on as: text when it is JSON, as a text read would
 * have given it, and the bytes otherwise.
 */
export function asLoadedData(data: unknown, magic: string): unknown {
  const bytes = asBytes(data);
  if (bytes === undefined || bytes.length === 0 || startsWithMagic(bytes, magic)) {
    return data;
  }
  return bytesAreJSON(bytes) ? new TextDecoder().decode(bytes) : data;
}
