# Feature: Presupuesto anual de planificación

Módulo nuevo de presupuesto anual (planificación financiera) con partidas tipadas, cuadros agrupados por tipo y resumen mensual/anual. Reencuadra INV-PRE (control de ejecución) como evolutivo post-MVP que consumirá estas partidas.

## Specs

- S1 (L1): partidas de presupuesto con tipo `income|expense|saving|debt`, categoría (opcional), concepto, frecuencia `monthly|annual`, moneda, monto y observaciones.
- S2 (L1): cuadros agrupados por tipo (ingreso/gasto/ahorro/deuda); si no hay partidas de ahorro o deuda, esos cuadros no se muestran.
- S3 (L1): resumen de presupuesto con ingresos/gastos/ahorro/deuda normalizados a frecuencia mensual y anual (`monthly×12`, `annual/12`), agrupado por moneda — nunca sumar monedas distintas.
- S4 (L1/L2): es un módulo de **planificación**, no de control de ejecución. INV-PRE/RF-090..094 (límite mensual + ejecución + alertas) queda reformulado en docs como capa evolutiva post-MVP que consumirá estas partidas; la declaración por categoría queda subsumida por partidas `expense`.
- S5 (L2 decisión): diseño documentado en docs/01 y docs/04 junto a la implementación.
- S6 (implícito AGENTS.md): montos en minor units bigint + ISO 4217, decimal strings on the wire (INV-DIN-03); workspace-scoped; informativo, nunca bloqueante.

## Tasks

| ID | Corte | S# | Ruta | Estado | Commit / Evidencia |
|---|---|---|---|---|---|
| T1 | docs/01 + docs/04 reformulación presupuestos | S4,S5 | inline | done | commit 56a8bdf; docs/01 RF-090..094 reformulados, docs/04 sección Presupuestos reescrita con INV-PRB-01..05 + capa de ejecución post-MVP; estructural, sin runner RED aplicable |
| T2 | drizzle schema `budget_entries` + migración | S1,S6 | inline | done | commit 78cfe96; migración 0016_exotic_hairball generada con `pnpm db:generate` y aplicada con `db:migrate` a Postgres docker; estructural, sin runner RED aplicable |
| T3 | dominio: entidad + normalización + resumen (TDD) | S1,S3 | inline | done | commit 78cfe96; RED observado (2 spec files fallan, módulos inexistentes) → GREEN 28/28 specs; redondeo anual/12 = half-up documentado en budget-summary.ts |
| T4 | application: use cases CRUD + summary view (TDD) | S1,S3 | inline | done | commit 78cfe96; RED observado (5 spec files fallan, módulos inexistentes) → GREEN 46/46 specs acumulados; corrección de hipótesis: CurrencyCode acepta cualquier código de 3 letras (monedas custom), el invariante exigible es la forma ISO (CURRENCY_INVALID_CODE) |
| T5 | infrastructure: repo drizzle + rutas hono + composition + e2e | S1,S3 | inline | done | commit 78cfe96; RED observado (3 spec files, 20 tests fallan — repo/rutas inexistentes) → GREEN 71/71 specs focused; suite completa api 1967/1967 (202 files); depcruise 0 violaciones; lint+typecheck api limpios. Postgres docker activo, migración 0016 aplicada con db:migrate |
| T6 | web: api client + BudgetsPage (cuadros agrupados + resumen) + routing/nav/i18n (TDD) | S2,S3 | inline | done | sin commit (parent); RED observado (spec file falla al cargar — módulos `./api` y `./BudgetsPage` inexistentes, 0 tests) → GREEN 16/16 specs focused; suite completa web 863/863 (66 files); `tsc --noEmit` web exit 0 (0 errores, incl. archivos del corte); eslint de los archivos tocados exit 0 |
| T7 | cierre: typecheck/lint/depcruise/tests verdes, invariantes verificadas en todos los paths | S6 | inline | done | api 1967/1967 (202 files), web 863/863 (66 files), depcruise 0 violaciones, lint+typecheck limpios; INV-PRB-05 verificada en alta/edición/eliminación (e2e cross-workspace 404); RDD assess: risk medium, reviewDue false |

## Log

- L1: "En el modulo salud financiera, se muestra una card de presuspuesto, sin embargo no existe un modulo de presuspuesto, como analista financiero y especialista en UX, explora y sugeri la implementacion del modulo de presupuesto anual con tipo (ingreso/gasto/ahorro/deuda), Categoria, Concepto, Frecuencia (mensual/anual), moneda, monto y observaciones. Generando un cuadro por agrupado por tipo, ademas de un resumen de presupuesto con ingresos/gastos/ahorro/deuda de frecuencia mensual y anual. Si no se registra presupuesto para el ahorro y la deuda, simplemente no mostrar."
- L2: Consulta del usuario: "como analista financiero INV-PRE, de limite mensual, es mejor tener ambos o el nuevo propuesto es mejor y cubre lo que se pidio de manera incial" + "dejar el diseño documentado e implementar". Decisión confirmada por el análisis: el nuevo modelo subsume la declaración de INV-PRE; la ejecución (medición real vs plan, alertas, versionado) queda como capa evolutiva post-MVP consumida por Insights/Diagnóstico. Implementar completo.
- L3 (hallazgo exploración): la card `budgetDiscipline` del diagnóstico es un stub sin datos (`apps/web/src/features/diagnosis/model.ts:1569`, `budget_data_unavailable`); no existe ninguna fuente de presupuesto en API ni DB. Su alimentación con datos reales queda como evolutivo junto a la capa de ejecución.
- L4 (implementación API T2–T5, worker delegado): decisiones documentadas en código — redondeo anual/12 = round-half-up (`budget-summary.ts`); `categoryId` sin FK ni validación de existencia, referencia blanda opcional con la misma política que `ledger_transactions.categoryId`; la moneda viaja en el comando validada por forma ISO/escala (no se exige provisioning en el catálogo del workspace); el summary nunca mezcla monedas por construcción (un grupo por moneda, ordenado por código ISO).
- L5 (implementación web T6, worker delegado): decisiones documentadas en código — hash `#/presupuesto` consistente con los hashes en español existentes; icono `WalletIcon` reutilizado para el nav (icons.tsx fuera de superficie, no se creó icono nuevo); la categoría se ofrece como select opcional del catálogo del ledger (`listCategories`, misma referencia blanda que las transacciones); los subtotales por moneda de cada cuadro se calculan desde los `monthlyAmount`/`annualAmount` ya normalizados de cada partida (la política de redondeo queda solo server-side, nunca reimplementada en el cliente); las filas de ahorro/deuda del resumen se muestran por moneda solo cuando ese tipo tiene partidas en esa moneda (ingresos/gastos siempre visibles); el aviso de salidas > ingresos es `Alert severity="info"` no bloqueante y sin lenguaje culpabilizador (INV-PRB-04).

- L6 (cierre): commits en `feature/annual-budget` — 56a8bdf docs, 78cfe96 api, 3454d9a web. Riesgo: ninguno de los items 1-6 aplica (tabla nueva aditiva, sin consumidores previos, sin concurrencia nueva). Nota UX pendiente de revisión humana: MobileNav tiene 6 tabs (densidad en pantallas chicas). Evolutivos post-MVP: capa de ejecución presupuestaria (alertas/versionado) y alimentación real del indicador budgetDiscipline del diagnóstico.
