/** The meaning of a field that a declaration may leave out, where leaving it out says only that. */
export const NOT_STATED = "not stated";

/** The meaning of a record field that may be left out whole or entry by entry. */
export const NOT_STATED_EACH = "not stated, entry by entry";

/**
 * What leaving out each optional field of a declaration means, by the sort of declaration. A
 * second declaration under a taken id may add a field whose absence is `NOT_STATED`, or an entry
 * of a `NOT_STATED_EACH` record; any other field it adds or leaves out where the first had it is
 * a conflict. A field missing from this table counts as one whose absence has a meaning.
 */
export const absenceMeans = {
  scope         : { parent: "a scope at the top" },
  command: {
    requires    : "always",
    writes      : NOT_STATED,
    undoable    : NOT_STATED,
    asynchronous: NOT_STATED,
    note        : NOT_STATED,
  },
  node: {
    command: "runs no command",
    subject: NOT_STATED,
    label  : NOT_STATED,
    opens  : "opens nothing",
    size   : NOT_STATED,
    writes : "writes nothing itself",
    note   : NOT_STATED,
    present: "always",
  },
  family        : { command: "runs no command", size: NOT_STATED, present: "always" },
  keymap        : { when: "always" },
  chain         : { handler: "no key handler of its own" },
  machine       : { when: "always", writes: NOT_STATED_EACH },
  surface       : {},
  implementation: { as: "named by its scope" },
  guarantee     : {},
  waiver        : { profiles: "the profile of the rule set it was written against" },
  definition    : {},
} as const satisfies Record<string, Readonly<Record<string, string>>>;

export type DeclarationSort = keyof typeof absenceMeans;

/** Tells whether a second declaration of this sort may add the field to the first. */
export function addableIn(sort: DeclarationSort): (key: string) => boolean {
  const means: Readonly<Record<string, string>> = absenceMeans[sort];
  return (key) => means[key] === NOT_STATED || means[key] === NOT_STATED_EACH;
}

/** Tells whether a field of this sort holds a record compared entry by entry. */
export function nestedIn(sort: DeclarationSort): (key: string) => boolean {
  const means: Readonly<Record<string, string>> = absenceMeans[sort];
  return (key) => means[key] === NOT_STATED_EACH;
}
