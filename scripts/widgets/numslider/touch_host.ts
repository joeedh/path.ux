import type { IContextBase } from "../../core/context_base";
import { UIBase } from "../../core/ui_base";
import { SliderPanel } from "./panel";
import type { SliderTrigger, TriggerSource } from "./trigger";
// registers numslider-trigger-x, which the presenter builds
import "./trigger";
import {
  SliderTarget,
  sliderPresentation,
  type SliderPresentation,
  type ValueSlider,
} from "./touch_mode";

// Switches a value slider between its canvas, a trigger and an inline panel body. Never
// re-exported to the barrel

/** A widget that groups sliders under one panel, such as a vector panel. */
export interface SliderGroup {
  touchTargets(slider: ValueSlider): { targets: SliderTarget[]; index: number } | undefined;
}

/** The members of a slider's `pathOwner` widget the presenter reads. */
interface OwnerLike {
  _textbox?: unknown;
  touchTargets?: SliderGroup["touchTargets"];
  compactSliders?: boolean;
}

/** The touch presentation of one value slider. */
export class TouchPresenter {
  mode: SliderPresentation = "inline";
  trigger: SliderTrigger | undefined;
  body: SliderPanel | undefined;

  constructor(
    private slider: ValueSlider,
    private style: "roller" | "simple",
    /** The slider's own drawing, hidden while it draws for a finger. */
    private canvas: () => HTMLElement | undefined
  ) {}

  private owner(): (UIBase<IContextBase> & OwnerLike) | undefined {
    return this.slider.pathOwner?.widget as (UIBase<IContextBase> & OwnerLike) | undefined;
  }

  /** The target this slider is, writing through itself. */
  target(): SliderTarget {
    const owner = this.owner();
    const wrapped = owner?._textbox !== undefined;
    return new SliderTarget({
      slider    : this.slider,
      style     : this.style,
      outer     : wrapped ? owner : this.slider,
      hasTextBox: wrapped,
      label     : this.slider.getAttribute("name") ?? "",
    });
  }

  // the nearest widget up the write chain that groups its sliders under one panel
  private group(): (UIBase<IContextBase> & OwnerLike) | undefined {
    let w = this.owner();
    for (let i = 0; w && i < 4; i++) {
      if (w.touchTargets) {
        return w;
      }
      w = w.pathOwner?.widget as (UIBase<IContextBase> & OwnerLike) | undefined;
    }
    return undefined;
  }

  private source(): TriggerSource {
    const group = this.group();
    return {
      slider : this.slider,
      style  : this.style,
      compact: !!group?.compactSliders,
      narrow : () => this.narrow(),
      targets: () => group?.touchTargets?.(this.slider) ?? { targets: [this.target()], index: 0 },
    };
  }

  // the widget an app gets from prop() is the textbox slider, so its attribute counts too
  private narrow(): boolean {
    const asks = (widget: Element | undefined) =>
      widget?.getAttribute("trigger-look") === "compact";
    return asks(this.slider) || asks(this.owner());
  }

  /** Works the presentation out again; returns true when it changed. */
  check(): boolean {
    const mode = sliderPresentation(this.slider);
    if (mode === this.mode) {
      return false;
    }
    this.apply(mode);
    return true;
  }

  get inline() {
    return this.mode === "inline";
  }

  apply(mode: SliderPresentation) {
    const slider = this.slider;
    this.mode = mode;
    this.key = "";
    this.trigger?.remove();
    this.trigger = undefined;
    this.body?.dispose();
    this.body?.remove();
    this.body = undefined;

    const canvas = this.canvas();
    if (mode === "inline") {
      if (canvas) {
        canvas.style.display = "";
      }
      slider.style.display = "";
      slider.style.flex = "";
      slider.style.minWidth = "";
      slider.tabIndex = 0;
      return;
    }

    if (canvas) {
      canvas.style.display = "none";
    }
    // the host keeps no size of its own; the trigger or the body sizes it
    slider.style.width = "";
    slider.style.minWidth = "0";
    slider.style.height = "";
    slider.style.display = "block";
    slider.style.flex = "1 1 0";
    slider.tabIndex = -1;

    if (mode === "trigger") {
      const trigger = UIBase.createElement("numslider-trigger-x") as unknown as SliderTrigger;
      trigger.source = this.source();
      trigger.ctx = slider.ctx as never;
      trigger.parentWidget = slider as never;
      slider.shadow.appendChild(trigger);
      trigger.checkInit();
      this.trigger = trigger;
    } else {
      const body = SliderPanel.inline(this.target());
      body.parentWidget = slider as never;
      slider.shadow.appendChild(body);
      this.body = body;
    }
    this.refresh();
  }

  private key = "";

  /** Redraws the trigger or the body when the slider's value or state changed; runs each update. */
  tick() {
    const slider = this.slider;
    const key = [
      slider.value,
      slider.disabled,
      slider.getAttribute("name"),
      (slider as unknown as { _name?: string })._name,
      this.owner()?.disabled,
      this.narrow(),
    ].join("|");
    if (key !== this.key) {
      this.key = key;
      this.refresh();
    }
  }

  /** Redraws the trigger or the body from the slider. */
  refresh() {
    if (this.trigger) {
      this.trigger.ctx = this.slider.ctx as never;
      this.trigger.render();
    }
    this.body?.sync();
  }
}
