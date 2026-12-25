/**
 * Where the lines of an axis go: steps of 1, 2 or 5 times a power of ten, from the lowest to the
 * highest value and always with zero. Other steps get labels that are rounded, such as 17K for 16,500.
 */
export function axisTicks(values: number[], most = 5) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low) / most || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((times) => times * power).find((size) => size >= rough)!;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, index) =>
    // Without the crumbs of binary fractions, for steps below one.
    Number(((first + index) * step).toPrecision(12)),
  );
}
