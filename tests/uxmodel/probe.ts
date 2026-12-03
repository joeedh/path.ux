import { check, rulesFor, type Finding } from "../../scripts/uxmodel/check";
import { type Profile } from "../../scripts/uxmodel/machine";
import {
  App,
  Editor,
  type EditorBuilder,
  type KeymapSpec,
} from "../../scripts/uxmodel/mockhost/host";
import { scope, type Rule } from "../../scripts/uxmodel/model";

/** A one-off editor, so that each test states only the part it is about. */
export class Probe<CTX> extends Editor<CTX> {
  readonly scope;
  constructor(
    id: string,
    private readonly maps: KeymapSpec<CTX>[],
    private readonly builder: (ux: EditorBuilder<CTX>) => void
  ) {
    super();
    this.scope = scope(id, id);
  }
  keymaps() {
    return this.maps;
  }
  build(ux: EditorBuilder<CTX>) {
    this.builder(ux);
  }
}

export function appOf<CTX>(ctx: CTX, ...editors: Probe<CTX>[]): App<CTX> {
  const app = new App(ctx);
  for (const editor of editors) {
    app.add(editor);
  }
  return app;
}

/** Checks an app against a list of rules plus whatever its claims and guarantees add. */
export function run<CTX>(
  app: App<CTX>,
  rules: readonly Rule[],
  options: { trace?: boolean; snapshot?: boolean; profile?: Profile } = {}
): Finding[] {
  return check(
    app.model,
    { ...rulesFor(app.model, "test", rules), profile: options.profile },
    {
      trace   : options.trace ? app.trace : undefined,
      snapshot: options.snapshot ? app.snapshot() : undefined,
    }
  );
}

/** The findings with one status, each as `rule: message`. */
export function listed(findings: readonly Finding[], status: Finding["status"]): string[] {
  return findings
    .filter((finding) => finding.status === status)
    .map((finding) => `${finding.rule}: ${finding.message}`);
}

export function statusOf(findings: readonly Finding[], rule: string): Finding["status"][] {
  return findings.filter((finding) => finding.rule === rule).map((finding) => finding.status);
}
