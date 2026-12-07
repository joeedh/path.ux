import { AfterAspect } from "../aspect";
import { ToolOp, toolopRefusal, type Refusal } from "../../path-controller/toolsys/toolop";
import type { ToolOpAny } from "../../path-controller/controller/controller_abstract";
import { getPathNotifyGen } from "../../path-controller/controller/notify_gen";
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

/** Whether `cls` declares a `canRun` of its own, and so can refuse at all. */
export function hasOwnCanRun(cls: typeof ToolOp): boolean {
  return cls.canRun !== ToolOp.canRun;
}

/**
 * Asks `canRun` from `button`'s `update()` and draws the answer.
 *
 * - An enabled button asks again only when a datapath notification, a change of the toolstack
 *   or a different toolstack has come since it last asked. A write that notifies nobody leaves it
 *   enabled while its command refuses, until one of those moves.
 * - A button this holds disabled asks at every `update()`, so it can never stay disabled while
 *   its command may run. A `canRun` that answers later is not asked again while an answer is out.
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
  let ticket = 0;
  let warned = false;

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

  const check = () => {
    const ctx = button.ctx;
    if (ctx === undefined) {
      return;
    }
    const stack = (ctx as { toolstack?: { revision?: unknown } }).toolstack;
    const gen = getPathNotifyGen();
    const moved = gen !== seenGen || stack !== seenStack || stack?.revision !== seenRevision;
    if (!moved && !(holding && !inFlight)) {
      return;
    }
    seenGen = gen;
    seenStack = stack;
    seenRevision = stack?.revision;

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
    answer.then(
      (refusal) => {
        if (mine === ticket) {
          inFlight = false;
          show(refusal);
        }
      },
      (error: unknown) => {
        if (mine === ticket) {
          inFlight = false;
          threw(error);
        }
      }
    );
  };

  // through the aspect, so that the button's update.after() hooks keep working
  AfterAspect.get(button, "update").after(check);
}
