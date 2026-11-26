# Feature: Analytics & insights — liquidity radar, probabilistic forecast, anomalies, LP debt allocation, scenario engine

Roadmap document for an advanced analytics layer over confirmed `ledger_transactions` data: statistical forecasts, anomaly detection, Monte Carlo simulation, linear programming and an LLM narrative layer that only translates verified structured outputs (docs/04: "un insight informa; no cambia automáticamente transacciones ni planes"). On-demand caching design chosen; background worker stays deferred post-MVP.

## Specs

- **S1** (L1): Liquidity radar — cycle/periodicity detection over `ledger_transactions` separating fixed vs variable income and expenses (salary, rent, subscriptions vs irregular spending). Builds on the avoidable-expenses detectors precedent in `modules/reports` (hormiga, recurring_charge, monthly_recurring).
- **S2** (L1): Probabilistic forecast — 1000 Monte Carlo trajectories of cash flow over a 30–60 day horizon, producing balance bands P20/P50/P90 per day and the exact probability `P(balance < 0)`. All arithmetic is deterministic and traceable from confirmed transactions.
- **S3** (L2): On-demand forecast cache — forecast results persisted as a snapshot keyed by `(workspace, currency, date, hash of last confirmed transaction)`; a matching key returns the stored snapshot, a new confirmed/voided transaction invalidates it implicitly via the hash. No worker/queue dependency in MVP (recompute on miss, synchronously).
- **S4** (L1): Anomaly detection — silent subscription price increases, duplicate charges, and impulsive spending spikes. Anomalies are flagged and surfaced, never silently removed (docs/04 cierre: "se señalan anomalías detectadas, sin eliminarlas silenciosamente").
- **S5** (L1): LLM explanation layer — an adapter receives verified structured JSON only (bands, probabilities, detector outputs, LP allocations) and produces empathetic natural-language narrative. The LLM never performs arithmetic, projections or financial estimates itself; a deterministic template-string fallback covers the LLM-unavailable path.
- **S6** (L1, L2, L3): Debt LP — reallocate recovered savings (from avoidable-expenses potential savings) across the emergency floor plus the user's declared debts. Debt kinds (L3): `credit_card`, `mortgage`, `education`, `auto`, `business`, `personal`, `travel`, `other`. Each debt record carries user-declared `kind`, outstanding balance, rate, minimum installment, and optionally a linked `loan`/`credit_card` account (no full amortization entity in MVP — the declared profile is enough for the solver). Objective: minimize total interest paid while preserving the liquidity floor. LP treats all kinds uniformly; the kind drives UI labels and traceability. **No-debt fallback (L4, L5)**: when the user has no declared debts, the feasible set collapses to the emergency floor plus user goals — a light `goal` entity (name, target amount, optional deadline) **anchored to its corresponding `kind="savings"` account** (e.g. "independizarme" → independencia-financiera account, "viaje" → año-sabático account, "compra grande" → compras-grandes account). Same solver, objective becomes maximizing goal progress (amount + deadline give real weights). With neither debts nor goals, the engine returns the recoverable-savings figure with an honest "nothing to optimize" state instead of an empty recommendation.
- **S7** (L1): Elasticity models — classify categories as rigid vs flexible from 12 months of history, feeding scenario realism (which categories can actually be cut, and by how much).
- **S8** (L1): Counterfactual scenario engine with feature attribution — the user proposes a change (e.g. buy in 6 vs 12 installments, cut restaurants −25%) and the engine reports viability per month plus which variables drive the outcome: "6 installments breaks the emergency fund in July; 12 IS viable if restaurants −25% for 4 months".
- **S9** (L1, docs/02): Visual timeline — attractive forecast projection chart (P20/P50/P90 bands over time, Recharts). Every chart ships a textual/table equivalent per docs/02 ("todo gráfico tendrá tabla o resumen textual equivalente").

## Tasks

| ID | Corte | S# | Ruta | Estado | Commit / Evidencia |
|----|-------|----|------|--------|--------------------|
| T1 | F1 — recurring/fixed-variable detection + snapshot cache table | S1, S3 | api | done | RED 15/16 fail → GREEN 40/40 specs (insights module); suite 1493/1493; typecheck+lint+depcruise 0 viol. Commit: f87ee25 |
| T2 | F1 — Monte Carlo forecast engine + API endpoint | S2, S3 | api | pending | — |
| T3 | F1 — forecast timeline UI + Recharts install | S9 | web | pending | — |
| T4 | F2 — anomaly detectors (price increases, duplicates, spikes) | S4 | api | pending | — |
| T5 | F2 — LLM explanation adapter + template fallback | S5 | api | pending | — |
| T6 | F3 — debt registry (kind taxonomy + declared balance/rate/min installment) + LP solver | S6 | api | pending | — |
| T7 | F4 — elasticity view (rigid vs flexible categories, 12m history) | S7 | api+web | pending | — |
| T8 | F4 — counterfactual scenario engine + feature attribution | S8 | api+web | pending | — |
| T9 | F3 — goal entity (name, target amount, optional deadline) anchored to `kind="savings"` account + CRUD | S6 | api+web | pending | — |

Recommended starting cut: **F1** (T1–T3) — detection + cache + Monte Carlo + timeline delivers the first visible insight end-to-end with no worker dependency.

## Log

- **L1** (usuario): the user asked to explore an advanced analytics layer for personal finance: statistical forecasts, anomaly detection, Monte Carlo simulations, linear programming, exact numeric traceability, and an LLM layer that ONLY translates verified structured outputs into natural empathetic language and never does arithmetic or financial projections itself.
- **L2** (decisión): user chose the on-demand caching design (forecast snapshot keyed by workspace+currency+date+last-transaction hash; worker stays deferred in MVP); LP kept but reformulated onto declared-rate/min-payment profiles on `loan`/`credit_card` accounts instead of a full Debt entity; roadmap documented in this file, all tasks `pending`, no code.
- **L3** (usuario): user expanded the debt scope — debts can be credit card, mortgage, education, auto, business, personal, travel, etc. S6/T6 reformulated: a light debt registry with a `kind` taxonomy plus declared balance/rate/min-installment, instead of only account-level profiles.
- **L4** (decisión): no-debt path for the LP — without declared debts the optimization reallocates recoverable savings across the emergency floor and savings goals (maximize goal progress); without debts and goals it surfaces the recoverable-savings amount with a "nothing to optimize" state, never an empty recommendation.
- **L5** (usuario): user chose tangible goals (option B) — a `goal` entity with name, target amount and deadline, each **anchored to the corresponding `kind="savings"` account** (e.g. independizarse → independencia-financiera, compra grande → compras-grandes, vacaciones → año-sabático). T9 added for the entity + CRUD in F3.
- **L6** (proceso): T1 implementation started under strict TDD — specs before implementation; `GET /api/v1/insights/recurring-flows` (S1) + `insights_forecast_snapshots` table/port/adapter + read route (S3), table named `insights_forecast_snapshots` following the module-prefix naming convention.
