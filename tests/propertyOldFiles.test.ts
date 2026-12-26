import { describe, expect, test } from "vitest";
import { Graph } from "../scripts/graph/graph";
import { GroupDef } from "../scripts/graph/group";
import {
  EnumProperty,
  FloatProperty,
  StringProperty,
  type ToolPropertyBase,
} from "../scripts/path-controller/toolsys/toolprop";
import { loadFile, type FileFull } from "../scripts/simple/file";
import {
  bytesOf,
  migrated,
  oldCarriers,
  oldProperties,
  refusal,
  type Route,
  ROUTE_NAMES,
  ROUTES,
  type Saved,
} from "./support/oldPropertyFiles";
import {
  buildHolder,
  type Carrier,
  CARRIERS,
  OVERRIDE,
  overridden,
  type OwnRangeProperty,
  type PropertyHolder,
} from "./support/propertyCarriers";
import { differences, propertyState, rounded } from "./support/propertyState";
import { PROPERTY_CASES } from "./support/savedProperties";

// Files written in version 2 of the property layout, and older ones, still give the properties
// they were written from (documentation/plans/property-struct-format.md)

interface Case extends Carrier {
  name: string;
  saved: Saved;
  schema: string;
}

const CASES: Case[] = [
  ...Object.entries(PROPERTY_CASES).flatMap(([name, { fresh, changed }]) =>
    Object.entries({ fresh, changed }).map(([state, build]) => ({
      name  : `${name}, ${state}`,
      saved : oldProperties.properties[`${name}, ${state}`],
      schema: oldProperties.schema,
      cls   : fresh().constructor as new () => object,
      build,
      properties: (loaded: object) => ({ property: loaded as ToolPropertyBase }),
    }))
  ),
  ...Object.entries(CARRIERS).map(([name, carrier]) => ({
    ...carrier,
    name,
    saved : oldCarriers.carriers[name],
    schema: oldCarriers.schema,
  })),
];

interface Fault {
  what: string;
  /** The paths it makes wrong, on which routes and in which cases. */
  path: RegExp;
  routes: readonly Route[];
  cases: RegExp;
}

const UI_RANGE_FAULT: Fault = {
  what  : "no UI range loads as one of 1e17",
  path  : /numeric\.uiRange$/,
  routes: ["binary"],
  cases : /^(Int|Float|Vec.|Quat)Property, fresh|^ListProperty|^an? |^app /,
};

/** What a load gets wrong today. Stage 2 of the plan mends these and takes them out. */
const FAULTS: Fault[] = [
  UI_RANGE_FAULT,
  {
    what  : "a fraction in an enum loads as 0",
    path  : /property\.(value|categories\.enum\.values\.HALF)$/,
    routes: ROUTE_NAMES,
    cases : /^an enum with a fraction$/,
  },
  {
    what  : "the value of an enum with none loads as text",
    path  : /property\.value$/,
    routes: ROUTE_NAMES,
    cases : /^(Enum|Flag)Property, fresh$/,
  },
  {
    what  : "a quaternion loads as a Vector4",
    path  : /property\.value\.(Quat|Vector)$/,
    routes: ROUTE_NAMES,
    cases : /^QuatProperty/,
  },
  {
    what  : "an ArrayBuffer loads as a Uint8Array",
    path  : /property\.value\.(ArrayBuffer|Uint8Array)$/,
    routes: ROUTE_NAMES,
    cases : /^ArrayBufferProperty/,
  },
];

/** The JSON of these does not validate today. Stage 3 of the plan mends it. */
const REFUSED = /^Mat4Property/;

function statesOf(carrier: Carrier, object: object): Record<string, unknown> {
  const states = Object.entries(carrier.properties(object)).map(([key, prop]) => {
    const state = Object.entries(propertyState(prop));
    const kept = state.filter(([name]) => carrier.keeps?.includes(name) ?? true);
    return [key, Object.fromEntries(kept)] as const;
  });
  return Object.fromEntries(states);
}

/** The paths of what a load by `route` gives differently from what was saved. */
async function wrongPaths(one: Case, route: Route): Promise<string[]> {
  const want = statesOf(one, await one.build());
  const got = statesOf(one, ROUTES[route](one.saved, one.schema, one.cls));
  return route === "binary" ? differences(rounded(want), rounded(got)) : differences(want, got);
}

test("the fixtures hold every case", () => {
  expect(CASES.filter(({ saved }) => saved === undefined)).toEqual([]);
});

describe.each(ROUTE_NAMES)("a version 2 file, by %s", (route) => {
  test.each(CASES)("$name", async (one) => {
    const known = FAULTS.filter(
      ({ routes, cases }) => routes.includes(route) && cases.test(one.name)
    );
    const wrong = await wrongPaths(one, route);
    expect(wrong.filter((path) => !known.some((fault) => fault.path.test(path)))).toEqual([]);
  });
});

test.each(FAULTS)("a known fault is still there: $what", async ({ path, routes, cases }) => {
  for (const route of routes) {
    const found = await Promise.all(
      CASES.filter(({ name }) => cases.test(name)).map((one) => wrongPaths(one, route))
    );
    expect(found.flat().some((wrong) => path.test(wrong))).toBe(true);
  }
});

test.each(CASES)("the JSON of $name validates once migrated", ({ name, saved, cls }) => {
  const refused = refusal(migrated(saved, cls), cls);
  if (REFUSED.test(name)) {
    expect(refused).toMatch(/isPersp/);
  } else {
    expect(refused).toBe("");
  }
});

// the file holds the field, and a load today drops it; stage 3 of the plan mends that
test.fails.each(ROUTE_NAMES)("a class keeps a `range` field of its own, by %s", (route) => {
  const { cls } = CARRIERS["a class with its own range"];
  const saved = oldCarriers.carriers["a class with its own range"];
  const loaded = ROUTES[route](saved, oldCarriers.schema, cls) as OwnRangeProperty;
  expect(loaded.range).toEqual([3, 4]);
});

describe("a file of the simple framework", () => {
  const { files } = oldCarriers;

  test.each([
    { form: "binary", data: bytesOf(files) },
    { form: "JSON", data: files.json },
  ])("gives its properties from $form", ({ data }) => {
    const args = { doScreen: false, resetOnLoad: false };
    const file = loadFile({}, args, structuredClone(data)) as FileFull;
    const loaded = (file.objects[0] as PropertyHolder).properties.map(propertyState);
    const saved = buildHolder().properties.map(propertyState);
    const wrong = differences(rounded(saved), rounded(loaded));
    expect(wrong.filter((path) => !UI_RANGE_FAULT.path.test(path))).toEqual([]);
  });
});

test("an instance of a group keeps its override through a load and a new sync", async () => {
  const { carriers } = oldCarriers;
  const route = ROUTES["migrated JSON"];
  const graph = route(carriers["a graph"], oldCarriers.schema, Graph);
  const def = route(carriers["a group definition"], oldCarriers.schema, GroupDef);
  expect(overridden(graph).getValue()).toBe(OVERRIDE.instance);

  graph.groupLoader = () => Promise.resolve(def);
  const report = await graph.resolveGroups();
  expect(report.failed).toEqual([]);
  expect(overridden(graph).getValue()).toBe(OVERRIDE.instance);
  expect(overridden(graph).wasSet).toBe(true);
});

describe("a property from before version 2 was complete", () => {
  const { older } = oldCarriers;

  /** The routes that read `name`, each with what it gives. */
  function loads<T extends ToolPropertyBase>(
    name: string,
    cls: new () => T,
    routes: readonly Route[] = ROUTE_NAMES
  ): T[] {
    return routes.map((route) => ROUTES[route](older[name], older[name].schema, cls));
  }

  test("an enum tells given descriptions apart by their text", () => {
    const name = "an enum from before given descriptions were marked";
    for (const prop of loads(name, EnumProperty)) {
      expect(prop.enum.values).toEqual({ draw: 0, erase: 1, smear: 2 });
      expect(prop.enum.descriptions.draw).toBe("Paint strokes");
      expect(prop.enum.hasDescription("draw")).toBe(true);
      // the limit of an old file: a given description equal to the made name reads as filled
      expect(prop.enum.hasDescription("erase")).toBe(false);
      expect(prop.enum.hasDescription("smear")).toBe(false);
    }
  });

  test("a float has its decimal places, which do not count as chosen", () => {
    const name = "a float from before chosen decimal places were marked";
    for (const prop of loads(name, FloatProperty)) {
      expect(prop.getValue()).toBe(0.25);
      expect(prop.numeric.decimalPlaces).toBe(2);
      expect(prop.numeric.explicit.has("decimalPlaces")).toBe(false);
    }
  });

  test.each([
    { name: "a multiline string of version 1", multiline: true, value: "two\nlines" },
    { name: "a single line string of version 1", multiline: false, value: "one line" },
  ])("$name", ({ name, multiline, value }) => {
    for (const route of ROUTE_NAMES) {
      const [prop] = loads(name, StringProperty, [route]);
      expect(prop.getValue()).toBe(value);
      expect(prop.uiname).toBe("Note");
      expect(prop.icon2).toBe(4);
      expect(prop.access.private).toBe(true);
      // a known fault, which stage 3 of the plan mends: only a migration reads `multiLine`
      const lost = route === "JSON with the file's schema";
      expect(prop.text.ui.multiline).toBe(multiline && !lost);
      expect(prop.text.idleTimeout).toBeUndefined();
    }
  });

  // its JSON lacks fields such as `uiname`, so it does not validate once migrated
  test.each([
    { name: "a float of the oldest form", cls: FloatProperty, value: 3 },
    { name: "a string of the oldest form", cls: StringProperty, value: "old" },
  ])("$name", ({ name, cls, value }) => {
    const routes: Route[] = ["binary", "JSON with the file's schema"];
    for (const prop of loads<ToolPropertyBase>(name, cls, routes)) {
      expect(prop.getValue()).toBe(value);
      expect(prop.type).toBe(new cls().type);
      expect(prop.access.private).toBe(true);
      expect(prop.access.readOnly).toBe(false);
      expect(prop.flag & (1 << 25)).toBe(1 << 25);
    }
  });
});
