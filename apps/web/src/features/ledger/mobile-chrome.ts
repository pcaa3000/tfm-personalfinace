/**
 * ledger-ux-improvements T7 (S17): bottom clearance every mobile page that
 * renders the fixed circular '+' FAB must reserve so end-of-list content
 * never sits underneath it. The value is the artboard-derived total:
 * 58px FAB height + safe-area inset + 110px of FAB bottom offset and air.
 * Keep a single shared constant so no page diverges (Reports/Savings/
 * Budgets/Diagnosis previously reserved only +24px, which the FAB overlaps).
 */
export const MOBILE_FAB_BOTTOM_CLEARANCE =
  "calc(58px + env(safe-area-inset-bottom, 0px) + 110px)";
