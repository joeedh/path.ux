import { libraryAvailability, libraryFinishesLater, type Declarations } from "path.ux/uxadapter";

import { noteOps } from "../notes";

// what the adapter cannot read from the app, written by hand: the list's kind and the notes' own
// commands. The library's tools, and undo and redo, come from path.ux/uxadapter

/** The notes, and the list whose members they are. */
const kinds: Declarations["kinds"] = [
  { name: "Note", lists: ["doc.notes"], struct: "uxconsumer.Note" },
];

/** When each command may run and what it changes, from the ops' own tables. */
const availability = Object.assign({}, ...noteOps.map((op) => op.availability)) as NonNullable<
  Declarations["availability"]
>;

/** Everything the notes app's model needs written by hand. */
export const noteDeclarations: Declarations = {
  kinds,
  availability : { ...libraryAvailability, ...availability },
  finishesLater: libraryFinishesLater,
};
