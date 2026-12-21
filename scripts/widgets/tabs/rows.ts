/** Input to {@link layoutTabRows}. Every extent is along the bar, in device pixels. */
export interface TabRowInput {
  /** Extent of each tab, in tab order. */
  sizes: number[];
  /** Extent the rows have to fit into. */
  available: number;
  /** Space kept before the first tab of a row and after the last one. */
  pad: number;
}

/** Result of {@link layoutTabRows}. `rows` and `offsets` are parallel to the input sizes. */
export interface TabRowLayout {
  /** Row index of each tab, counting from zero. */
  rows: number[];
  /** Offset of each tab along the bar, measured from the start of the bar. */
  offsets: number[];
  /** Rows used; at least one, even for no tabs at all. */
  rowCount: number;
  /** Extent actually used by the widest row, leading and trailing pad included. */
  extent: number;
}

/**
 * Break a run of tabs into rows that each fit `available`.
 *
 * Greedy first-fit in tab order: a tab that would push its row past `available` starts the
 * next row instead. A row that is still empty always takes the tab it is offered, so a
 * single tab wider than the whole bar overflows its own row rather than looping forever.
 */
/**
 * How far a bar that cannot wrap may be scrolled along its own axis, in device pixels.
 *
 * Clamped rather than merely bounded, because `content - visible` goes negative the moment
 * everything fits: a bar with nothing hidden is a bar with nowhere to go, and it reads zero
 * from either end.
 */
export function clampTabScroll(scroll: number, content: number, visible: number): number {
  return Math.min(Math.max(scroll, 0), Math.max(0, content - visible));
}

export function layoutTabRows({ sizes, available, pad }: TabRowInput): TabRowLayout {
  const rows: number[] = [];
  const offsets: number[] = [];

  let row = 0;
  let x = pad;
  let rowEmpty = true;
  let extent = pad * 2;

  for (const size of sizes) {
    if (!rowEmpty && x + size + pad > available) {
      row++;
      x = pad;
    }

    rows.push(row);
    offsets.push(x);

    x += size;
    rowEmpty = false;

    extent = Math.max(extent, x + pad);
  }

  return { rows, offsets, rowCount: row + 1, extent };
}
