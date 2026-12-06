import { type Finding } from "./check_frame";
import { familyMember, nodeId, type FamilyDef, type Model, type RouteDef } from "./model";

/**
 * What a computation read of a model's declarations, as tokens: `command` for a scan of the
 * table, `command:x` for a lookup of one entry, and `command:x#requires` for one field of it.
 * `command:x#*` is a read of every field, such as a deep compare.
 */
export type Touched = ReadonlySet<string>;

/**
 * What a problem or a broken assumption is about, as tokens in the same form as `Touched`. A
 * table (`family`) concerns every read of the table; an entry (`node:a/x`) every read of a field
 * of that entry; a field (`command:x#requires`) only reads of that field.
 */
export type Concerns = readonly string[];

const mapTables = {
  commands: "command",
  nodes   : "node",
  keymaps : "keymap",
  chains  : "chain",
  machines: "machine",
  surfaces: "surface",
  scopes  : "scope",
} as const;

/** The token of a family, by the node id its pattern would give. */
export function familyToken(family: FamilyDef): string {
  return `family:${nodeId({ scope: family.scope, key: family.pattern })}`;
}

const listTables = {
  families: (family: FamilyDef) => familyToken(family),
  routes  : (route: RouteDef) => `route:${route.command}`,
} as const;

type Wrap = (value: object, token: string, implied?: (key: string) => string[]) => object;

/**
 * What reading a route's node reads besides: a press on a button or a menu row runs the command
 * the control declares, so the route rests on that declaration of the node or of its family.
 */
function routeImplies(model: Model, route: RouteDef): (key: string) => string[] {
  return (key) => {
    if (key !== "node" || route.node === undefined || !["button", "menu"].includes(route.via)) {
      return [];
    }
    const node = route.node;
    return [
      `node:${node}#command`,
      ...model.families
        .filter(
          (family) =>
            familyMember(family, node) !== undefined ||
            nodeId({ scope: family.scope, key: family.pattern }) === node
        )
        .map((family) => `${familyToken(family)}#command`),
    ];
  };
}

function viewOf<V extends object>(
  map: ReadonlyMap<string, V>,
  table: string,
  touched: Set<string>,
  wrap: Wrap
): Map<string, V> {
  const at = (key: string) => `${table}:${key}`;
  const value = (key: string, def: V) => wrap(def, at(key)) as V;
  // a scan that hands out the ids reads each entry, since an id such as a node's holds its scope
  const all = (ids: boolean) => {
    touched.add(table);
    return [...map.entries()].map(([key, def]): [string, V] => {
      if (ids) {
        touched.add(at(key));
      }
      return [key, value(key, def)];
    });
  };
  const view = {
    get: (key: string) => {
      touched.add(at(key));
      const def = map.get(key);
      return def === undefined ? undefined : value(key, def);
    },
    has: (key: string) => {
      touched.add(at(key));
      return map.has(key);
    },
    get size() {
      touched.add(table);
      return map.size;
    },
    keys: () =>
      all(true)
        .map(([key]) => key)
        .values(),
    values: () =>
      all(false)
        .map(([, def]) => def)
        .values(),
    entries        : () => all(true)[Symbol.iterator](),
    forEach: (fn: (def: V, key: string, self: unknown) => void, self?: unknown) =>
      all(true).forEach(([key, def]) => fn.call(self, def, key, view)),
    [Symbol.iterator]: () => all(true).values(),
  };
  return view as unknown as Map<string, V>;
}

function listOf<V extends object>(
  list: readonly V[],
  table: string,
  token: (def: V) => string,
  touched: Set<string>,
  wrap: Wrap,
  implied?: (def: V) => (key: string) => string[]
): V[] {
  return new Proxy(list as V[], {
    get(target, key, receiver) {
      if (typeof key === "string" && (key === "length" || /^\d+$/.test(key))) {
        touched.add(table);
        const def = Reflect.get(target, key, receiver) as unknown;
        return typeof def === "object" && def !== null
          ? wrap(def, token(def as V), implied?.(def as V))
          : def;
      }
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
}

/**
 * Runs `work` on a view of the model that records which declarations it reads. Everything else
 * on the model is passed through unchanged.
 */
export function touching<T>(
  model: Model,
  work: (model: Model) => T
): { readonly result: T; readonly touched: Touched } {
  const touched = new Set<string>();
  const wrappers = new WeakMap<object, object>();
  const wrap: Wrap = (value, token, implied) => {
    const known = wrappers.get(value);
    if (known !== undefined) {
      return known;
    }
    const field = (key: string | symbol) => {
      if (typeof key === "string") {
        touched.add(`${token}#${key}`);
        implied?.(key).forEach((also) => touched.add(also));
      }
    };
    const proxy = new Proxy(value, {
      get(target, key, receiver) {
        field(key);
        return Reflect.get(target, key, receiver) as unknown;
      },
      has(target, key) {
        field(key);
        return Reflect.has(target, key);
      },
      ownKeys(target) {
        touched.add(`${token}#*`);
        return Reflect.ownKeys(target);
      },
    });
    wrappers.set(value, proxy);
    return proxy;
  };
  const views = new Map<string | symbol, unknown>();
  const viewed = new Proxy(model, {
    get(target, key, receiver) {
      if (views.has(key)) {
        return views.get(key);
      }
      const value = Reflect.get(target, key, receiver) as unknown;
      let view: unknown = undefined;
      if (typeof key === "string" && key in mapTables) {
        const table = mapTables[key as keyof typeof mapTables];
        view = viewOf(value as ReadonlyMap<string, object>, table, touched, wrap);
      } else if (key === "families") {
        view = listOf(target.families, "family", listTables.families, touched, wrap);
      } else if (key === "routes") {
        view = listOf(target.routes, "route", listTables.routes, touched, wrap, (route) =>
          routeImplies(target, route)
        );
      }
      if (view === undefined) {
        return value;
      }
      views.set(key, view);
      return view;
    },
  });
  return { result: work(viewed), touched };
}

// the tables and the entries a set of reads touched, built once for each set
const indexes = new WeakMap<Touched, { tables: Set<string>; entries: Set<string> }>();

function indexOf(touched: Touched) {
  let index = indexes.get(touched);
  if (index === undefined) {
    index = { tables: new Set(), entries: new Set() };
    for (const token of touched) {
      const colon = token.indexOf(":");
      const hash = token.indexOf("#");
      index.tables.add(colon < 0 ? token : token.slice(0, colon));
      index.entries.add(hash < 0 ? token : token.slice(0, hash));
    }
    indexes.set(touched, index);
  }
  return index;
}

/** True when a read in `touched` may rest on what one of `concerns` is about. */
export function meets(concerns: Concerns, touched: Touched): boolean {
  const index = indexOf(touched);
  return concerns.some((concern) => {
    if (!concern.includes(":")) {
      return index.tables.has(concern);
    }
    const hash = concern.indexOf("#");
    if (hash >= 0) {
      return touched.has(concern) || touched.has(`${concern.slice(0, hash)}#*`);
    }
    return index.entries.has(concern);
  });
}

/** The concerns of a finding that reports a broken assumption, where it names them. */
export const concernsOf = new WeakMap<Finding, Concerns>();
