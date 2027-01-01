import type { UIBase } from "../ui_base";
import { LateClass } from "./late_class";

/** `UIBase`, for the modules its own implementation is split into. */
export const uiBaseClass = new LateClass<UIBase<any, any, any>>();
