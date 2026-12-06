import { type Model } from "../uxmodel/model";
import { setKeyDispatchProbe, type KeyDispatch } from "../screen/key_probe";
import { instanceId, isInstancedScope } from "./instances";
import { areaDef, editors, type AdapterContext, type AreaLike } from "./read_app";
import { deepContains } from "./snapshot";

/** The area an element lies in, seen through every shadow root. */
export function areaOf(ctx: AdapterContext, target: Element): AreaLike | undefined {
  return editors(ctx).find((area) => deepContains(area, target));
}

/**
 * Tracks the instance in use: the area of an instanced scope the person last worked in. An area
 * is in use after a press in it, a wheel event it handled, or a key its own keymap or key handler
 * took. A modifier alone, a key the screen's keymap took and the pointer passing over do not
 * count. It is not the context's idea of the active editor, which follows whichever area pushed
 * its context last. Where the area used last is gone, no instance is in use; the tracker does not
 * fall back to one used before it.
 */
export class InUseTracker {
  // the last area of each scope in use, with when it came into use
  private readonly last = new Map<string, { area: AreaLike; order: number }>();
  private order = 0;

  constructor(private readonly ctx: AdapterContext) {}

  /** Marks an area in use. */
  mark(area: AreaLike): void {
    this.last.set(areaDef(area).areaname, { area, order: ++this.order });
  }

  /** Notes a press, and answers the area it landed in, which is then in use. */
  notePress(e: Event): AreaLike | undefined {
    const target = e.composedPath()[0];
    const area = target instanceof Element ? areaOf(this.ctx, target) : undefined;
    if (area !== undefined) {
      this.mark(area);
    }
    return area;
  }

  /**
   * Notes a wheel event as it arrives, ahead of the app: its area is in use once the dispatch is
   * over, if a handler took the event.
   */
  noteWheel(e: Event): void {
    const target = e.composedPath()[0];
    const area = target instanceof Element ? areaOf(this.ctx, target) : undefined;
    if (area !== undefined) {
      setTimeout(() => {
        if (e.defaultPrevented) {
          this.mark(area);
        }
      }, 0);
    }
  }

  /** Notes what the screen did with a key: the area whose own keymap or handler took it. */
  noteKey(dispatch: KeyDispatch): AreaLike | undefined {
    const area =
      (dispatch.kind === "keymap" && dispatch.area !== undefined) ||
      (dispatch.kind === "handler" && dispatch.prevented)
        ? (dispatch.area as AreaLike)
        : undefined;
    if (area !== undefined) {
      this.mark(area);
    }
    return area;
  }

  /** The instance in use among the instanced scopes of a model, if any area is. */
  current(model: Model): string | undefined {
    const open = new Set(editors(this.ctx));
    let best: { area: AreaLike; order: number; scope: string } | undefined;
    for (const [scope, entry] of this.last) {
      if (
        isInstancedScope(model, scope) &&
        open.has(entry.area) &&
        entry.order > (best?.order ?? 0)
      ) {
        best = { ...entry, scope };
      }
    }
    return best === undefined ? undefined : instanceId(best.scope, best.area._area_id);
  }

  /**
   * Notes every press, wheel event and key the screen dispatches from now on. Returns the function
   * that stops it. It sets the screen's key probe, so it must not run while a recorder does.
   */
  listen(): () => void {
    const press = (e: Event) => void this.notePress(e);
    const wheel = (e: Event) => this.noteWheel(e);
    window.addEventListener("pointerdown", press, { capture: true });
    window.addEventListener("wheel", wheel, { capture: true, passive: true });
    setKeyDispatchProbe((dispatch) => void this.noteKey(dispatch));
    return () => {
      window.removeEventListener("pointerdown", press, { capture: true });
      window.removeEventListener("wheel", wheel, { capture: true });
      setKeyDispatchProbe(undefined);
    };
  }
}
