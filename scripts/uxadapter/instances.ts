import { type Model } from "../uxmodel/model";
import { type Term } from "../uxmodel/predicate";
import { areaDef, editors, type AdapterContext, type AreaLike } from "./read_app";

/**
 * Instances of an editor shown in several areas at once. An instance is one area of an instanced
 * scope, named by the scope and the area id, and its state is read through the term's list keyed
 * by that area id: `canvases[n].zoom` of the area 3 is `canvases[3].zoom`.
 */

/** The id of the instance one area of an instanced scope is. */
export function instanceId(scope: string, areaId: number): string {
  return `${scope}#${areaId}`;
}

/** The datapath holding one area's value of an instance term. */
export function instanceTermPath(term: Term, areaId: number): string {
  return term.path.replace("[n]", `[${areaId}]`);
}

/** Whether a scope of the model is declared instanced. */
export function isInstancedScope(model: Model, scope: string): boolean {
  return model.scopes.get(scope)?.instanced === true;
}

/** Each area that is an instance of an instanced scope of the model, with its id. */
export function instanceAreas(
  ctx: AdapterContext,
  model: Model
): { id: string; scope: string; area: AreaLike }[] {
  return editors(ctx).flatMap((area) => {
    const scope = areaDef(area).areaname;
    return isInstancedScope(model, scope)
      ? [{ id: instanceId(scope, area._area_id), scope, area }]
      : [];
  });
}

/** The instance an area is, or undefined for an area of a scope that is not instanced. */
export function instanceOfArea(model: Model, area: AreaLike): string | undefined {
  const scope = areaDef(area).areaname;
  return isInstancedScope(model, scope) ? instanceId(scope, area._area_id) : undefined;
}
