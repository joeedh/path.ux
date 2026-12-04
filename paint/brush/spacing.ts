/**
 * Places dabs along a pointer's path, one every `step` pixels. The first dab is at the first
 * point, and the distance left over at the end of one segment carries into the next.
 */
export class DabSpacer {
  private _lastX = 0;
  private _lastY = 0;
  private _started = false;
  // distance travelled since the last dab
  private _carry = 0;

  constructor(public step: number) {
    this.step = Math.max(step, 0.5);
  }

  /** Adds a point and returns the dab positions it reaches, as x, y pairs. */
  add(x: number, y: number): number[] {
    if (!this._started) {
      this._started = true;
      this._lastX = x;
      this._lastY = y;
      this._carry = 0;
      return [x, y];
    }

    const dabs: number[] = [];
    const dx = x - this._lastX;
    const dy = y - this._lastY;
    const len = Math.hypot(dx, dy);

    if (len === 0) {
      return dabs;
    }

    // distance along this segment of the next dab
    let at = this.step - this._carry;

    while (at <= len) {
      const t = at / len;
      dabs.push(this._lastX + dx * t, this._lastY + dy * t);
      at += this.step;
    }

    this._carry = len - (at - this.step);
    this._lastX = x;
    this._lastY = y;

    return dabs;
  }
}

/** The distance between dabs for a brush, in pixels. */
export function dabStep(radius: number, spacing: number): number {
  return spacing * 2 * radius;
}
