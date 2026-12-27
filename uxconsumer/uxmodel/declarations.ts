import { libraryAvailability, libraryFinishesLater, type Declarations } from "path.ux/uxadapter";

// init:begin app
import { noteOps } from "../notes";
// init:end app

// what the adapter cannot read from the app, written by hand. The library's tools, and undo and
// redo, come from path.ux/uxadapter

// init:begin app
/** The notes, and the list whose members they are. */
const kinds: Declarations["kinds"] = [
  { name: "Note", lists: ["doc.notes"], struct: "uxconsumer.Note" },
];

/** When each command may run and what it changes, from the ops' own tables. */
const availability = Object.assign({}, ...noteOps.map((op) => op.availability)) as NonNullable<
  Declarations["availability"]
>;
// init:end app

/** Everything the app's model needs written by hand. */
export const declarations: Declarations = {
  kinds,
  availability : { ...libraryAvailability, ...availability },
  finishesLater: libraryFinishesLater,
};
