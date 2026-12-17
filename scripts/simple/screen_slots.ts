// the screen layouts a file carries, one for each shell; internal, since the simple barrel does
// not re-export this module

import nstructjs from "../path-controller/util/struct";

/** Holds one screen, so that the screen's class is written beside it. */
class ScreenSlotHolder {
  static STRUCT = nstructjs.inlineRegister(
    this,
    `
    simple.ScreenSlotHolder {
      screen : abstract(Object);
    }`
  );

  screen: unknown = undefined;

  loadSTRUCT(reader: nstructjs.StructReader<this>) {
    reader(this);
  }
}

/**
 * Describes a slot string as JSON. A slot carries its own schema and version, so it is read
 * the same way whichever file, format or build later carries it.
 */
interface SlotRecord {
  schema: string;
  version: number;
  json: boolean;
  /** The holder as nstructjs JSON, or its binary bytes in base64. */
  data: unknown;
}

function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    text += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(text);
}

function base64ToBytes(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

/**
 * Writes `screen` as a slot string, with the running schema and `version`, in JSON or binary.
 * An undefined screen gives the empty string, which means no layout.
 */
export function encodeScreenSlot(screen: unknown, version: number, json: boolean): string {
  if (screen === undefined || screen === null) {
    return "";
  }

  const holder = new ScreenSlotHolder();
  holder.screen = screen;

  let data: unknown;
  if (json) {
    data = nstructjs.writeJSON(holder);
  } else {
    const writer = new nstructjs.BinWriter();
    nstructjs.writeObject(writer, holder);
    data = bytesToBase64(writer.toBytes());
  }

  const record: SlotRecord = { schema: nstructjs.write_scripts(), version, json, data };
  return JSON.stringify(record);
}

/**
 * A STRUCT for `schema` whose classes are all plain objects, so that a read walks the bytes and
 * builds nothing: no element, no `loadSTRUCT`, and no class the running build lacks is needed.
 */
function shapeReader(schema: string, version: number): nstructjs.STRUCT {
  const istruct = new nstructjs.STRUCT();
  istruct.parse_structs(schema, undefined, version);

  const nameKey = nstructjs.STRUCT.keywords.name;
  for (const name of Object.keys(istruct.structs)) {
    const plain = class {};
    Object.assign(plain, { [nameKey]: name });
    istruct.struct_cls[name] = plain as unknown as nstructjs.StructableClass;
  }
  return istruct;
}

/** The holder's class in a STRUCT that parsed `ScreenSlotHolder.STRUCT`. */
function holderClass(istruct: nstructjs.STRUCT) {
  const cls = istruct.get_struct_cls("simple.ScreenSlotHolder");
  return cls as unknown as nstructjs.StructableClass<{ screen?: unknown }>;
}

/** Whether `screen` is a screen, not the `EmptyStruct` of a save without one. */
export function holdsScreen(screen: unknown): boolean {
  return (
    typeof screen === "object" &&
    screen !== null &&
    Array.isArray((screen as { sareas?: unknown }).sareas)
  );
}

/**
 * Keeps the screen of a file from before the slots as a slot, as it was written: its JSON, or the
 * bytes of its `screen` field, under the file's own schema. The bytes are cut where the screen
 * ends. Nothing is built and written again, so an editor the running shell does not register,
 * and UI data its areas never applied, are carried through, and the file's document is left
 * behind.
 */
export function legacyScreenSlot(
  schema: string,
  version: number,
  json: boolean,
  screen: unknown
): string {
  const holderSchema = schema + "\n" + ScreenSlotHolder.STRUCT;

  let data: unknown;
  if (json) {
    data = { screen };
  } else {
    // the holder's binary form is its one abstract field, which is the old field's own bytes
    const bytes = screen as Uint8Array;
    const istruct = shapeReader(holderSchema, version);
    const uctx = new nstructjs.unpack_context(version);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    istruct.readObject(view, holderClass(istruct), uctx, version);
    data = bytesToBase64(bytes.subarray(0, uctx.i));
  }

  const record: SlotRecord = { schema: holderSchema, version, json, data };
  return JSON.stringify(record);
}

/**
 * Walks a slot string without building its screen, and says whether it holds one. Throws when
 * the slot will not read, or when a binary slot has bytes past its end.
 */
export function checkScreenSlot(slot: string): boolean {
  const record = JSON.parse(slot) as SlotRecord;
  const istruct = shapeReader(record.schema, record.version);

  let holder;
  if (record.json) {
    holder = istruct.readJSON(record.data as Record<string, unknown>, holderClass(istruct));
  } else {
    const bytes = base64ToBytes(record.data as string);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const uctx = new nstructjs.unpack_context(record.version);
    holder = istruct.readObject(view, holderClass(istruct), uctx, record.version);
    if (uctx.i !== bytes.length) {
      throw new Error(`the layout has ${bytes.length - uctx.i} bytes past its end`);
    }
  }
  return holdsScreen(holder.screen);
}

/** Reads the screen a slot string holds, or undefined for the empty string. */
export function decodeScreenSlot(slot: string): unknown {
  if (slot === "") {
    return undefined;
  }

  const record = JSON.parse(slot) as SlotRecord;
  const istruct = new nstructjs.STRUCT();
  istruct.parse_structs(record.schema, undefined, record.version);

  let holder: ScreenSlotHolder;
  if (record.json) {
    holder = istruct.readJSON(record.data as Record<string, unknown>, ScreenSlotHolder);
  } else {
    const bytes = base64ToBytes(record.data as string);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    holder = istruct.readObject(view, ScreenSlotHolder, undefined, record.version);
  }
  return holder.screen;
}
