/** The DOM attributes a slider reads its number constraints from. */
export const sliderDomAttributes = new Set([
  "min",
  "max",
  "integer",
  "displayUnit",
  "baseUnit",
  "labelOnTop",
  "radix",
  "step",
  "expRate",
  "stepIsRelative",
  "decimalPlaces",
  "slideSpeed",
  "sliderDisplayExp",
]);

export const SliderDefaults = {
  stepIsRelative  : false,
  expRate         : 1.0 + 1.0 / 3.0,
  radix           : 10,
  decimalPlaces   : 4,
  baseUnit        : "none",
  displayUnit     : "none",
  slideSpeed      : 1.0,
  step            : 0.1,
  sliderDisplayExp: 1.0,
};
