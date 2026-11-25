import { PERCENT_UNITS_TOTAL } from "./savings-plan.js";

/**
 * Deterministic smallest-unit split (docs/04 ~L47-49): each bucket gets
 * `floor(amount * units / 10000)` and the residue is assigned one minor
 * unit at a time to the largest remainders, position order breaking
 * ties, so the parts always sum exactly to `amountMinor`.
 */
export function distributeMinorUnits(
  amountMinor: bigint,
  percentUnits: readonly number[],
): bigint[] {
  const total = BigInt(PERCENT_UNITS_TOTAL);
  const parts = percentUnits.map((units) => {
    const scaled = amountMinor * BigInt(units);
    return { base: scaled / total, remainder: scaled % total };
  });
  let residue =
    amountMinor - parts.reduce((sum, part) => sum + part.base, 0n);
  // Residue order: largest remainder first; equal remainders keep the
  // original position order (stable deterministic tie-break).
  const order = parts
    .map((part, index) => ({ index, remainder: part.remainder }))
    .sort((a, b) =>
      a.remainder === b.remainder
        ? a.index - b.index
        : a.remainder > b.remainder
          ? -1
          : 1,
    );
  const result = parts.map((part) => part.base);
  for (const { index } of order) {
    if (residue <= 0n) break;
    result[index] = result[index]! + 1n;
    residue -= 1n;
  }
  return result;
}
