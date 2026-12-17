/**
 * Whether paint runs its touch shell, decided once at start: the page's `mobile` flag
 * (`?mobile=1` or `?mobile=0`) wins, then whether the primary pointer is coarse, as a finger is.
 */
export function chooseMobile(
  search = window.location.search,
  coarse = () => window.matchMedia?.("(pointer: coarse)").matches ?? false
): boolean {
  const flag = new URLSearchParams(search).get("mobile");
  if (flag === "1" || flag === "0") {
    return flag === "1";
  }
  return coarse();
}
