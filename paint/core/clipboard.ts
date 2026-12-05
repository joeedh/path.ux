// the one module under which the ops reach the system clipboard; a test replaces the backend

/** Where clipboard text goes. Both calls may fail, as a browser page's often do. */
export interface ClipboardBackend {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

/** The first line of the text a shape copy writes, so a paste knows the text is shapes. */
export const SHAPES_MARKER = "path.ux-paint shapes v1\n";
// the marker's line without its line ending, which may come back as CRLF
const MARKER_LINE = SHAPES_MARKER.trimEnd();

const systemBackend: ClipboardBackend = {
  readText() {
    return navigator.clipboard.readText();
  },
  writeText(text: string) {
    return navigator.clipboard.writeText(text);
  },
};

let backend: ClipboardBackend = systemBackend;
// the last text this app wrote, used when the system clipboard cannot be read
let inApp: string | undefined;

/** Replaces the system clipboard, for a test. With no argument the system's comes back. */
export function setClipboardBackend(next?: ClipboardBackend) {
  backend = next ?? systemBackend;
  inApp = undefined;
}

/** Writes shapes, given as JSON-ready data, to the clipboard and keeps a copy in the app. */
export async function writeShapes(shapes: unknown[]): Promise<void> {
  const text = SHAPES_MARKER + JSON.stringify(shapes);
  inApp = text;
  try {
    await backend.writeText(text);
  } catch (error) {
    console.warn("the system clipboard refused the copy; it is kept in the app", error);
  }
}

/**
 * The shapes on the clipboard as parsed JSON, or undefined when it holds none. The system
 * clipboard wins when it can be read; text without the marker there means no shapes.
 */
export async function readShapes(): Promise<unknown[] | undefined> {
  let text: string | undefined;
  try {
    text = await backend.readText();
  } catch {
    text = inApp;
  }
  return parseShapes(text);
}

function parseShapes(text: string | undefined): unknown[] | undefined {
  const newline = text?.indexOf("\n") ?? -1;
  // the first line, with any carriage return a system clipboard added
  if (
    text === undefined ||
    newline < 0 ||
    text.slice(0, newline).replace(/\r$/, "") !== MARKER_LINE
  ) {
    return undefined;
  }
  try {
    const data: unknown = JSON.parse(text.slice(newline + 1));
    return Array.isArray(data) && data.length > 0 ? data : undefined;
  } catch {
    return undefined;
  }
}
