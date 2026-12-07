import { ToolStack } from "path.ux";

/**
 * The app's toolstack. Every command attempt (a tool run, an undo, a redo or a rerun) first calls
 * `onAttempt`, which clears the refusal the status line shows; a refused attempt then sets its own
 * reason again through the refusal reporter. A bound control's edit, which goes through
 * `foldOrExec`, is not an attempt the status line speaks of.
 */
export class PaintToolStack extends ToolStack {
  // set after construction: Array methods build instances of this class with no arguments
  onAttempt: (() => void) | undefined;

  override execTool(...args: Parameters<ToolStack["execTool"]>) {
    this.onAttempt?.();
    return super.execTool(...args);
  }

  override execOrRedo(...args: Parameters<ToolStack["execOrRedo"]>) {
    this.onAttempt?.();
    return super.execOrRedo(...args);
  }

  override undo() {
    this.onAttempt?.();
    return super.undo();
  }

  override redo() {
    this.onAttempt?.();
    return super.redo();
  }

  override rerun(...args: Parameters<ToolStack["rerun"]>) {
    this.onAttempt?.();
    return super.rerun(...args);
  }
}
