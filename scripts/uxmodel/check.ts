import {
  commandClaimsOf,
  definitionPred,
  handlerClaimsOf,
  profileId,
  restsOn,
  type Assumption,
  type Finding,
  type Frame,
  type RuleSet,
  type Evidence,
  type Status,
} from "./check_frame";
import {
  definitionsInSnapshot,
  dispatchInEvidence,
  presenceInEvidence,
  profileInTrace,
  refutedTypes,
} from "./check_evidence";
import { strayNames, withdraw, withdrawForStrayNames } from "./check_terms";
import {
  concernsOf,
  familyToken,
  meets,
  touching,
  type Concerns,
  type Touched,
} from "./check_touch";
import { startRivals } from "./check_starts";
import { normalizeChord } from "./keys";
import { DESKTOP, rowProblem, startCommand, transitionText, type Profile } from "./machine";
import {
  familyMember,
  implId,
  nodeId,
  type NodeDef,
  protocolRules,
  type Implementation,
  type Model,
  type Rule,
  type Waiver,
} from "./model";
import { always, nonEmpty, predText, type Pred, type Term } from "./predicate";
import { isUnstated, presentId, reachableWhen } from "./presence";
import { recordSearched, satisfiable } from "./solve";
import { traceFindings } from "./trace";
import { checkImplementation, checkRule } from "./check_rule";
import { definitionScopeProblems, eachView, pairedAnswers, projectTrace } from "./instances";
import { markSettling } from "./trace_settle";

export type { Evidence, Finding, RuleSet, Status, Tier } from "./check_frame";

export function rulesOfImplementation(impl: Implementation): Rule[] {
  const rules: Rule[] = [];
  for (const [name, action] of Object.entries(impl.protocol.actions)) {
    const command = impl.actions[name];
    if (command === undefined) {
      continue;
    }
    rules.push({
      kind    : "route",
      id      : `${impl.protocol.name}.${name}.route@${implId(impl)}`,
      why     : action.why,
      commands: { ids: [command] },
      anyOf   : action.anyOf,
      scope   : impl.scope,
    });
  }
  rules.push(...protocolRules(impl));
  return rules;
}

/**
 * Builds the rule set an application is checked against: the house rules, the obligations of
 * every protocol it claims, and the guarantees it states about itself.
 */
export function rulesFor(model: Model, name: string, house: readonly Rule[]): RuleSet {
  const rules = [...house];
  for (const impl of model.implementations) {
    rules.push(...rulesOfImplementation(impl));
  }
  rules.push(...model.guarantees);
  return { name, rules, waivers: model.waivers };
}

/** Names the assumption that a term holds only values of its declared type. */
function typeId(term: Term): string {
  return `type:${term.path}`;
}

/**
 * The problems of rows that neither the host nor the analysis ever fires, such as a key row out
 * of the start state. Every result already treats such a row as absent, so these problems
 * withdraw nothing.
 */
function deadRows(model: Model): string[] {
  return [...model.machines.values()].flatMap((def) =>
    def.transitions.flatMap((t, i) => {
      const problem = rowProblem(def, i);
      return problem === undefined ? [] : [`machine ${def.id}: ${transitionText(t)}: ${problem}`];
    })
  );
}

const dispatchIds = [
  "conformance.keys",
  "conformance.requires",
  "conformance.controls",
  "conformance.presence",
];

/** What a broken dispatch assumption is about, or undefined where that cannot be said. */
function dispatchConcerns(model: Model, finding: Finding): Concerns | undefined {
  switch (finding.rule) {
    case "conformance.keys":
    case "conformance.presence":
      return concernsOf.get(finding);
    case "conformance.requires":
      return [`command:${finding.subject}#requires`];
    case "conformance.controls": {
      const node = finding.subject;
      const families = model.families.filter((family) => familyMember(family, node) !== undefined);
      if (!model.nodes.has(node) && families.length === 0) {
        // a control the model does not declare rests on the absence of one
        return ["node", "family"];
      }
      return [
        `node:${node}#command`,
        ...families.map((family) => `${familyToken(family)}#command`),
      ];
    }
    default:
      return undefined;
  }
}

/**
 * Runs a rule set against a model, and against a snapshot or a trace when one is supplied.
 * Invariants in the rule set are assumptions for the static proofs. A proof that rests on an
 * invariant the evidence breaks is reported as unverified.
 */
export function check(model: Model, rules: RuleSet, recorded: Evidence = {}): Finding[] {
  // a trace is read as the instance that took each input sees it, with a note of the states that
  // had not settled, and a snapshot once for each instance it records
  const evidence: Evidence =
    recorded.trace === undefined
      ? recorded
      : { ...recorded, trace: markSettling(projectTrace(model, recorded.trace)) };
  const views = (run: (evidence: Evidence) => readonly Finding[]) =>
    eachView(model, evidence.snapshot, (snapshot) => run({ ...evidence, snapshot }));
  // a definition whose term is in the wrong place is neither assumed nor tested
  const misplaced = definitionScopeProblems(model);
  const definitions = model.definitions.filter((definition) => !misplaced.has(definition.term));
  const assumptions: Assumption[] = definitions.map((definition) => ({
    id  : `definition:${definition.term.path}`,
    pred: definitionPred(definition),
  }));
  for (const rule of rules.rules) {
    const known = assumptions.some((entry) => predText(entry.pred) === predTextOf(rule));
    if (rule.kind === "invariant" && !known) {
      assumptions.push({ id: rule.id, pred: rule.holds });
    }
  }
  const frame: Frame = {
    model,
    profile: rules.profile ?? DESKTOP,
    assumptions,
    assume: assumptions.map((entry) => entry.pred),
    evidence,
  };
  const out: Finding[] = [];
  // what each finding read of the model, in step with `out`; undefined where it is not known
  const reads: (Touched | undefined)[] = [];
  const add = (found: readonly Finding[], touched: Touched | undefined) => {
    out.push(...found);
    found.forEach(() => reads.push(touched));
  };
  const traced = (work: (viewed: Model) => readonly Finding[]) => {
    const { result, touched } = touching(model, work);
    add(result, touched);
  };
  const none: Touched = new Set();

  // the unique-keys rule reports a key that appears twice, where one is applied
  const keysRule = rules.rules.some((rule) => rule.kind === "unique-keys");
  const unknownStarts: string[] = [];
  const routeFaults = model.routeFaults();
  const modelProblems = [
    ...model.problems,
    ...exceptProblems(model, [...model.guarantees, ...rules.rules]),
    ...routeFaults.map((fault) => fault.problem),
    ...model.scopeProblems(),
    ...misplaced.values(),
    ...model.refusalWrites
      .filter((term) => model.terms.get(term.path) !== term)
      .map((term) => `the refusal writes name ${term.path}, which the model does not have`),
  ];
  const concerns = new Map([
    ...model.concerns,
    ...routeFaults.map((fault) => [fault.problem, fault.concerns] as const),
  ]);
  for (const problem of modelProblems) {
    if (keysRule && problem.includes("appears twice")) {
      continue;
    }
    add(
      [
        {
          rule   : "well-formed",
          status : "violated",
          tier   : "static",
          subject: "model",
          message: problem,
        },
      ],
      none
    );
  }
  // a command a row starts on may be registered after the machine, so it is looked up here
  for (const def of model.machines.values()) {
    for (const t of def.transitions) {
      const command = startCommand(t.on);
      if (command !== undefined && !model.commands.has(command)) {
        unknownStarts.push(
          `machine ${def.id}: ${transitionText(t)}: ${command} is not a command of the model`
        );
        add(
          [
            {
              rule   : "well-formed",
              status : "violated",
              tier   : "static",
              subject: "model",
              message: `machine ${def.id}: ${transitionText(t)}: ${command} is not a command of the model`,
            },
          ],
          none
        );
      }
    }
  }
  traced((viewed) =>
    [...viewed.scopes.values()].flatMap((popup): Finding[] => {
      const opened = [...viewed.nodes.values()].some((node) => node.opens === popup.id);
      return popup.kind === "popup" && !opened
        ? [
            {
              rule   : "well-formed",
              status : "violated",
              tier   : "static",
              subject: popup.id,
              message: "no declared control opens this popup, so nothing in it can be reached",
            },
          ]
        : [];
    })
  );
  for (const impl of model.implementations) {
    traced((viewed) => checkImplementation(viewed, impl));
  }
  // a static result that searched a term's values rests on the term's declared type, which a
  // value outside it refutes
  const refuted = new Set<Term>();
  add(
    views((seen) => {
      const { terms, findings } = refutedTypes(seen);
      terms.forEach((term) => refuted.add(term));
      return findings;
    }),
    none
  );
  const typesOf = (terms: Set<Term>) => [...terms].filter((t) => refuted.has(t)).map(typeId);
  // invariants that cannot hold together would prove anything, so each is tested with the rest
  for (const entry of assumptions) {
    const { result, terms } = recordSearched(() => satisfiable(entry.pred, frame.assume));
    if (result.status === "no") {
      const types = typesOf(terms);
      add(
        [
          {
            rule   : entry.id,
            status : "violated",
            tier   : "static",
            subject: predText(entry.pred),
            message: "cannot hold together with the other invariants over the same state",
            ...(types.length > 0 ? { given: types } : {}),
          },
        ],
        none
      );
    }
  }
  for (const rule of rules.rules) {
    const {
      result: { result: found, terms, handed },
      touched,
    } = touching(model, (viewed) =>
      recordSearched(() =>
        views((seen) => checkRule({ ...frame, model: viewed, evidence: seen }, rule))
      )
    );
    // the static results this rule decided, which together rest on all that a search finding no
    // state was handed; one result names those among them that share state with what it asked
    const decided: number[] = [];
    const handedIds = handedClaims(frame, handed);
    // a rule written as code may read the model through its own references, past the view
    const read = rule.kind === "custom" ? undefined : touched;
    const types = typesOf(terms);
    for (const checked of found) {
      const finding =
        types.length > 0 && checked.tier === "static"
          ? { ...checked, given: [...(checked.given ?? []), ...types] }
          : checked;
      // a path through a machine is judged by what its handlers and commands declare they write,
      // and what a check names itself, such as an exclusive gesture, is added after those
      const handlers = [
        ...handlerClaims(frame, rule, finding.subject),
        ...commandClaims(frame, rule, finding.subject),
      ];
      const stated = finding.given ?? [];
      if (
        finding.tier === "static" &&
        (finding.status === "proved" || finding.status === "violated")
      ) {
        const consulted = restsOn(frame, consultedBy(frame, rule, finding.subject)).filter((id) =>
          handedIds.includes(id)
        );
        const given = [...new Set([...consulted, ...handlers, ...stated])];
        decided.push(out.length);
        add([given.length > 0 ? { ...finding, given } : finding], read);
      } else if (finding.status === "violated" && handlers.length + stated.length > 0) {
        add([{ ...finding, given: [...handlers, ...stated] }], read);
      } else {
        add([finding], read);
      }
    }
    // an assumption or a declared condition the solver was handed that no result of the rule
    // names is named by all of them, as which one used it is not known
    const named = new Set(decided.flatMap((i) => out[i]!.given ?? []));
    const missing = handedIds.filter((id) => !named.has(id));
    if (missing.length > 0) {
      for (const i of decided) {
        out[i] = { ...out[i]!, given: [...(out[i]!.given ?? []), ...missing] };
      }
    }
  }
  const snapshot = evidence.snapshot;
  if (snapshot !== undefined) {
    traced((viewed) =>
      views((seen) =>
        seen.snapshot === undefined ? [] : definitionsInSnapshot(viewed, seen.snapshot, misplaced)
      )
    );
  }
  for (const [term, problem] of misplaced) {
    add(
      [
        {
          rule   : `definition:${term.path}`,
          status : "unverified",
          tier   : "static",
          subject: term.path,
          message: `neither assumed nor tested against evidence, because ${problem}`,
        },
      ],
      none
    );
  }
  const trace = evidence.trace;
  if (trace !== undefined) {
    const invariants = [
      ...definitions.map((definition) => ({
        id     : `definition:${definition.term.path}`,
        pred   : definitionPred(definition),
        subject: definition.term.path,
      })),
      ...rules.rules.flatMap((rule) =>
        rule.kind === "invariant" ? [{ id: rule.id, pred: rule.holds }] : []
      ),
    ];
    traced((viewed) => traceFindings(viewed, invariants, trace));
    add(profileInTrace(frame.profile, trace), none);
  }

  traced((viewed) => views((seen) => dispatchInEvidence(viewed, seen)));
  add(pairedAnswers(model, evidence.snapshot, evidence.trace), none);
  traced((viewed) => views((seen) => presenceInEvidence(viewed, seen)));

  const broken = new Set([
    ...[...refuted].map(typeId),
    ...out
      .filter((finding) => finding.status === "violated")
      .flatMap((finding) => [finding.rule, ...(finding.breaks ?? [])]),
  ]);
  // evidence against the key order, a command's precondition or a control's command withdraws
  // the static results that read what it is about
  const dispatch = out.flatMap((finding) =>
    dispatchIds.includes(finding.rule) && finding.status === "violated"
      ? [{ id: finding.rule, concerns: dispatchConcerns(model, finding) }]
      : []
  );
  const used = new Set<Waiver>();
  const settled = out.map((finding, i): Finding => {
    const touched = reads[i];
    const lost =
      finding.given?.find((id) => broken.has(id)) ??
      (finding.tier === "static"
        ? dispatch.find(
            (entry) =>
              entry.concerns === undefined ||
              touched === undefined ||
              meets(entry.concerns, touched)
          )?.id
        : undefined);
    const waiver = model.waivers.find(
      (entry) => entry.rule === finding.rule && entry.subject === finding.subject
    );
    if ((finding.status === "proved" || finding.status === "violated") && lost !== undefined) {
      // a waiver whose finding the evidence withdrew still names a finding, so it is not stale
      if (waiver !== undefined) {
        used.add(waiver);
      }
      return {
        ...finding,
        status : "unverified",
        message: `${finding.message}, but only given ${lost}, which the evidence breaks`,
      };
    }
    // a waiver for a finding the rule could not decide is kept, and is not reported stale
    if (finding.status === "unverified" && waiver !== undefined) {
      used.add(waiver);
      return {
        ...finding,
        message: `${finding.message}; a waiver names it, which applies only if the rule finds a violation`,
      };
    }
    if (finding.status === "violated" && waiver !== undefined) {
      used.add(waiver);
      if (judgedFor(waiver, rules, frame.profile)) {
        return {
          ...finding,
          status : "waived",
          message: `${finding.message}; waived: ${waiver.why}`,
        };
      }
      // an empty list of profiles is a waiver judged for none
      if (waiver.profiles?.length === 0) {
        return {
          ...finding,
          message: `${finding.message}; a waiver judged for no profile names it, and needs a judgement for ${frame.profile.name} input`,
        };
      }
      const judged = waiver.profiles?.join(" and ") ?? rules.movedFrom;
      return {
        ...finding,
        message: `${finding.message}; a waiver judged for ${judged} input names it, and needs a new judgement for ${frame.profile.name} input`,
      };
    }
    return finding;
  });

  // a waiver that exempts nothing is stale, and is reported so that it gets removed.
  // one for a rule this run never applied says nothing either way
  const applied = new Set([
    "well-formed",
    ...rules.rules.map((rule) => rule.id),
    ...out.map((finding) => finding.rule),
  ]);
  for (const waiver of model.waivers) {
    if (!used.has(waiver) && applied.has(waiver.rule) && judgedFor(waiver, rules, frame.profile)) {
      settled.push({
        rule   : waiver.rule,
        status : "violated",
        tier   : "static",
        subject: waiver.subject,
        message: "a waiver names this subject, and the rule does not report it",
      });
      reads.push(undefined);
    }
  }
  for (const id of model.missingGuarantees) {
    settled.push({
      rule   : id,
      status : "unverified",
      tier   : "static",
      subject: id,
      message:
        "the guarantee is written as code, which the JSON form does not hold; supply it in the reader's code to check it",
    });
    reads.push(undefined);
  }
  // any result may rest on the declaration a problem is about, and a problem only the JSON form
  // states is not confirmed here, so it withdraws without being reported
  const exempt = new Set([...unknownStarts, ...deadRows(model)]);
  const problems = [...new Set([...modelProblems, ...model.formProblems])]
    .filter((problem) => !exempt.has(problem))
    .map((problem) => ({ problem, concerns: concerns.get(problem) }));
  const local = settled.map((finding, i) => {
    const touched = reads[i];
    const reasons = problems
      .filter(
        (entry) =>
          entry.concerns === undefined || touched === undefined || meets(entry.concerns, touched)
      )
      .map((entry) => entry.problem);
    return withdraw([finding], reasons)[0]!;
  });
  const stray = new Set<string>();
  views((seen) => {
    strayNames(model, rules, seen).forEach((name) => stray.add(name));
    return [];
  });
  return withdrawForStrayNames(local, [...stray]);
}

/**
 * Names what a set of predicates handed to the solver rests on: the assumptions, invariants and
 * definitions among them, the profile's assumptions, and declared presence conditions.
 */
function handedClaims(frame: Frame, handed: ReadonlySet<Pred>): string[] {
  const { model, profile } = frame;
  return [
    ...frame.assumptions.filter((entry) => handed.has(entry.pred)).map((entry) => entry.id),
    ...(profile.assume.some((pred) => handed.has(pred)) ? [profileId(profile)] : []),
    ...[...model.nodes]
      .filter(([, node]) => node.present !== undefined && handed.has(node.present))
      .map(([id]) => presentId(id)),
    ...model.families
      .filter((family) => family.present !== undefined && handed.has(family.present))
      .map((family) => presentId(nodeId({ scope: family.scope, key: family.pattern }))),
  ];
}

/** Tells whether a waiver's reason was judged for the profile a rule set is checked under. */
function judgedFor(waiver: Waiver, rules: RuleSet, profile: Profile): boolean {
  return waiver.profiles === undefined
    ? rules.movedFrom === undefined
    : waiver.profiles.includes(profile.name);
}

/**
 * Lists the predicates a check may have handed to the solver for one finding. A proof is
 * recorded as resting on every invariant that shares state with them, which errs towards
 * withdrawing it.
 */
function consultedBy(frame: Frame, rule: Rule, subject: string): Pred[] {
  const { model } = frame;
  const ofMachine = (id: string): Pred[] => {
    const def = id === undefined ? undefined : model.machines.get(id);
    return def === undefined
      ? []
      : [
          ...(def.when ? [def.when] : []),
          ...def.transitions.flatMap((t) => [
            ...(t.when ? [t.when] : []),
            ...(t.command ? [model.commands.get(t.command)?.requires ?? always] : []),
            // a machine that starts on the same command, ruled out only by the assumptions
            ...(startCommand(t.on) === undefined
              ? []
              : startRivals(model, id, startCommand(t.on)!, frame.profile, frame.assume).assumed),
          ]),
        ];
  };
  const ofChord = (chord: string): Pred[] =>
    [...model.keymaps.values()].flatMap((keymap) =>
      keymap.bindings
        .filter((binding) => normalizeChord(binding.chord) === chord)
        .flatMap((binding) => [
          ...(keymap.when ? [keymap.when] : []),
          ...(binding.when ? [binding.when] : []),
        ])
    );
  // a route by a control rests on the control's presence, as a key's on its keymap
  const ofCommand = (command: string): Pred[] =>
    model.routesTo(command).flatMap((route) => {
      if (route.via === "hotkey") {
        return ofChord(normalizeChord(route.chord ?? ""));
      }
      const { when } = reachableWhen(model, route.node, route.scope);
      return when === undefined || isUnstated(when) ? [] : [when];
    });
  const present = (nodes: readonly NodeDef[]) =>
    nodes.flatMap((node) => (node.present === undefined ? [] : [node.present]));
  const machines = machinesConsulted(frame, rule, subject).flatMap(ofMachine);

  switch (rule.kind) {
    case "no-dead-bindings":
    case "no-borrowed-keys":
    case "consistent-chords":
      return [...model.keymaps.values()].flatMap((keymap) => (keymap.when ? [keymap.when] : []));
    case "press-covered":
      return [...machines, rule.within];
    case "max-controls":
      return present(
        [...model.nodes.values()].filter(
          (node) => node.scope === subject && node.roles.includes(rule.role)
        )
      );
    case "unique-keys":
      return [
        ...present([...model.nodes.values()]),
        ...model.families.flatMap((family) => [
          nonEmpty(family.members),
          ...(family.present === undefined ? [] : [family.present]),
        ]),
      ];
    case "route":
      return [...ofCommand(subject), ...machines, ...(rule.when === undefined ? [] : [rule.when])];
    case "consistent-via":
      return [
        ...model.implementations
          .filter((impl) => impl.protocol.name === rule.protocol)
          .flatMap((impl) => ofCommand(impl.actions[rule.action] ?? "")),
        ...machines,
      ];
    default:
      return machines;
  }
}

/** Lists the ids of the machines a check may have judged for one finding. */
function machinesConsulted(frame: Frame, rule: Rule, subject: string): string[] {
  const { model } = frame;
  const ofCommand = (command: string): string[] =>
    model
      .routesTo(command)
      .flatMap((route) =>
        route.via === "gesture"
          ? (model.surfaces.get(route.node ?? "")?.machines ??
            (route.machine === undefined ? [] : [route.machine]))
          : []
      );
  switch (rule.kind) {
    case "machines-sound":
    case "quiet-press": {
      // a subject names one machine, as its id alone or followed by `: `, or names them all
      const ids = [...model.machines.keys()];
      const own = ids
        .filter((id) => subject === id || subject.startsWith(`${id}: `))
        .sort((a, b) => b.length - a.length)[0];
      return own === undefined ? ids : [own];
    }
    case "press-covered":
      return [...(model.surfaces.get(subject)?.machines ?? [])];
    case "route":
      return ofCommand(subject);
    case "consistent-via":
      return model.implementations
        .filter((impl) => impl.protocol.name === rule.protocol)
        .flatMap((impl) => ofCommand(impl.actions[rule.action] ?? ""));
    default:
      return [];
  }
}

/**
 * Names the handler declarations a finding may rest on: those of the machines whose paths the
 * check walked. A check of a press alone walks no path, and a route check names its own.
 */
function handlerClaims(frame: Frame, rule: Rule, subject: string): string[] {
  // a route result names the declarations of the gestures its verdict read itself
  if (rule.kind === "press-covered" || rule.kind === "route") {
    return [];
  }
  return handlerClaimsOf(frame.model, machinesConsulted(frame, rule, subject));
}

/**
 * Names the command declarations a finding may rest on: those of the consulted machines. A route,
 * a consistent-via and a quiet-press check name the ones their verdict used themselves.
 */
function commandClaims(frame: Frame, rule: Rule, subject: string): string[] {
  switch (rule.kind) {
    case "press-covered":
    case "route":
    case "consistent-via":
    case "quiet-press":
      return [];
    default:
      return commandClaimsOf(frame.model, machinesConsulted(frame, rule, subject));
  }
}

function predTextOf(rule: Rule): string | undefined {
  return rule.kind === "invariant" ? predText(rule.holds) : undefined;
}

export function count(findings: readonly Finding[], status: Status): number {
  return findings.filter((finding) => finding.status === status).length;
}

/** Renders findings as text, with the violations first. */
export function reportText(findings: readonly Finding[]): string {
  const order: Status[] = ["violated", "unverified", "waived", "observed", "proved"];
  const lines: string[] = [];
  for (const status of order) {
    const group = findings.filter((finding) => finding.status === status);
    if (group.length === 0) {
      continue;
    }
    lines.push(`${status} (${group.length})`);
    for (const finding of group) {
      const given = finding.given?.length ? ` (given ${finding.given.join(", ")})` : "";
      lines.push(
        `  [${finding.tier}] ${finding.rule}: ${finding.subject}: ${finding.message}${given}`
      );
    }
  }
  return lines.join("\n");
}

// a term a rule leaves out that the model does not have is a misspelling, and leaves out nothing
function exceptProblems(model: Model, rules: readonly Rule[]): string[] {
  return rules.flatMap((rule) =>
    rule.kind !== "trace" || rule.keeps === undefined || !("all" in rule.keeps)
      ? []
      : (rule.keeps.except ?? [])
          .filter((term) => model.terms.get(term.path) !== term)
          .map(
            (term) => `the rule ${rule.id} leaves out ${term.path}, which the model does not have`
          )
  );
}
