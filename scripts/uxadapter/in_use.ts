import { type Model } from "../uxmodel/model";
import { instanceId, isInstancedScope } from "./instances";
import { areaDef, editors, type AdapterContext, type AreaLike } from "./read_app";
import { deepContains } from "./snapshot";

/** The area an element lies in, seen through every shadow root. */
export function areaOf(ctx: AdapterContext, target: Element): AreaLike | undefined {
  return editors(ctx).find((area) => deepContains(area, target));
}

/**
 * Tracks the instance in use: the area of an instanced scope that last received input from the
 * person, a pointer press inside it or a key the screen sent to it. It is not the context's idea
 * of the active editor, which follows whichever area pushed its context last.
 */
export class InUseTracker {
  // the last area of each scope that received input, with when it did
  private readonly last = new Map<string, { area: AreaLike; order: number }>();
  private order = 0;

  constructor(private readonly ctx: AdapterContext) {}

  /** The area an input goes to: the one pressed in, or the one the screen sends a key to. */
  areaOf(e: Event): AreaLike | undefined {
    if (e.type === "keydown") {
      const sareas = this.ctx.screen as { sareas: { active?: { area?: AreaLike | null } } };
      return sareas.sareas.active?.area ?? undefined;
    }
    const target = e.composedPath()[0];
    return e.type === "pointerdown" && target instanceof Element
      ? areaOf(this.ctx, target)
      : undefined;
  }

  /** Notes an input, and answers the area it went to, if any. */
  note(e: Event): AreaLike | undefined {
    const area = this.areaOf(e);
    if (area !== undefined) {
      this.last.set(areaDef(area).areaname, { area, order: ++this.order });
    }
    return area;
  }

  /** The instance in use among the instanced scopes of a model, if any received input. */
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

  /** Notes every press and key from now on, ahead of the app. Returns the function that stops it. */
  listen(): () => void {
    const hear = (e: Event) => void this.note(e);
    window.addEventListener("pointerdown", hear, { capture: true });
    window.addEventListener("keydown", hear, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", hear, { capture: true });
      window.removeEventListener("keydown", hear, { capture: true });
    };
  }
}
