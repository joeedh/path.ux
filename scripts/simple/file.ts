import nstructjs from "../path-controller/util/struct";

import { UIBase } from "../core/ui_base";
import { contextWrangler } from "../screen/area_wrangler";

export class FileHeader {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
    simple.FileHeader {
      magic         : static_string[4];
      version_major : short;
      version_minor : short;
      version_micro : short;
      flags         : short;
      schema        : string;
    }
  `
  );

  [key: string]: unknown;

  magic: string;
  flags: number;
  version_major: number;
  version_minor: number;
  version_micro: number;
  schema: string;

  constructor(version?: number[], magic = "", flags = 0) {
    this.magic = magic;
    this.flags = flags;
    this.version_major = version ? version[0] : 0;
    this.version_minor = version ? version[1] : 0;
    this.version_micro = version ? version[2] : 0;
    this.schema = nstructjs.write_scripts();
  }

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
  }
}

export class FileFull extends FileHeader {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
    FileFull {
      objects : array(abstract(Object));
      screen  : abstract(Object);
    }`
  );

  objects: unknown[];
  screen: unknown;

  constructor(version?: number[], magic?: string, flags?: number) {
    super(version, magic, flags);
    this.objects = [];
  }
}

interface FileArgsInit {
  ext?: string;
  magic?: string;
  doScreen?: boolean;
  resetOnLoad?: boolean;
  useJSON?: boolean;
  version?: number | number[];
  fileFlags?: number;
}

export class FileArgs {
  ext: string;
  magic: string;
  doScreen: boolean;
  resetOnLoad: boolean;
  useJSON: boolean;
  version: number | number[];
  fileFlags: number;
  fromFileOp: boolean;

  constructor(args: FileArgsInit = {}) {
    this.ext = args.ext || ".data";
    this.magic = args.magic || "STRT";
    this.doScreen = args.doScreen !== undefined ? args.doScreen : true;
    this.resetOnLoad = args.resetOnLoad !== undefined ? args.resetOnLoad : true;
    this.useJSON = args.useJSON !== undefined ? args.useJSON : false;
    this.version = args.version !== undefined ? args.version : 0;
    this.fileFlags = args.fileFlags !== undefined ? args.fileFlags : 0;
    this.fromFileOp = false; /* SimpleSaveOp and SimpleOpenOp set this to true */
  }
}

export class EmptyStruct {
  static STRUCT = nstructjs.inlineRegister(this, `EmptyStruct {}`);
  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
  }
}

export function saveFile(
  appstate: { saveFilesInJSON?: boolean; screen: unknown },
  args: FileArgsInit,
  objects: unknown[]
) {
  if (args.useJSON === undefined) {
    args.useJSON = appstate.saveFilesInJSON;
  }

  const fargs = new FileArgs(args);

  let version: number | number[] = fargs.version;
  if (typeof version === "number") {
    if (version === Math.floor(version)) {
      version = [version, 0, 0];
    } else {
      const major = ~~version;
      const minor = ~~(Math.fract(version) * 10.0);
      const micro = (Math.fract(version) - minor) * 100.0;

      version = [major, minor, micro];
    }
  }

  const file = new FileFull(version, fargs.magic, fargs.fileFlags);

  if (fargs.doScreen) {
    file.screen = appstate.screen;
  } else {
    file.screen = new EmptyStruct();
  }

  for (const ob of objects) {
    file.objects.push(ob);
  }

  if (fargs.useJSON) {
    return nstructjs.writeJSON(file);
  } else {
    const writer = new nstructjs.BinWriter();
    nstructjs.writeObject(writer, file);
    // finish() is a view over a larger buffer, and a save path may write a view's whole buffer
    return writer.toBytes();
  }
}

/** Whether `data` is an ArrayBuffer from any realm; Node's under NW.js fails `instanceof`. */
function isArrayBuffer(data: unknown): data is ArrayBuffer {
  return (
    data instanceof ArrayBuffer || Object.prototype.toString.call(data) === "[object ArrayBuffer]"
  );
}

/** The bytes of a binary file as a DataView, keeping the offset of any view it was given. */
function toDataView(data: unknown): DataView {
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
function asBytes(data: unknown): Uint8Array | undefined {
  if (isArrayBuffer(data) || ArrayBuffer.isView(data) || Array.isArray(data)) {
    const view = toDataView(data);
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  return undefined;
}

const OPEN_BRACE = 0x7b;
// space, tab, carriage return and line feed
const WHITE_SPACE = new Set([0x20, 0x09, 0x0d, 0x0a]);

/** Whether `bytes` hold JSON text: after a byte-order mark and white space, a "{". */
function bytesAreJSON(bytes: Uint8Array): boolean {
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    i = 3;
  }
  while (i < bytes.length && WHITE_SPACE.has(bytes[i])) {
    i++;
  }
  // a binary file starts with its four-byte magic, which is never "{"
  return bytes[i] === OPEN_BRACE;
}

/**
 * The file in the form its format reads: a DataView for a binary file, a parsed object for a
 * JSON one. The format is read from the data, so a file loads whatever `useJSON` says.
 */
function readFormat(data: unknown): { json: boolean; data: unknown } {
  if (typeof data === "string") {
    return { json: true, data: JSON.parse(data) };
  }

  const bytes = asBytes(data);
  if (bytes === undefined) {
    // an object a caller already parsed
    return { json: true, data };
  }
  if (bytesAreJSON(bytes)) {
    return { json: true, data: JSON.parse(new TextDecoder().decode(bytes)) };
  }
  return { json: false, data: toDataView(data) };
}

/** The single number nstructjs takes as a file version, as its own file helper computes it. */
function fileVersionInt(header: FileHeader): number {
  return nstructjs.filehelper.versionToInt([
    header.version_major,
    header.version_minor,
    header.version_micro,
  ]);
}

type LoadedArea = {
  afterSTRUCT(): void;
  on_fileload(isActiveEditor: boolean): void;
};

type LoadedScreen = {
  ctx: unknown;
  sareas: { area?: LoadedArea; editors: LoadedArea[] }[];
  afterSTRUCT(): void;
  listen(): void;
};

/**
 * Loads a file saved by `saveFile`. It reads either format, binary or JSON, whatever
 * `args.useJSON` and the app's `saveFilesInJSON` say.
 */
export function loadFile(appstate: any, args: FileArgsInit, data: unknown) {
  const fargs = new FileArgs(args);
  const format = readFormat(data);
  data = format.data;

  let header: FileHeader;

  if (!format.json) {
    header = nstructjs.readObject(data as DataView, FileHeader) as FileHeader;
  } else {
    header = nstructjs.readJSON(data as Record<string, unknown>, FileHeader) as FileHeader;
  }

  if (header.magic !== fargs.magic) {
    throw new Error("invalid file");
  }

  const version = fileVersionInt(header);
  const istruct = new nstructjs.STRUCT();
  istruct.parse_structs(header.schema, undefined, version);

  let ret: FileFull;

  if (!format.json) {
    ret = istruct.readObject(data as DataView, FileFull, undefined, version);
  } else {
    ret = istruct.readJSON(data as Record<string, unknown>, FileFull);
  }

  if (fargs.resetOnLoad) {
    (appstate as { reset(): void }).reset();
  }

  if (fargs.doScreen) {
    const screen = appstate.screen as { unlisten(): void; remove(): void } | undefined;
    if (screen) {
      screen.unlisten();
      screen.remove();
    }

    (ret.screen as { ctx: unknown }).ctx = appstate.ctx;

    const screenClass = appstate.screenClass as { define(): { tagname: string } };
    if (!(ret.screen instanceof (screenClass as unknown as new (...args: unknown[]) => unknown))) {
      const newScreen = UIBase.createElement(screenClass.define().tagname) as UIBase;
      newScreen.ctx = appstate.ctx as typeof newScreen.ctx;

      for (const sarea of (ret.screen as LoadedScreen).sareas) {
        newScreen.appendChild(sarea as unknown as Node);
      }

      ret.screen = newScreen;
    }

    appstate.screen = ret.screen;

    // context getters must not find an editor of the screen just replaced
    contextWrangler.reset();

    const loaded = ret.screen as LoadedScreen;
    document.body.appendChild(ret.screen as Node);
    loaded.listen();

    loaded.afterSTRUCT();
    for (const sarea of loaded.sareas) {
      for (const area of sarea.editors) {
        area.on_fileload(area === sarea.area);
      }
    }
  }

  return ret;
}
