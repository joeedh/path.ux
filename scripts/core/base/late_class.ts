// For a module that tests for a class whose own module imports it. Importing the class back would
// make a cycle, which runs one of the two modules before the other is ready

/** A class that its own module hands over once it is defined. Until then no value is one. */
export class LateClass<T> {
  private _cls: (abstract new (...args: never[]) => unknown) | undefined;

  set(cls: abstract new (...args: never[]) => unknown) {
    this._cls = cls;
  }

  /** Whether `value` is an instance, as `instanceof` tells. */
  has(value: unknown): value is T {
    return this._cls !== undefined && value instanceof this._cls;
  }
}
