import { useSyncExternalStore } from "react";

/**
 * Minimal hash routing (reports-monthly T7, S7): the app has no router
 * dependency, so the top-level views switch on `location.hash` —
 * `#/` (or empty) renders the executive panel, `#/movimientos` the
 * operational ledger, and the Spanish feature hashes render their
 * pages. Kept dependency-free so `LedgerPage` can import it without a
 * module cycle (feature pages import ledger chrome).
 */
export type AppRoute =
  | "panel"
  | "movements"
  | "reports"
  | "savings"
  | "budgets"
  | "diagnosis"
  | "login";

const REPORTS_HASH = "#/reports";
// panel-summary T1 (S11): the operational ledger lives at
// '#/movimientos'; '#/' is reserved for the executive summary panel.
const MOVEMENTS_HASH = "#/movimientos";
// savings-plan T5: the six-account savings plan lives at '#/ahorro'.
const SAVINGS_HASH = "#/ahorro";
// annual-budget T6: the planning budget lives at '#/presupuesto',
// consistent with the existing Spanish hashes.
const BUDGETS_HASH = "#/presupuesto";
// financial-diagnosis T1 (S12): the health dashboard lives at
// '#/salud', consistent with the existing Spanish hashes.
const DIAGNOSIS_HASH = "#/salud";
// landing-page T2 (S2): '#/login' is the public authentication entry
// the landing CTA points to; it renders the existing LoginPage for an
// anonymous visitor and falls through to the app for a session.
const LOGIN_HASH = "#/login";

export function currentAppRoute(): AppRoute {
  if (typeof window === "undefined") return "panel";
  if (window.location.hash === MOVEMENTS_HASH) return "movements";
  if (window.location.hash === REPORTS_HASH) return "reports";
  if (window.location.hash === SAVINGS_HASH) return "savings";
  if (window.location.hash === BUDGETS_HASH) return "budgets";
  if (window.location.hash === DIAGNOSIS_HASH) return "diagnosis";
  if (window.location.hash === LOGIN_HASH) return "login";
  return "panel";
}

export function navigateToMovements(): void {
  window.location.hash = "/movimientos";
}

export function navigateToReports(): void {
  window.location.hash = "/reports";
}

export function navigateToSavings(): void {
  window.location.hash = "/ahorro";
}

export function navigateToBudgets(): void {
  window.location.hash = "/presupuesto";
}

export function navigateToDiagnosis(): void {
  window.location.hash = "/salud";
}

export function navigateToPanel(): void {
  window.location.hash = "/";
}

// landing-page T2 (S2): the landing's primary CTA target.
export function navigateToLogin(): void {
  window.location.hash = "/login";
}

function subscribeHash(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Reactive current route — re-renders on `hashchange`. */
export function useAppRoute(): AppRoute {
  return useSyncExternalStore(subscribeHash, currentAppRoute);
}
