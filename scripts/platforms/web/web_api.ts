import { PlatformAPI, isMimeText } from "../platform_base";
import { saveFile } from "../../path-controller/util/html5_fileapi";

import { FileDialogArgs, FilePath } from "../platform_base";

import { mimeMap } from "../platform_base";

interface FileFilter {
  name: string;
  mime?: string;
  extensions: string[];
}

/** A filter as callers give it: a full filter, or a bare list of extensions. */
type FilterArg = FileFilter | string[];

/** Every filter as a full one, since the other platforms also accept a bare extension list. */
function normalFilters(filters: FilterArg[] = []): FileFilter[] {
  return filters.map((f) => (Array.isArray(f) ? { name: "", extensions: f } : f));
}

/** The parts of the File System Access API this backend uses. */
interface WritableFileStream {
  write(data: unknown): Promise<void>;
  close(): Promise<void>;
}

interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<WritableFileStream>;
}

interface PickerWindow {
  showOpenFilePicker?(options: unknown): Promise<FileHandle[]>;
  showSaveFilePicker?(options: unknown): Promise<FileHandle>;
}

function pickerWindow() {
  return window as unknown as PickerWindow;
}

/** An extension with exactly one leading dot, whether it was given with one or not. */
function dotted(ext: string) {
  return "." + ext.replace(/^\.+/, "");
}

export function getWebFilters(filters: FilterArg[] = []) {
  const types: { description: string; accept: Record<string, string[]> }[] = [];

  for (const item of normalFilters(filters)) {
    let mime = item.mime;
    const exts: string[] = [];

    for (const ext0 of item.extensions) {
      const ext = dotted(ext0);
      if (ext.toLowerCase() in mimeMap) {
        mime = mime !== undefined ? mime : (mimeMap as Record<string, string>)[ext.toLowerCase()];
      }

      exts.push(ext);
    }

    if (!mime) {
      mime = "application/x-octet-stream";
    }

    types.push({
      description: item.name,
      accept: {
        [mime]: exts,
      },
    });
  }

  return types;
}

/** The `accept` attribute of a file input for the given filters. */
function acceptFromFilters(filters: FilterArg[] = []) {
  const exts = new Set<string>();
  for (const item of normalFilters(filters)) {
    for (const ext of item.extensions) {
      exts.add(dotted(ext));
    }
  }
  return Array.from(exts).join(",");
}

/** The first extension of the first filter, for naming a download. */
function firstExtension(filters: FilterArg[] = []) {
  const ext = normalFilters(filters)[0]?.extensions[0];
  return ext ? dotted(ext) : "";
}

/**
 * Picks files with a hidden `<input type="file">`, for a browser without
 * `showOpenFilePicker`. Rejects with "cancel" when the picker is dismissed.
 */
function pickWithInput(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise<File[]>((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.style.display = "none";
    input.multiple = multiple;
    if (accept) {
      input.accept = accept;
    }

    const finish = () => input.remove();

    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);
      finish();
      if (files.length === 0) {
        reject("cancel");
      } else {
        resolve(files);
      }
    });
    input.addEventListener("cancel", () => {
      finish();
      reject("cancel");
    });

    document.body.appendChild(input);
    input.click();
  });
}

/** The name a save offers: the last part of `defaultPath`, or "untitled" with the first filter's extension. */
function saveName(args: FileDialogArgs): string {
  const name = args.defaultPath?.split(/[\\/]/).pop();
  return name || "untitled" + firstExtension(normalFilters(args.filters as FilterArg[]));
}

/** Writes data to a file handle, finishing only once the file is closed. */
async function writeToHandle(handle: FileHandle, data: unknown) {
  const writable = await handle.createWritable();
  await writable.write(data);
  await writable.close();
}

export class platform extends PlatformAPI {
  static showOpenDialog(title: string, args = new FileDialogArgs()): Promise<FilePath[]> {
    const win = pickerWindow();

    if (!win.showOpenFilePicker) {
      return pickWithInput(acceptFromFilters(args.filters), args.multi).then((files) =>
        files.map((file) => new FilePath(file, file.name))
      );
    }

    return win
      .showOpenFilePicker({ multiple: args.multi, types: getWebFilters(args.filters) })
      .then((handles) => handles.map((handle) => new FilePath(handle, handle.name)));
  }

  /** A handle from the old download fallback has nothing to write through. */
  static canWriteFile(handle: FilePath): boolean {
    const fileHandle = handle?.data as FileHandle | undefined;
    return typeof fileHandle?.createWritable === "function";
  }

  /** Writes to a file handle from a picker. A downloaded file has none, and is refused. */
  static writeFile(data: ArrayBuffer | Uint8Array | string, handle: FilePath, mime: string) {
    const fileHandle = handle?.data as FileHandle | undefined;

    if (typeof fileHandle?.createWritable !== "function") {
      return Promise.reject(new Error("this file cannot be written to in a browser"));
    }

    return writeToHandle(fileHandle, data).then(() => handle);
  }

  static showSaveDialog(
    title: string,
    savedata_cb: () => unknown,
    args = new FileDialogArgs()
  ): Promise<FilePath> {
    const win = pickerWindow();

    if (!win.showSaveFilePicker) {
      return this.showSaveDialog_old(title, savedata_cb, args);
    }

    const options = { types: getWebFilters(args.filters), suggestedName: saveName(args) };
    return win.showSaveFilePicker(options).then(async (handle) => {
      await writeToHandle(handle, savedata_cb());
      return new FilePath(handle, handle.name);
    });
  }

  /**
   * Saves by downloading, for a browser without `showSaveFilePicker`. The FilePath it
   * resolves with holds no handle, so the file cannot be written to again.
   */
  static showSaveDialog_old(
    title: string,
    savedata_cb: () => unknown,
    args = new FileDialogArgs()
  ): Promise<FilePath> {
    return new Promise<FilePath>((accept, reject) => {
      const filters = normalFilters(args.filters as FilterArg[]);
      const name = saveName(args);
      const mime = filters[0]?.mime ?? "application/x-octet-stream";

      try {
        saveFile(savedata_cb() as BlobPart, name, [], mime);
      } catch (error) {
        reject(error);
        return;
      }

      accept(new FilePath(undefined, name));
    });
  }

  /** Reads a file from a picker's handle, or from a File the fallback input gave. */
  static async readFile(path: FilePath, mime = ""): Promise<string | ArrayBuffer> {
    if (mime === "") {
      mime = path.filename;
      let i = mime.length - 1;

      while (i > 0 && mime[i] !== ".") {
        i--;
      }

      mime = mime.slice(i, mime.length).trim().toLowerCase();
      if (mime in mimeMap) {
        mime = (mimeMap as Record<string, string>)[mime];
      }
    }

    const source = path.data as FileHandle | Blob;
    const file = source instanceof Blob ? source : await source.getFile();

    return isMimeText(mime) ? file.text() : file.arrayBuffer();
  }
}
