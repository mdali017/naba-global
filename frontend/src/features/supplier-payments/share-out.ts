import { Decimal } from "@/lib/math";

/**
 * Shares an amount out over what is open, in the order given, until nothing is left. The same
 * rule as in the API, so what is shown before posting is what will happen.
 */
export function shareOut(available: string, open: string[]) {
  let left = new Decimal(available);
  return open.map((amount) => {
    const part = Decimal.min(left, amount);
    left = left.minus(part);
    return part.toFixed(2);
  });
}
