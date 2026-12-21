import {
  DataFlags,
  DataTypes,
  type DataList,
  type DataPath,
} from "../path-controller/controller/controller_base";
import { type DataAPI, type DataStruct } from "../path-controller/controller/controller";
import { PropTypes } from "../path-controller/toolsys/toolprop_abstract";
import { bool, enumOf, num, orderedSet, ref, setOf, str, type Kind } from "../uxmodel/types";
import { type StateType } from "../uxmodel/types";
import { type TermRead } from "./types";

export interface TermOptions {
  /** Top-level paths left out, with everything under them. */
  readonly exclude?: readonly string[];
  /** The kind of the members of each list, by the list's path. */
  readonly listKinds?: ReadonlyMap<string, Kind>;
  readonly maxDepth?: number;
}

/** A property as the walker reads it, by duck type, since its class differs by type. */
interface PropLike {
  readonly type?: number;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly constructor: { readonly name: string };
}

/** Names an enum type after the path that holds it: `tools.mode` gives `ToolsMode`. */
export function typeNameOf(path: string): string {
  return path
    .replace(/\[[^\]]*\]/g, "")
    .split(/[._]/)
    .filter((part) => part !== "")
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
}

/** Gives the state type a property holds, or a reason none fits. */
export function propType(
  path: string,
  prop: PropLike
): { type?: StateType; enumValues?: Record<string, number>; why?: string } {
  switch (prop.type) {
    case PropTypes.INT:
    case PropTypes.FLOAT:
      return { type: num };
    case PropTypes.BOOL:
      return { type: bool };
    case PropTypes.STRING:
      return { type: str };
    case PropTypes.ENUM:
    case PropTypes.FLAG: {
      const values: Record<string, number> = {};
      for (const [name, value] of Object.entries(prop.values ?? {})) {
        if (typeof value === "number") {
          values[name] = value;
        }
      }
      const type = enumOf(typeNameOf(path), ...Object.keys(values));
      return { type: prop.type === PropTypes.FLAG ? setOf(type) : type, enumValues: values };
    }
    default:
      return { why: `a ${prop.constructor.name}, which no state type holds` };
  }
}

/** The structs a list's members can be, as the datapath walker in buildtools finds them. */
function elementStructs(api: DataAPI, dpath: DataPath): DataStruct[] {
  if (dpath.validStructs.length > 0) {
    return dpath.validStructs as unknown as DataStruct[];
  }
  const list = dpath.data as DataList;
  const getStruct = list.cb?.getStruct as
    ((api: DataAPI, list: unknown, key: number) => DataStruct | undefined) | undefined;
  try {
    const struct = getStruct?.(api, undefined, 0);
    return struct && Array.isArray(struct.members) ? [struct] : [];
  } catch {
    return [];
  }
}

/**
 * Reads a term for every datapath under the api's root struct, with the state type its property
 * gives. A path under a list member is keyed state, read with `keyed` set; the model has no keyed
 * state yet, so the caller keeps those apart. A list is typed only when its kind is given.
 */
export function readTerms(api: DataAPI, options: TermOptions = {}): TermRead[] {
  const out = new Map<string, TermRead>();
  const exclude = new Set(options.exclude ?? []);
  const maxDepth = options.maxDepth ?? 8;

  const walk = (struct: DataStruct, prefix: string, depth: number, visited: Set<DataStruct>) => {
    for (const dpath of struct.members) {
      const seg = dpath.apiname || dpath.path;
      const path = prefix ? `${prefix}.${seg}` : seg;
      if (!seg || exclude.has(path) || out.has(path)) {
        continue;
      }
      const keyed = prefix.includes("[");
      const readOnly = (dpath.flag & DataFlags.READ_ONLY) !== 0;
      if (dpath.type === DataTypes.PROP) {
        const prop = dpath.data as unknown as PropLike;
        out.set(path, {
          path,
          keyed,
          prop: prop.constructor.name,
          ...(readOnly ? { readOnly } : {}),
          ...propType(path, prop),
        });
      } else if (dpath.type === DataTypes.ARRAY) {
        const kind = options.listKinds?.get(path);
        const members = elementStructs(api, dpath);
        out.set(path, {
          path,
          prop: "list",
          keyed,
          memberStructs: members.map((struct) => struct.name).sort(),
          ...(kind === undefined
            ? { why: "a list whose members have no declared kind" }
            : { type: orderedSet(ref(kind)) }),
        });
        for (const child of members) {
          if (!visited.has(child) && depth < maxDepth) {
            walk(child, `${path}[n]`, depth + 1, new Set(visited).add(child));
          }
        }
      } else {
        const children =
          dpath.type === DataTypes.DYNAMIC_STRUCT
            ? [
                ...new Set([
                  dpath.data as DataStruct,
                  ...(dpath.validStructs as unknown as DataStruct[]),
                ]),
              ]
            : [dpath.data as DataStruct];
        for (const child of children) {
          if (child && Array.isArray(child.members) && !visited.has(child) && depth < maxDepth) {
            walk(child, path, depth + 1, new Set(visited).add(child));
          }
        }
      }
    }
  };

  const root = api.rootContextStruct;
  if (root !== undefined) {
    walk(root as unknown as DataStruct, "", 0, new Set([root as unknown as DataStruct]));
  }
  return [...out.values()];
}

/** Turns a datapath as a widget holds it into the path of the term it writes, if it names one. */
export function writtenPath(datapath: string): { path: string; keyed: boolean } {
  // a trailing [x] picks an item of one property, such as an enum value or a vector component
  // and a trailing == x is a check that sets the property to x
  const base = datapath.replace(/\s*==.*$/, "").replace(/\[[^\]]*\]$/, "");
  const flat = base.replace(/\[[^\]]*\]/g, "[n]");
  return { path: flat, keyed: flat.includes("[n]") };
}
