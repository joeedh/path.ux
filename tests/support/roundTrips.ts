import * as nstructjs from "../../scripts/path-controller/util/nstructjs";

/** The ways to save an object and read it back. */
export const TRIPS = {
  binary<T extends object>(obj: T): T {
    const { manager } = nstructjs;
    const data = new Uint8Array(manager.writeObject([], obj));
    return manager.readObject(new DataView(data.buffer), obj.constructor as new () => T);
  },
  JSON<T extends object>(obj: T): T {
    const json = JSON.parse(JSON.stringify(nstructjs.writeJSON(obj))) as unknown;
    return nstructjs.readJSON(json, obj.constructor as new () => T);
  },
};

export const trips = Object.values(TRIPS);
