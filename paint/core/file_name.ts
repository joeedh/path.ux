/** The name of a remembered file: the platform's file name, or undefined with none. */
export function rememberedFileName(ref: unknown): string | undefined {
  // a platform's FilePath carries `filename`; a path string is cut to its last part
  const raw =
    typeof ref === "string"
      ? ref
      : typeof ref === "object" && ref !== null && "filename" in ref
        ? (ref as { filename: unknown }).filename
        : undefined;
  if (typeof raw === "string" && raw !== "") {
    return raw.split(/[\\/]/).pop() || raw;
  }
  return undefined;
}

/** The name an export of the remembered file offers: "sketch.pxpaint" gives "sketch.png". */
export function exportFileName(ref: unknown): string {
  const name = rememberedFileName(ref) ?? "untitled";
  return name.replace(/(.)\.[^.]*$/, "$1") + ".png";
}
