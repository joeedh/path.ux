import { UIBase, Icons } from "../core/ui_base";
import { Container } from "../core/ui";
import { IContextBase } from "../core/context_base";
import { parsepx } from "../core/ui_theme";
import { keymap } from "../path-controller/util/simple_events";
import { ScreenDrag } from "../screen/screen_drag";

class BoxDrag<CTX extends IContextBase> extends ScreenDrag<CTX> {
  private last: { x: number; y: number } | undefined;
  // what Escape and a cancelled pointer put back
  private readonly startLeft: string;
  private readonly startTop: string;

  constructor(private readonly box: DragBox<CTX>) {
    super();
    this.startLeft = box.style.left;
    this.startTop = box.style.top;
  }

  // the press prevents the default of its mousedown and not of its pointerdown, so mouse events come
  on_mousemove({ x, y }: MouseEvent): void {
    const { last, box } = this;
    this.last = { x, y };
    if (last !== undefined) {
      box.style.left = parsepx(box.style.left) + x - last.x + "px";
      box.style.top = parsepx(box.style.top) + y - last.y + "px";
    }
  }

  on_mouseup(): void {
    this.end();
  }

  override on_keydown(e: KeyboardEvent): unknown {
    if (e.keyCode === keymap["Return"]) {
      this.end();
      return undefined;
    }
    return super.on_keydown(e);
  }

  protected override onEnd(cancelled: boolean): void {
    this.box._modal = undefined;
    if (cancelled) {
      this.box.style.left = this.startLeft;
      this.box.style.top = this.startTop;
    }
  }
}

function startDrag<CTX extends IContextBase>(box: DragBox<CTX>) {
  if (box._modal) {
    box._modal.end();
    return;
  }

  const drag = new BoxDrag(box);
  box._modal = drag;
  drag.startFrom(box, box.ctx);
}

export class DragBox<CTX extends IContextBase = IContextBase> extends Container<CTX, "DragBox"> {
  _done: boolean;
  header: Container<CTX>;
  contents: Container<CTX>;
  /** The drag that is moving the box. */
  _modal: ScreenDrag<CTX> | undefined;
  _onend: (() => void) | undefined;
  onend: (() => void) | undefined;

  constructor() {
    super();

    this._done = false;
    this.header = UIBase.createElement("rowframe-x") as Container<CTX>;
    this.contents = UIBase.createElement("container-x") as Container<CTX>;

    this.header.style.borderRadius = "20px";

    this.header.parentWidget = this;
    this.contents.parentWidget = this;

    this.shadow.appendChild(this.header);
    this.shadow.appendChild(this.contents);
  }

  init() {
    super.init();

    const header = this.header;

    header.ctx = this.ctx;
    this.contents.ctx = this.ctx;
    header.checkInit();
    this.contents.checkInit();

    this.style.minWidth = "350px";
    header.style.height = "35px";

    const icon = header.iconbutton(Icons.DELETE, "Hide", () => {
      this.end();
    });
    (icon as any).iconsheet = 0; //use small icons

    this.addEventListener(
      "mousedown",
      (e) => {
        startDrag(this);

        /* ensure browser doesn't spawn its own (incompatible)
         touch->mouse emulation events}; */
        e.preventDefault();
      },
      { capture: false }
    );

    header.background = this.getDefault("background-color");

    this.setCSS();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._modal?.end();
  }

  override add(...args: any[]) {
    return (this.contents as any).add(...args);
  }

  prepend(...args: any[]) {
    return (this.contents as any).prepend(...args);
  }

  override appendChild<T extends Node>(n: T): T {
    return this.contents.appendChild(n);
  }

  override col(...args: any[]) {
    return (this.contents as any).col(...args);
  }

  override row(...args: any[]) {
    return (this.contents as any).row(...args);
  }

  override strip(...args: any[]) {
    return (this.contents as any).strip(...args);
  }

  override button(...args: any[]) {
    return (this.contents as any).button(...args);
  }

  override iconbutton(...args: any[]) {
    return (this.contents as any).iconbutton(...args);
  }

  override iconcheck(...args: any[]) {
    return (this.contents as any).iconcheck(...args);
  }

  override tool(...args: any[]) {
    return (this.contents as any).tool(...args);
  }

  override menu(...args: any[]) {
    return (this.contents as any).menu(...args);
  }

  override prop(...args: any[]) {
    return (this.contents as any).prop(...args);
  }

  override listenum(...args: any[]) {
    return (this.contents as any).listenum(...args);
  }

  override check(...args: any[]) {
    return (this.contents as any).check(...args);
  }

  iconenum(...args: any[]) {
    return (this.contents as any).iconenum(...args);
  }

  override slider(...args: any[]) {
    return (this.contents as any).slider(...args);
  }

  override simpleslider(...args: any[]) {
    return (this.contents as any).simpleslider(...args);
  }

  curve(...args: any[]) {
    return (this.contents as any).curve(...args);
  }

  override textbox(...args: any[]) {
    return (this.contents as any).textbox(...args);
  }

  override textarea(...args: any[]) {
    return (this.contents as any).textarea(...args);
  }

  override viewer(...args: any[]) {
    return (this.contents as any).viewer(...args);
  }

  override panel(...args: any[]) {
    return (this.contents as any).panel(...args);
  }

  override tabs(...args: any[]) {
    return (this.contents as any).tabs(...args);
  }

  override table(...args: any[]) {
    return (this.contents as any).table(...args);
  }

  end() {
    if (this._done) {
      return;
    }
    this.remove();

    if (this._onend) {
      this._onend();
    }

    if (this.onend) {
      this.onend();
    }
  }

  setCSS() {
    super.setCSS();

    this.background = this.getDefault("background-color");
  }

  static define() {
    return {
      tagname: "drag-box-x",
      style  : "panel",
    };
  }
}
UIBase.internalRegister(DragBox);
