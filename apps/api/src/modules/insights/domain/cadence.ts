/**
 * Deterministic cadence normalization (analytics-insights T2/T6/T8):
 * the day-steps every consumer shares — the Monte Carlo forecast
 * projects fixed flows at these calendar-day steps, the T6 floor and
 * the T8 scenario baseline normalize a fixed group's typical amount to
 * a 30-day month with the same steps. Fixed steps (monthly = 30d,
 * quarterly = 91d) are deliberately chosen over month arithmetic so
 * the same inputs always yield the same projection — no variable
 * month lengths. This type lives in the domain because the cadence
 * name union mirrors the application's `RecurringFlowCadence` minus
 * `irregular` (domain cannot import application — depcruise).
 */
export type FixedFlowCadence =
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly";

/** Day-step per cadence band (monthly is a flat 30 days). */
export const CADENCE_STEP_DAYS: Readonly<Record<FixedFlowCadence, number>> = {
  weekly: 7,
  biweekly: 14,
  monthly: 30,
  quarterly: 91,
};

/**
 * Monthly-equivalent of a fixed group's typical amount:
 * `amount × 30 / stepDays`, half-up. A weekly 70.00 habit counts as
 * 300.00 of monthly spend, a quarterly charge as ~1/3. Callers pass
 * the step for the observed cadence — an `irregular` cadence has no
 * canonical step and the caller chooses (the T6 floor uses 30).
 */
export function monthlyEquivalentMinor(
  typicalMinor: bigint,
  stepDays: number,
): bigint {
  const step = BigInt(stepDays);
  return (typicalMinor * 30n + step / 2n) / step;
}
