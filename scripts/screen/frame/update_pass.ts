import { PackFlags, UIBase } from "../../core/ui_base";
import { DataPathError } from "../../path-controller/controller";
import * as util from "../../path-controller/util/util";
import type { Screen } from "../FrameManager";
import { Area } from "../ScreenArea";

type AnyScreen = Screen<any, any>;

/** Counts the calls to `purgeUpdateStack`; a pass begun before the last one ends when it resumes. */
let purges = 0;

/** Ends the update pass in progress on every screen. */
export function purgeUpdateStack() {
  purges++;
}

/** On the stack of a pass, marks where the children of a widget end. */
const SCOPE_POP = Symbol("scope pop");
/** On the stack of a pass, marks where the contents of an area end. */
const AREA_CTX_POP = Symbol("area pop");

/** Logs what a widget's update threw in the timed pass, except a data path error. */
export function reportUpdateError(error: unknown) {
  if (!(error instanceof DataPathError)) {
    util.print_stack(error);
    console.log("error in update_intern tasklet");
  }
}

/** The update passes of one screen, of which one is in progress at a time. */
export class UpdatePass {
  /** Counts the passes begun, so a paused pass can tell that another has begun since. */
  private begun = 0;

  constructor(private screen: AnyScreen) {}

  /** Ends the pass in progress. */
  purge() {
    this.begun++;
  }

  /**
   * Updates every widget of the screen and `popups`, pausing whenever 20 ms have passed. Each
   * widget whose copy of the screen's CSS has another hash than `cssTextHash` gets `cssText`.
   */
  *steps(
    popups: UIBase[],
    cssText: string,
    cssTextHash: ReturnType<typeof util.strhash>,
    onError: (error: unknown) => void
  ): Generator<undefined, void, unknown> {
    const { screen } = this;
    const pass = ++this.begun;
    const purge = purges;
    const ended = () => this.begun !== pass || purges !== purge;

    const ctx = screen.ctx;

    const scopestack = [];
    const areastack: Area[] = [];
    // a tile updates its children and the pass visits them again, so one fault throws twice
    const reported = new Set<string>();

    let t = util.time_ms();
    const stack: any[] = [screen, ...popups];

    try {
      while (stack.length > 0) {
        const n = stack.pop();

        if (n === SCOPE_POP) {
          scopestack.pop();
          continue;
        } else if (n === AREA_CTX_POP) {
          areastack.pop()!.pop_ctx_active(true);
          continue;
        }

        if (n instanceof Area) {
          areastack.push(n);
          n.push_ctx_active(true);
          stack.push(AREA_CTX_POP);
        }

        if (!n.hidden && n !== screen && n instanceof UIBase) {
          if (!n._ctx) {
            n._ctx = ctx;
          }

          if (n._screenStyleUpdateHash !== cssTextHash) {
            n._screenStyleTag.textContent = cssText;
            n._screenStyleUpdateHash = cssTextHash;
          }

          if (scopestack.length > 0 && scopestack[scopestack.length - 1]) {
            n.parentWidget = scopestack[scopestack.length - 1];
          }

          try {
            n.update();
          } catch (error) {
            const message = String(error);
            if (!reported.has(message)) {
              reported.add(message);
              onError(error);
            }
          }
          if (ended()) {
            // the update ran a complete pass of its own, or purged this one
            return;
          }
        }

        if (util.time_ms() - t > 20) {
          // what runs during the pause must not find this pass's areas active
          const paused = areastack.splice(0);
          for (let i = paused.length - 1; i >= 0; i--) {
            paused[i].pop_ctx_active(true);
          }
          yield;
          if (ended()) {
            return;
          }
          for (const area of paused) {
            areastack.push(area);
            area.push_ctx_active(true);
          }
          t = util.time_ms();
        }

        for (const n2 of n.childNodes) {
          if (!(n2 instanceof UIBase) || !(n2.packflag & PackFlags.NO_UPDATE)) {
            stack.push(n2);
          }
        }

        if (n.shadow === undefined) {
          continue;
        }

        for (const n2 of n.shadow.childNodes) {
          if (!(n2 instanceof UIBase) || !(n2.packflag & PackFlags.NO_UPDATE)) {
            stack.push(n2);
          }
        }

        if (n instanceof UIBase) {
          if (!(n.packflag & PackFlags.NO_UPDATE)) {
            scopestack.push(n);
            stack.push(SCOPE_POP);
          }
        }
      }
    } finally {
      while (areastack.length > 0) {
        areastack.pop()!.pop_ctx_active(true);
      }
    }
  }
}

/** Numbers every visible widget on the screen for the tab key, in tree order. */
export function calcTabOrder(screen: AnyScreen) {
  screen.needsTabRecalc = false;
  screen.tabRecalcTime = screen.tabRecalcLimit = 0;

  const nodes: any[] = [];
  const visit: Record<string, number> = {};

  const rec = (n: any) => {
    let bad = n.tabIndex < 0 || n.tabIndex === undefined || n.tabIndex === null;
    bad = bad || !(n instanceof UIBase);

    if (n._id in visit || n.hidden) {
      return;
    }

    visit[n._id] = 1;

    if (!bad) {
      n.__pos = n.getClientRects()[0];
      if (n.__pos) {
        nodes.push(n);
      }
    }

    n._forEachChildWidget((n2: any) => {
      rec(n2);
    });
  };

  for (const sarea of screen.sareas) {
    rec(sarea);
  }

  for (const popup of screen._popups) {
    rec(popup);
  }

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i as unknown as keyof typeof nodes] as unknown as any;
    n.tabIndex = i + 1;
  }
}
