import { type DataAPI } from "../path-controller/controller/controller";
import { type KeyMap } from "../path-controller/util/simple_events";
import { MenuBarEditor } from "../simple/menubar";

/** The parts of an area the adapter reads. */
export interface AreaLike extends Element {
  readonly _area_id: number;
  getKeyMaps(): (KeyMap | undefined)[];
  on_keydown?: unknown;
}

/** The parts of an app's context the adapter reads. */
export interface AdapterContext {
  readonly api: DataAPI;
  readonly screen: {
    readonly sareas: Iterable<{ readonly area?: AreaLike | null }>;
    readonly keymap?: KeyMap;
    readonly testAllKeyMaps: boolean;
    completeUpdate?(): void;
  };
}

/** What an editor's class says of it, as `define()` gives it. */
export function areaDef(area: AreaLike): { areaname: string; uiname?: string } {
  return (
    area.constructor as unknown as { define(): { areaname: string; uiname?: string } }
  ).define();
}

/** The areas on the screen, without the menu bar. */
export function editors(ctx: AdapterContext): AreaLike[] {
  const out: AreaLike[] = [];
  for (const sarea of ctx.screen.sareas) {
    if (sarea.area && !(sarea.area instanceof MenuBarEditor)) {
      out.push(sarea.area);
    }
  }
  return out;
}
