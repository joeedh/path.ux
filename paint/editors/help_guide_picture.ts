// the picture on the help picker's guide, and the timeline it shares with the words. A pointer
// rests on a control and its help appears, then on the next one, then it presses the place that
// stops the picker. Colours are the custom properties that help_guide.ts sets from the theme

/** One round of the picture, in seconds, and how many rounds it plays before it rests. */
const ROUND = 7.5;
const ROUNDS = 2;

/** Where the pointer goes: the middles of two controls, and the place that stops the picker. */
interface Stops {
  readonly first: readonly [number, number];
  readonly second: readonly [number, number];
  readonly stop: readonly [number, number];
}

/** A phone's bar with the file name is at the top. On the desktop most of the window is empty. */
const TOUCH: Stops = { first: [20, 47], second: [56, 47], stop: [99, 12] };
const MOUSE: Stops = { first: [20, 47], second: [56, 47], stop: [99, 47] };

const tile = ([x, y]: Stops["first"], glyph: string, step: string) => `
  <g class="tile ${step}" transform="translate(${x - 13} ${y - 13})">
    <rect width="26" height="26" rx="3"/>${glyph}
  </g>`;

/** A help text over the control at `x`: a box with two lines of writing, pointing down at it. */
const tip = ([x]: Stops["first"], step: string) => `
  <g class="tip ${step}" transform="translate(${x - 18} 3)">
    <path d="M3 0H33a3 3 0 0 1 3 3V19a3 3 0 0 1 -3 3H23l-5 5l-5 -5H3a3 3 0 0 1 -3 -3V3a3 3 0 0 1 3 -3Z"/>
    <path class="writing" d="M6 8H30M6 14H22"/>
  </g>`;

const stopMark = (touch: boolean, cls: string) =>
  touch
    ? `<rect class="${cls}" x="81" y="4" width="36" height="16" rx="3"/>`
    : `<circle class="${cls}" cx="${MOUSE.stop[0]}" cy="${MOUSE.stop[1]}" r="13"/>`;

/** A fingertip with its nail, the pad on the origin and the finger reaching down out of view. */
const FINGER =
  '<path class="hand" d="M-8 90V0a8 8 0 0 1 16 0V90Z"/><path class="nail" d="M-4 5V0a4 4 0 0 1 8 0V5Z"/>';
/** The desktop's arrow, its point on the origin. */
const ARROW = '<path class="hand" d="M0 0V17L4 13.2L6.8 19.6L9.8 18.3L7 12H12.6Z"/>';

/** The picture, drawn with a finger or with the mouse's arrow. */
export function guidePicture(touch: boolean): string {
  const { first, second } = touch ? TOUCH : MOUSE;
  return `
<svg viewBox="0 0 120 84" aria-hidden="true" focusable="false">
  ${tile(first, '<circle cx="13" cy="13" r="5.5"/>', "one")}
  ${tile(second, '<path d="M8 18L18 8"/>', "two")}
  ${stopMark(touch, "stop")}
  ${touch ? '<path class="name" d="M87 12H111"/>' : ""}
  ${stopMark(touch, "ripple")}
  ${tip(first, "one")}
  ${tip(second, "two")}
  <g class="pointer"><g transform="translate(${first[0]} ${first[1] + 2})">${touch ? FINGER : ARROW}</g></g>
</svg>`;
}

const play = (name: string) => `animation: ${name} ${ROUND}s ease-in-out 0.5s ${ROUNDS} both;`;

/** Keyframes that hold `on` between the percentages of each span, and `off` elsewhere. */
function hold(name: string, spans: readonly [number, number][], off: string, on: string) {
  const frames = spans.flatMap(([from, to]) => [
    ...(from > 0 ? [`${from}% { ${off} }`, `${from + 3}% { ${on} }`] : [`0% { ${on} }`]),
    ...(to < 100 ? [`${to}% { ${on} }`, `${to + 3}% { ${off} }`] : [`100% { ${on} }`]),
  ]);
  const start = spans[0][0] > 0 ? `0% { ${off} } ` : "";
  const end = spans[spans.length - 1][1] < 100 ? ` 100% { ${off} }` : "";
  return `@keyframes ${name} { ${start}${frames.join(" ")}${end} }`;
}

/**
 * The guide's style. At rest, which is also all that reduced motion shows, the pointer is on the
 * first control under its help, and every line of words is lit.
 */
export function guideCSS(touch: boolean): string {
  const { first, second, stop } = touch ? TOUCH : MOUSE;
  const at = ([x, y]: readonly [number, number], down = 0) =>
    `transform: translate(${x - first[0]}px, ${y - first[1] + down}px);`;
  const lit = "fill: var(--lit);";
  const dark = "fill: var(--tile);";
  const said = "color: var(--lit);";
  const waiting = "color: var(--waiting);";
  return `
.picture { flex: none; width: var(--picture); }
svg { display: block; width: 100%; height: auto; overflow: hidden; }
.tile rect { ${dark} }
.tile.one rect, .tip path { ${lit} }
.tile circle, .tile path, .tip .writing { fill: none; stroke: var(--ink); stroke-width: 2; }
.tip.two, .ripple { opacity: 0; }
.stop, .ripple { fill: none; stroke: var(--waiting); stroke-width: 1.5; }
.stop { ${touch ? "" : "stroke-dasharray: 3 3;"} }
.name { stroke: var(--waiting); stroke-width: 2; }
.ripple { stroke: var(--lit); stroke-width: 2.5; }
.hand { fill: var(--hand); stroke: var(--ink); stroke-width: 1.5; }
.nail { fill: var(--tile); }
ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--gap); min-width: 0; }
@media (prefers-reduced-motion: no-preference) {
  .pointer { ${play("travel")} }
  .tile.one rect { ${play("press-one")} }
  .tile.two rect { ${play("press-two")} }
  .tip.one { ${play("tip-one")} }
  .tip.two { ${play("tip-two")} }
  .ripple { ${play("ripple")} }
  li:nth-child(1) { ${play("say-one")} }
  li:nth-child(2) { ${play("say-two")} }
  li:nth-child(3) { ${play("say-three")} }
}
@keyframes travel {
  0% { ${at(first, 40)} }
  6%, 30% { ${at(first)} }
  35% { ${at([(first[0] + second[0]) / 2, first[1]], touch ? 12 : 4)} }
  40%, 62% { ${at(second)} }
  68% { ${at([(second[0] + stop[0]) / 2, second[1]], touch ? 12 : 4)} }
  76%, 84% { ${at(stop)} }
  92%, 97% { ${at(stop, 80)} }
  100% { ${at(first)} }
}
${hold(
  "press-one",
  [
    [5, 30],
    [97, 100],
  ],
  dark,
  lit
)}
${hold("press-two", [[39, 62]], dark, lit)}
${hold(
  "tip-one",
  [
    [9, 30],
    [97, 100],
  ],
  "opacity: 0;",
  "opacity: 1;"
)}
${hold("tip-two", [[43, 62]], "opacity: 0;", "opacity: 1;")}
${hold("ripple", [[76, 86]], "opacity: 0;", "opacity: 1;")}
${hold(
  "say-one",
  [
    [0, 33],
    [97, 100],
  ],
  waiting,
  said
)}
${hold(
  "say-two",
  [
    [33, 65],
    [97, 100],
  ],
  waiting,
  said
)}
${hold("say-three", [[65, 100]], waiting, said)}
`;
}
