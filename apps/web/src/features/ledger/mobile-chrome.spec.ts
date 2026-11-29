import { describe, expect, it } from "vitest";

import { MOBILE_FAB_BOTTOM_CLEARANCE } from "./mobile-chrome";

// ledger-ux-improvements T7 (S17): when the circular '+' FAB is visible at
// the bottom of a page, the content must reserve enough bottom clearance not
// to sit underneath it. The shared constant keeps every mobile page on the
// same artboard-derived value.
describe("mobile-chrome FAB bottom clearance (ledger-ux-improvements T7, S17)", () => {
  it("exposes the exact artboard-derived clearance for the fixed FAB", () => {
    expect(MOBILE_FAB_BOTTOM_CLEARANCE).toBe(
      "calc(58px + env(safe-area-inset-bottom, 0px) + 110px)",
    );
  });

  it("is a single shared value (no per-page divergence)", () => {
    expect(typeof MOBILE_FAB_BOTTOM_CLEARANCE).toBe("string");
    expect(MOBILE_FAB_BOTTOM_CLEARANCE).toContain("env(safe-area-inset-bottom");
  });
});
