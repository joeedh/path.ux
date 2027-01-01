import type { ContextLike, IToolStack } from "../path-controller/controller/controller_abstract";
import type { Screen } from "../screen/FrameManager";

declare module "../path-controller/controller/controller_abstract" {
  // a merged interface repeats the type parameters of the first
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ContextLike<AppState = any, TS extends IToolStack = IToolStack> {
    screen: Screen<this>;
  }
}

export { ContextLike as IContextBase };
