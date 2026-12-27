/** Patch pinned TinyJS source, or fail when it no longer reads as expected. */
export function replaceOnce(source: string, from: string, to: string): string {
  if (source.split(from).length !== 2)
    throw new Error("The pinned TinyJS source no longer matches the patch");
  return source.replace(from, () => to);
}
