import { AfterAspect } from "../aspect";
import { ToolOp, toolopRefusal, type Refusal } from "../../path-controller/toolsys/toolop";
import type { ToolOpAny } from "../../path-controller/controller/controller_abstract";
import {
  getPathNotifyGen,
  noteFollowedInputMoved,
  setFollowerWake,
} from "../../path-controller/controller/notify_gen";
import { haveModal } from "../../path-controller/util/simple_events";
import type { IContextBase } from "../context_base";
import type { UIBase } from "../ui_base";

// A tool button that greys out while its command refuses. Container.tool attaches it; the switch
// that turns it off for a whole application is Container.toolButtonsFollowCanRun

let following = true;

/** Whether `Container.tool` buttons follow their command's `canRun`, application wide. */
export function toolsFollowCanRun(): boolean {
  return following;
}

export function setToolsFollowCanRun(value: boolean): void {
  following = value;
}

// The connected following buttons, held weakly. The flush walks them and drops each one that was
// collected or left the tree; UIBase.connectedCallback enlists a button again once it is back
const live = new Set<WeakRef<UIBase<IContextBase>>>();
const refOf = new WeakMap<object, WeakRef<UIBase<IContextBase>>>();
const recheckOf = new WeakMap<object, () => void>();
const collected =
  typeof FinalizationRegistry !== "undefined"
    ? new FinalizationRegistry<WeakRef<UIBase<IContextBase>>>((ref) => live.delete(ref))
    : undefined;

setFollowerWake({
  wanted: () => live.size > 0,
  run() {
    // a drag writes at every move; the end of the modal asks again (popModalLight)
    if (haveModal()) {
      return;
    }
    for (const ref of [...live]) {
      const button = ref.deref();
      if (button === undefined || !button.isConnected) {
        live.delete(ref);
        continue;
      }
      recheckOf.get(button)?.();
    }
  },
});

function enlist(button: UIBase<IContextBase>, recheck: () => void): void {
  recheckOf.set(button, recheck);
  let ref = refOf.get(button);
  if (ref === undefined) {
    ref = new WeakRef(button);
    refOf.set(button, ref);
    collected?.register(button, ref);
  }
  live.add(ref);
}

/**
 * Enlists a following button again when it is put back in the document, and asks for a flush.
 * Called by `UIBase.connectedCallback`; does nothing for any other element.
 */
export function followerConnected(elem: UIBase<IContextBase>): void {
  const recheck = recheckOf.get(elem);
  if (recheck !== undefined) {
    enlist(elem, recheck);
    noteFollowedInputMoved();
  }
}

/** How many buttons the notification flush would ask, for tests. */
export function followerCount(): number {
  return live.size;
}

/** Whether `cls` declares a `canRun` of its own, and so can refuse at all. */
export function hasOwnCanRun(cls: typeof ToolOp): boolean {
  return cls.canRun !== ToolOp.canRun;
}

/**
 * Asks `canRun` for `button` and draws the answer, at the notification flush and at `update()`.
 *
 * - A connected button is asked at the flush that follows a datapath notification or a change
 *   of the toolstack, so a settled state includes its answer. It is not asked there while its
 *   toolstack runs a modal tool or while any modal holds the input; the end of either asks it.
 * - At `update()` it is asked again when one of those or a different toolstack has come since it
 *   last asked. A write that notifies nobody leaves it enabled while its command refuses, until
 *   one of those moves.
 * - A button this holds disabled asks at every `update()`, so it can never stay disabled while
 *   its command may run. A `canRun` that answers later is not asked again while an answer is out.
 * - The flush does not ask a button whose late answer is out. If its inputs moved before the
 *   answer landed, it is asked once more. A move made while that second answer is out counts as
 *   its own write and is not a move for it, so a `canRun` that notifies cannot ask itself again.
 */
export function followCanRun<CTX extends IContextBase>(
  button: UIBase<CTX>,
  cls: typeof ToolOp,
  makeOp: (ctx: CTX) => ToolOpAny | undefined
): void {
  let seenGen = -1;
  let seenStack: unknown;
  let seenRevision: unknown;
  let holding = false; // the follow is what keeps the button disabled
  let settled = false;
  let inFlight = false;
  let owed = false; // the next ask is the one more a late answer owes after its inputs moved
  let ticket = 0;
  let warned = false;

  const stackOf = () =>
    (button.ctx as { toolstack?: { revision?: unknown; activeHandler?: unknown } } | undefined)
      ?.toolstack;
  const movedSinceAsked = () => {
    const stack = stackOf();
    return (
      getPathNotifyGen() !== seenGen || stack !== seenStack || stack?.revision !== seenRevision
    );
  };
  const markSeen = () => {
    const stack = stackOf();
    seenGen = getPathNotifyGen();
    seenStack = stack;
    seenRevision = stack?.revision;
  };

  const show = (refusal: Refusal | undefined) => {
    settled = true;
    holding = refusal !== undefined;
    // internalDisabled, so that a consumer's own `disabled` survives
    button.internalDisabled = holding;
    button.refusalReason = refusal;
  };
  const threw = (error: unknown) => {
    if (!warned) {
      warned = true;
      console.warn(`canRun of ${cls.name} threw; its button is left enabled`, error);
    }
    show(undefined);
  };

  const check = (fromFlush: boolean) => {
    const ctx = button.ctx;
    if (ctx === undefined) {
      return;
    }
    // the flush leaves a button whose late answer is out to that answer's landing
    if (fromFlush && (inFlight || stackOf()?.activeHandler)) {
      return;
    }
    const moved = movedSinceAsked();
    // the flush asks only on a move; update() also asks again while the follow holds it disabled
    if (!moved && (fromFlush || !(holding && !inFlight))) {
      return;
    }
    markSeen();
    const followUp = owed;
    owed = false;

    // every check moves the ticket, so an older late answer never lands over a newer one
    const mine = ++ticket;
    let answer: ReturnType<typeof toolopRefusal>;
    try {
      answer = toolopRefusal(ctx, cls as never, makeOp(ctx) as never);
    } catch (error) {
      inFlight = false;
      threw(error);
      return;
    }
    if (!(answer instanceof Promise)) {
      inFlight = false;
      show(answer);
      return;
    }
    inFlight = true;
    if (!settled) {
      // disabled with no reason until the first answer; later checks keep the last answer
      holding = true;
      button.internalDisabled = true;
      button.refusalReason = undefined;
    }
    const landed = () => {
      inFlight = false;
      if (!movedSinceAsked()) {
        return;
      }
      if (followUp) {
        // the move came while the one more ask was out, most likely from that canRun itself
        markSeen();
      } else {
        owed = true;
        noteFollowedInputMoved();
      }
    };
    answer.then(
      (refusal) => {
        if (mine === ticket) {
          show(refusal);
          landed();
        }
      },
      (error: unknown) => {
        if (mine === ticket) {
          threw(error);
          landed();
        }
      }
    );
  };

  const fromFlush = () => check(true);
  recheckOf.set(button, fromFlush);
  // through the aspect, so that the button's update.after() hooks keep working
  AfterAspect.get(button, "update").after(() => {
    if (button.isConnected) {
      enlist(button as UIBase<IContextBase>, fromFlush);
    }
    check(false);
  });
}
