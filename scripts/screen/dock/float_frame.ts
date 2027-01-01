import type { Container } from "../../core/ui";
//side-effect import: registers colframe-x, created directly below
import "../../core/ui_containers";
import { Icons, UIBase } from "../../core/ui_base";
import type { IContextBase } from "../../core/context_base";
//side-effect import: registers overdraw-x, used by the tether
import "../../util/ScreenOverdraw";
import type { Overdraw } from "../../util/ScreenOverdraw";
import type { Screen } from "../FrameManager";
import { ZIndexes } from "../constants";
import { addPopup, removePopup } from "../popup_list";
import type { DockPanel, IPanelHost } from "./dock_panel";

function screenOf<CTX extends IContextBase>(host: IPanelHost<CTX>) {
  return host.ctx ? (host.ctx as unknown as { screen: Screen }).screen : undefined;
}

/** What the buttons and the header of a floating frame do. */
export interface FloatFrameCalls<CTX extends IContextBase = IContextBase> {
  dock(): void;
  close(): void;
  press(frame: Container<CTX>, e: PointerEvent): void;
  hover(frame: Container<CTX>, over: boolean): void;
}

/** Puts a panel in a floating frame on the page, and registers the frame as a popup. */
export function makeFloatFrame<CTX extends IContextBase>(
  host: IPanelHost<CTX>,
  panel: DockPanel<CTX>,
  pos: readonly [number, number],
  size: readonly [number, number] | undefined,
  calls: FloatFrameCalls<CTX>
): Container<CTX> {
  const def = panel.def;
  const frame = UIBase.createElement("colframe-x") as Container<CTX>;

  frame.ctx = host.ctx;
  frame.style.position = UIBase.PositionKey;
  frame.style.left = pos[0] + "px";
  frame.style.top = pos[1] + "px";
  frame.style.zIndex = `${ZIndexes.floatingPanel}`;
  frame.style.borderRadius = "6px";
  frame.style.boxShadow = "0px 4px 12px rgba(0,0,0,0.35)";

  if (size) {
    frame.style.width = size[0] + "px";
    if (size[1] > 0) {
      frame.style.height = size[1] + "px";
    }
  } else {
    frame.style.minWidth = "225px";
  }

  const header = frame.row();
  header.noMarginsOrPadding();

  //provenance: several editors of one type may be open
  const hostTitle = host.getPanelHostTitle?.();
  header.label(hostTitle ? `${def.title} — ${hostTitle}` : def.title);

  header.iconbutton(Icons.UI_COLLAPSE, "Dock", () => {
    calls.dock();
  });

  if (panel.canClose()) {
    header.iconbutton(Icons.TINY_X, "Close", () => {
      calls.close();
    });
  }

  header.addEventListener("pointerdown", (e: PointerEvent) => {
    calls.press(frame, e);
    e.preventDefault();
  });

  //hover tether: show where this panel came from
  header.addEventListener("pointerenter", () => {
    calls.hover(frame, true);
  });
  header.addEventListener("pointerleave", () => {
    calls.hover(frame, false);
  });

  frame.add(panel as unknown as Container<CTX>);

  document.body.appendChild(frame);
  frame.checkInit();
  frame.background = frame.getDefault("background-color") as string;

  //register as a screen popup so pickElement sees the frame first
  const screen = screenOf(host);
  if (screen) {
    addPopup(screen, frame as unknown as UIBase);

    const remove = frame.remove.bind(frame);
    frame.remove = () => {
      removePopup(screen, frame as unknown as UIBase);
      return remove();
    };
  }

  return frame;
}

/** The line from a floating frame to the editor that owns it. */
export class FloatTether<CTX extends IContextBase = IContextBase> {
  private overdraw: Overdraw<CTX> | undefined;

  constructor(private readonly host: IPanelHost<CTX>) {}

  /** Outlines the owning editor and draws a line to it from the frame. */
  show(frame: HTMLElement): void {
    this.hide();

    const screen = screenOf(this.host);
    if (!screen) {
      return;
    }

    const od = UIBase.createElement("overdraw-x") as Overdraw<CTX>;
    od.start(screen as never);

    const fr = frame.getBoundingClientRect();
    const hr = this.host.getBoundingClientRect();

    od.rect([hr.x, hr.y], [hr.width, hr.height], "rgba(90,140,230,0.13)");
    od.line(
      [fr.x + fr.width * 0.5, fr.y + 14],
      [hr.x + hr.width * 0.5, hr.y + hr.height * 0.5],
      "rgba(90,140,230,0.8)"
    );

    this.overdraw = od;
  }

  hide(): void {
    this.overdraw?.end();
    this.overdraw = undefined;
  }
}
