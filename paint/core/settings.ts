import type { DataAPI, DataStruct } from "path.ux";

/** Where the user's settings are kept between runs. The app passes `localStorage`. */
export interface SettingsStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * The store `read` gives, or none when reading it throws, as `window.localStorage` does with site
 * data blocked. The settings then live for the run alone, with a warning.
 */
export function storeOrNone(read: () => SettingsStore): SettingsStore | undefined {
  try {
    return read();
  } catch (error) {
    console.warn("The settings cannot be kept between runs:", error);
    return undefined;
  }
}

/** How many commands can be pinned to the top of the phone's command sheet. */
export const MAX_PINS = 8;

/** The uses of the help picker after which its guide no longer appears by itself. */
export const HELP_USES_KNOWN = 2;

/** The key the settings are stored under, as JSON. */
export const SETTINGS_KEY = "paint.settings";

/**
 * The user's own settings. They belong to the person, not the picture: they are not in the saved
 * file, New and Open leave them alone, and a change of one is no undo step. With a store they are
 * read from it once and written to it at each change; with none they live in memory alone.
 */
export class UserSettings {
  private _brushUndo = false;
  private _pins: string[] = [];
  private _helpUses = 0;

  constructor(private readonly store?: SettingsStore) {
    const stored = readStored(store);
    const isObject = typeof stored === "object" && stored !== null;
    if (isObject && "brushUndo" in stored && typeof stored.brushUndo === "boolean") {
      this._brushUndo = stored.brushUndo;
    }
    if (isObject && "pinnedCommands" in stored && Array.isArray(stored.pinnedCommands)) {
      const paths = stored.pinnedCommands.filter((path) => typeof path === "string");
      this._pins = [...new Set(paths)].slice(0, MAX_PINS);
    }
    if (isObject && "helpUses" in stored && Number.isInteger(stored.helpUses)) {
      this._helpUses = Math.min(Math.max(stored.helpUses as number, 0), HELP_USES_KNOWN);
    }
  }

  /** Whether a change of a brush's settings is an undo step. */
  get brushUndo() {
    return this._brushUndo;
  }

  set brushUndo(value: boolean) {
    if (value === this._brushUndo) {
      return;
    }
    this._brushUndo = value;
    this.write();
  }

  /** The toolpaths of the commands pinned in the phone's command sheet, in the order pinned. */
  get pinnedCommands(): readonly string[] {
    return this._pins;
  }

  /** Pins a command, or takes its pin off. False, with nothing changed, at `MAX_PINS`. */
  togglePin(toolpath: string): boolean {
    const pinned = this._pins.includes(toolpath);
    if (!pinned && this._pins.length >= MAX_PINS) {
      return false;
    }
    this._pins = pinned ? this._pins.filter((p) => p !== toolpath) : [...this._pins, toolpath];
    this.write();
    return true;
  }

  /** The runs of the help picker in which some help was read, counted up to `HELP_USES_KNOWN`. */
  get helpUses(): number {
    return this._helpUses;
  }

  /** Counts a run of the help picker in which some help was read. */
  countHelpUse() {
    if (this._helpUses < HELP_USES_KNOWN) {
      this._helpUses++;
      this.write();
    }
  }

  private write() {
    const stored = {
      brushUndo: this._brushUndo,
      // left out while there are none, as every desktop's are
      ...(this._pins.length > 0 ? { pinnedCommands: this._pins } : undefined),
      ...(this._helpUses > 0 ? { helpUses: this._helpUses } : undefined),
    };
    try {
      this.store?.setItem(SETTINGS_KEY, JSON.stringify(stored));
    } catch (error) {
      // a full or refused store keeps the setting for this run only
      console.warn("paint: the settings could not be stored", error);
    }
  }

  static defineAPI(api: DataAPI): DataStruct {
    const st = api.mapStruct(UserSettings, true);
    st.bool("brushUndo", "brushUndo", "Undo brush changes")
      .description("Whether a change of a brush's settings can be undone")
      .noUndo();
    return st;
  }
}

/** The stored settings as parsed JSON, or undefined when there are none or they do not parse. */
function readStored(store: SettingsStore | undefined): unknown {
  try {
    const text = store?.getItem(SETTINGS_KEY);
    return typeof text === "string" ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}
