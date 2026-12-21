import { ensureMeta, StdUXMeta, UXToolMeta, type UIBase } from "path.ux";

// a control that opens, closes or resizes a sheet or a popup runs no command, so its meta tag
// names the scope it acts on. The model's reader takes the words of `does` (OPENER_ACTS)

/** The parts of the touch shell that hold controls, as the UX model names them. */
export const PhoneScopes = {
  TOP       : "paint_phone_top_bar",
  MAIN      : "paint_phone_main_bar",
  CONTEXT   : "paint_phone_context_row",
  PICKER    : "paint_phone_picker",
  MORE      : "paint_phone_shape_more",
  COMMANDS  : "paint_phone_commands",
  QUESTION  : "paint_phone_question",
  PROPERTIES: "paint_properties",
  LAYERS    : "paint_layers",
  LAYER_ADD : "paint_phone_layer_add",
  LAYER_MORE: "paint_phone_layer_more",
} as const;
export type PhoneScope = (typeof PhoneScopes)[keyof typeof PhoneScopes];

type Act = "opens" | "closes" | "resizes";

/** What a control does to a sheet or a popup, whose scope is its `toolPath`. */
class OpenerMeta extends UXToolMeta<Act> {
  type: Act = "opens";

  copyTo(b: this): this {
    super.copyTo(b);
    b.type = this.type;
    return b;
  }

  copy(): this {
    return this.copyTo(new OpenerMeta() as this);
  }
}

/** Tags `control` as one that `does` something to `scope`. It changes nothing the user sees. */
export function tagOpener(control: UIBase, does: Act, scope: PhoneScope) {
  const meta = new OpenerMeta();
  meta.type = does;
  meta.toolPath = scope;
  ensureMeta(control, StdUXMeta).tools.push(meta);
}
