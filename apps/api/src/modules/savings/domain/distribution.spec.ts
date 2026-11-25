import { describe, expect, it } from "vitest";

import { distributeMinorUnits } from "./distribution.js";

const TEMPLATE_UNITS = [4000, 3000, 1000, 1000, 500, 500];

describe("distributeMinorUnits (docs/04 rounding rule)", () => {
  it("splits an exact amount with no residue", () => {
    expect(distributeMinorUnits(100n, TEMPLATE_UNITS)).toEqual([
      40n, 30n, 10n, 10n, 5n, 5n,
    ]);
  });

  it("assigns the residue to the largest remainder, position order on ties", () => {
    // 101 * [4000,3000,1000,1000,500,500] / 10000 -> floors [40,30,10,10,5,5]
    // remainders [40,30,10,10,5,5] -> the single residue unit goes to slot 0.
    expect(distributeMinorUnits(101n, TEMPLATE_UNITS)).toEqual([
      41n, 30n, 10n, 10n, 5n, 5n,
    ]);
  });

  it("always sums exactly to the amount, even when it is smaller than the buckets", () => {
    const parts = distributeMinorUnits(3n, TEMPLATE_UNITS);
    expect(parts.reduce((a, b) => a + b, 0n)).toBe(3n);
    // three largest remainders in position order: slots 0, 1, 2.
    expect(parts).toEqual([1n, 1n, 1n, 0n, 0n, 0n]);
  });

  it("breaks remainder ties by position order", () => {
    // 3 over 50/50 -> floors [1,1], remainders [50,50], residue 1 -> slot 0.
    expect(distributeMinorUnits(3n, [5000, 5000])).toEqual([2n, 1n]);
  });

  it("handles large amounts exactly, residue by largest remainder", () => {
    // remainders: slots 2,3 (9000), slot1 (7000), slot0 (6000) -> residue 4.
    expect(distributeMinorUnits(123_456_789n, TEMPLATE_UNITS)).toEqual([
      49_382_716n, 37_037_037n, 12_345_679n, 12_345_679n, 6_172_839n,
      6_172_839n,
    ]);
  });
});
