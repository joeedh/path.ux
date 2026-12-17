import nstructjs from "../path-controller/util/struct";

import { UIBase } from "../core/ui_base";
import { contextWrangler } from "../screen/area_wrangler";
import { readFormat, type FileFormat } from "./file_format";
import {
  checkScreenSlot,
  decodeScreenSlot,
  encodeScreenSlot,
  holdsScreen,
  legacyScreenSlot,
} from "./screen_slots";
import { isMobileUI } from "../config/const";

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
      objects       : array(abstract(Object));
      screen        : abstract(Object);
      desktopScreen : string;
      mobileScreen  : string;
    }`
  );

  objects: unknown[];
  /** The layout of a file saved before the two slots, read as the desktop one. */
  screen: unknown;
  /** The desktop shell's layout as a slot string, or the empty string for none. */
  desktopScreen = "";
  /** The touch shell's layout as a slot string, or the empty string for none. */
  mobileScreen = "";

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

/** What `saveFile` and `loadFile` read and write on the app state. */
interface FileAppState {
  saveFilesInJSON?: boolean;
  screen: unknown;
  /** The other shell's layout, carried through as it was read (see `AppState.clearOtherScreen`). */
  otherScreen?: string;
}

/**
 * Saves the running shell's screen into its own slot and carries the other slot through as it
 * was read. A save without `doScreen` writes both slots empty.
 */
export function saveFile(appstate: FileAppState, args: FileArgsInit, objects: unknown[]) {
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

  // the old field stays for reading; a build from before the slots finds no screen in it
  file.screen = new EmptyStruct();

  if (fargs.doScreen) {
    const running = encodeScreenSlot(
      appstate.screen,
      nstructjs.filehelper.versionToInt(version),
      fargs.useJSON
    );
    const other = appstate.otherScreen ?? "";
    file.desktopScreen = isMobileUI() ? other : running;
    file.mobileScreen = isMobileUI() ? running : other;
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

/** A file as `readFull` reads it. */
interface ReadFile {
  file: FileFull;
  /** Whether the file is from before the slots, with its one screen in `screen`. */
  legacy: boolean;
  /** Where a legacy binary file's `screen` field starts, when that field was not read. */
  screenAt: number;
}

/**
 * The whole file, read with the schema it was saved with, each object once. With `skipOldScreen`
 * a file from before the slots is read without its `screen` field, which is then never built, and
 * `screenAt` says where that field's bytes start.
 */
function readFull(format: FileFormat, magic: string, skipOldScreen: boolean): ReadFile {
  try {
    const header = format.json
      ? (nstructjs.readJSON(format.data as Record<string, unknown>, FileHeader) as FileHeader)
      : (nstructjs.readObject(format.data, FileHeader) as FileHeader);

    if (header.magic !== magic) {
      throw new Error(`the file is not one this app saved: its magic is not "${magic}"`);
    }

    const version = fileVersionInt(header);
    const istruct = new nstructjs.STRUCT();
    istruct.parse_structs(header.schema, undefined, version);

    // a file from before the slots ends with its screen
    const stt = istruct.get_struct("FileFull");
    const legacy = stt.fields.length > 0 && stt.fields[stt.fields.length - 1].name === "screen";
    if (legacy && skipOldScreen) {
      stt.fields = stt.fields.slice(0, -1);
    }

    const uctx = new nstructjs.unpack_context(version);
    const file = format.json
      ? istruct.readJSON(format.data as Record<string, unknown>, FileFull)
      : istruct.readObject(format.data, FileFull, uctx, version);
    return { file, legacy, screenAt: uctx.i };
  } catch (err) {
    // a binary read runs off the end of a file cut short
    if (err instanceof RangeError) {
      throw new Error("the file ends early, so it may have been cut short", { cause: err });
    }
    throw err;
  }
}

/** A file's two layouts: the running shell's screen, read, and the other shell's slot. */
interface ScreenSlots {
  running: unknown;
  other: string;
}

/** The other shell's slot, or the empty string, with a warning, when it will not read. */
function checkedOther(slot: string, shell: string): string {
  try {
    if (slot === "" || checkScreenSlot(slot)) {
      return slot;
    }
    console.warn(`the file's ${shell} layout holds no screen, so it is dropped`);
  } catch (err) {
    console.warn(`the file's ${shell} layout could not be read, so it is dropped`, err);
  }
  return "";
}

/**
 * The other shell's slot from a file from before the slots, whose one screen is the desktop
 * layout. Its bytes are taken as they were written, never built here. A file whose screen field
 * holds no screen gives the empty string. Since that field ends the file, a read that runs off
 * its end means the file was cut short, which refuses it.
 */
function legacyOther(read: ReadFile, format: FileFormat, version: number): string {
  let slot: string;
  try {
    const view = format.data as DataView;
    const screen = format.json
      ? (format.data as { screen?: unknown }).screen
      : new Uint8Array(
          view.buffer,
          view.byteOffset + read.screenAt,
          view.byteLength - read.screenAt
        );
    slot = legacyScreenSlot(read.file.schema, version, format.json, screen);
    if (checkScreenSlot(slot)) {
      return slot;
    }
  } catch (err) {
    if (err instanceof RangeError) {
      throw new Error("the file ends early, so it may have been cut short", { cause: err });
    }
    console.warn("the file's desktop layout could not be read, so it is dropped", err);
  }
  return "";
}

/**
 * Reads the running shell's layout out of a file, and checks the other shell's slot without
 * building it. A layout that will not read is warned about and left out: the running shell keeps
 * its current screen, and the other slot is saved empty. A check load (no `doScreen`) decodes
 * neither, since a bad layout no longer refuses a file. A file from before the slots has its one
 * screen as the desktop layout: the desktop shell has read it with the file, and the touch shell
 * keeps its bytes, checked even by a check load, since they end the file.
 */
function readScreenSlots(
  read: ReadFile,
  format: FileFormat,
  version: number,
  doScreen: boolean
): ScreenSlots {
  const file = read.file;
  const mobile = isMobileUI();
  if (read.legacy) {
    return mobile
      ? { running: undefined, other: legacyOther(read, format, version) }
      : { running: holdsScreen(file.screen) ? file.screen : undefined, other: "" };
  }
  if (!doScreen) {
    return { running: undefined, other: "" };
  }

  const shell = mobile ? "touch" : "desktop";
  let running: unknown;
  try {
    running = decodeScreenSlot(mobile ? file.mobileScreen : file.desktopScreen);
    if (running !== undefined && !holdsScreen(running)) {
      running = undefined;
      throw new Error("it holds no screen");
    }
  } catch (err) {
    console.warn(`the file's ${shell} layout could not be read, so the current one is kept`, err);
  }
  const other = checkedOther(
    mobile ? file.desktopScreen : file.mobileScreen,
    mobile ? "desktop" : "touch"
  );
  return { running, other };
}

/**
 * Loads a file saved by `saveFile`. It reads either format, binary or JSON, whatever
 * `args.useJSON` and the app's `saveFilesInJSON` say.
 *
 * With `doScreen`, the running shell's slot replaces the screen. A file with nothing in that
 * slot keeps the current screen, and its areas still hear `on_fileload`.
 */
export function loadFile(appstate: any, args: FileArgsInit, data: unknown) {
  const fargs = new FileArgs(args);
  const format = readFormat(data, fargs.magic);
  const read = readFull(format, fargs.magic, isMobileUI());
  const ret = read.file;
  const slots = readScreenSlots(read, format, fileVersionInt(ret), fargs.doScreen);

  if (fargs.resetOnLoad) {
    (appstate as { reset(): void }).reset();
  }

  if (fargs.doScreen) {
    (appstate as FileAppState).otherScreen = slots.other;
  }
  const running = fargs.doScreen ? slots.running : undefined;

  if (fargs.doScreen && running === undefined) {
    // context getters may still hold areas of the screen as it was before the load
    contextWrangler.reset();

    const current = appstate.screen as LoadedScreen | undefined;
    for (const sarea of current?.sareas ?? []) {
      for (const area of sarea.editors) {
        area.on_fileload(area === sarea.area);
      }
    }
  } else if (fargs.doScreen) {
    ret.screen = running;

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
    (appstate as { setupScreen?(screen: unknown): void }).setupScreen?.(ret.screen);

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
