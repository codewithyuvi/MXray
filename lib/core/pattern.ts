/**
 * Works out the shape of an address, for example "first.last" or "flast".
 * With a name the answer is exact. Without one, only shapes with a separator
 * can be told apart: "jsmith" and "john" look the same, so those return null.
 */
export function findPattern(local: string, name?: string | null): string | null {
  const base = local.split("+")[0]!;
  const words = (name ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

  if (words.length) {
    const first = words[0]!;
    const last = words.length > 1 ? words.at(-1)! : null;
    if (base === first) return "first";
    if (last) {
      const parts: [string, string][] = [
        ["first", first], ["last", last], ["f", first[0]!], ["l", last[0]!],
      ];
      if (base === last) return "last";
      for (const [nameA, a] of parts) {
        for (const [nameB, b] of parts) {
          if (nameA[0] === nameB[0]) continue;
          for (const separator of ["", ".", "_", "-"]) {
            if (base === a + separator + b) return nameA + separator + nameB;
          }
        }
      }
    }
  }

  const shape = base.match(/^([a-z]+)([._-])([a-z]+)$/);
  if (!shape) return null;
  const [, a, separator, b] = shape;
  if (a!.length === 1 && b!.length === 1) return null;
  return `${a!.length === 1 ? "f" : "first"}${separator}${b!.length === 1 ? "l" : "last"}`;
}
