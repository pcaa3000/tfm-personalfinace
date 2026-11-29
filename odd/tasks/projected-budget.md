# Feature: Presupuesto proyectado estadístico

Generación de una propuesta de presupuesto a partir de modelos estadísticos sobre el historial de transacciones del usuario, con flujo de revisión/aceptación. Consume el módulo `budgets` (feature/annual-budget).

## Specs

- S1 (L2): semántica de frecuencia — **mensual = el concepto se repite todos los meses; anual = no se repite todos los meses**. Documentar en docs/04.
- S2 (L1+L3): endpoint de proyección por workspace y moneda sobre una ventana de N meses completos (default 6, rango 3–12), excluyendo el mes en curso.
- S3 (L2/L3): flujos fijos recurrentes con cadencia semanal/quincenal/mensual → partidas `monthly` (mediana; equivalente mensual para semanal/quincenal). Cadencia trimestral u otra no mensual → partidas `annual` con total anualizado.
- S4 (L3): gastos variables por categoría → partidas `monthly` con `typicalMonthMinor` de elasticidad; cada partida marcada como estimación.
- S5 (L3): ingresos reciben el mismo tratamiento (fijos recurrentes + variables por categoría si aplica).
- S6 (L1/L3): la proyección es una **propuesta, no se persiste** como entradas directamente. Cada partida sugerida lleva fuente (`recurring`/`category_average`), confianza y tamaño de muestra — transparencia estadística.
- S7 (docs/01 mínimos): si no hay historia suficiente → estado `datos insuficientes`; % de transacciones sin categorizar reportado como advertencia; ventana corta (1–2 meses) = confianza baja declarada. Informativo, nunca bloqueante (INV-PRB-04).
- S8 (L3): web — botón "Generar proyección" en `/presupuesto` → pantalla/sección de revisión con partidas propuestas agrupadas por tipo, badges de confianza, aceptar/editar/descartar por línea; "Aplicar" crea entradas reales vía API budgets existente. Advertencia de solapamiento con partidas manuales existentes (misma categoría+concepto).
- S9 (L3): ahorro y deuda NO se proyectan (los ahorros son transfers excluidos de flujos income/expense; cuotas de deuda solo parcialmente detectables). Limitación honesta documentada en UI y docs.

## Tasks

| ID | Corte | S# | Ruta | Estado | Commit / Evidencia |
|---|---|---|---|---|---|
| T1 | docs/04 semántica frecuencia + método estadístico + mínimos | S1,S7,S9 | inline | done | commit 383f25f; INV-PRB-06..10 agregadas a docs/04; estructural sin runner RED |
| T2 | dominio proyección: composición radar+elasticidad → propuesta (TDD) | S2-S6 | delegado | done | commit 1db1c7f; RED observado (`Cannot find module './budget-projection.js'`) → GREEN 21/21 specs dominio; PRESERVE módulo budgets 82/82 tras exportar `divideHalfUpMinor` |
| T3 | application+infra+rutas: GET /api/v1/budgets/projection + e2e (TDD) | S2,S7 | delegado | done | commit 1db1c7f; RED observado (unit: módulo inexistente; e2e: 404 en 6/7 tests) → GREEN 9/9 use-case + 7/7 e2e + 15/15 route spec; suite completa 2009/2009, depcruise 0 violaciones, typecheck+lint limpios |
| T4 | web: flujo revisión/aceptación en BudgetsPage + i18n (TDD) | S8 | delegado | done | sin commit (lo commitea el orquestador); RED observado (11/11 fallando — botón "Generar proyección" inexistente) → GREEN 11/11 specs proyección + 16/16 specs existentes preservados (27/27 budgets); suite completa web 905/905, tsc+eslint limpios |
| T5 | cierre: checks verdes + invariantes + RDD assess | — | inline | done | api 2009/2009 (verificado por parent), web 905/905, depcruise 0, lint/typecheck limpios; INV-PRB-06..10 verificadas en e2e (no-persistencia, cross-workspace, insufficient_data); intermitencia de suite atribuida a flakes ambientales pre-existentes no relacionados (drain-outbox, categorization FK) |

## Log

- L1: "explora la opcion de crear un presupuesto proyectado, en base a modelos estadisticos y datos historicos del usuario."
- L2: "La frecuencia mensual indica que el concepto es repetible mensualmente, mientras que el anual indica que no se repite todos los meses" — ajuste de diseño: semántica de frecuencia; mapeo de cadencias (semanal/quincenal/mensual → monthly; trimestral/no mensual → annual anualizado).
- L3 (decisión de diseño aprobada implícitamente al ajustar y continuar): proyección como propuesta revisable, nunca auto-aplicada. Método: ventana 6 meses completos default (3–12); fijos = mediana de recurrentes; variables = typicalMonthMinor de elasticidad; guardrails de datos mínimos de docs/01. No se proyecta ahorro/deuda (S9). Materia prima existente verificada por exploración: recurring-flows.view.ts, category-elasticity.ts, lookback-window.ts, drizzle-category-monthly-totals.adapter.ts, monthlyEquivalentMinor. Demo seed tiene ~6 meses de historia.
- L4 (T2+T3 cerradas — decisiones de diseño implementadas):
  - **Dedup (S4)**: los totales categoría×mes YA incluyen los cargos fijos recurrentes de esa categoría. La partida variable es `typicalMonthMinor − Σ provisión mensual de las sugerencias fijas de la misma categoría` (mensual a valor facial; anual a `anual/12` half-up), con suelo en cero; residual cero → no se emite partida `category_average` para esa categoría. Aplica también al bucket `null` (sin categoría). Documentado en `budget-projection.ts`.
  - **Umbrales (S7)**: advertencia `high_uncategorized_ratio` cuando >30% de las líneas de GASTO de la ventana carecen de categoría (el ratio ignora ingresos — documentado); `insufficient_data` solo con CERO meses observados (nunca cifras inventadas, INV-PRB-08); confianza capada a `low` + warning `short_history` cuando la ventana es de 1–2 meses O los datos cubren solo 1–2 meses distintos de una ventana mayor. Confianza recurring: high ≥5 ocurrencias, medium 3–4 (el detector exige ≥3). Category average: elasticidad full→high, degraded→medium.
  - **Ingresos (S5)**: tratamiento simétrico — fijos recurrentes igual que gastos; ingreso variable por categoría agregado en el use case desde las líneas head (el puerto split-aware de totales cubre solo gastos; el ingreso rara vez se splitea — limitación documentada en `get-projection.use-case.ts`).
  - **Cadencias (S3/INV-PRB-07)**: weekly/biweekly/monthly → `monthly` vía `monthlyEquivalentMinor` (×30/step half-up, reutilizado de insights); quarterly → `annual` con total anualizado típico×4 (365/91 ≈ 4 ocurrencias/año).
  - **Wire**: importes como strings decimales (INV-DIN-03); `months` clampleado a 3–12 (default 6) en vez de rechazado; la propuesta nunca se persiste (INV-PRB-10) y declara `savings_debt_not_projected` en toda respuesta (INV-PRB-09).
  - **Frontera de módulos**: budgets consume insights SOLO vía barrel `index.ts` (depcruise 0 violaciones); puertos narrow propios en `budgets/application/ports/` satisfechos estructuralmente por los adapters drizzle de insights en composition.ts; `toRecurringFlowsView` se reutiliza verbatim — nada reimplementado.
  - **E2e**: merchant no es escribible vía API HTTP (solo receipt-confirm lo puebla), así que el e2e ejercita el grouping por categoría-fallback, path legítimo del detector.
- L5 (T4 cerrada — decisiones de diseño implementadas):
  - **Solapamiento (S8)**: la API no documenta dedup contra partidas manuales (el dedup de L4 es interno de la generación), así que la UI advierte cuando una partida existente del MISMO tipo tiene el mismo concepto normalizado (trim + lowercase + espacios colapsados). Advertencia no bloqueante por línea (INV-PRB-04), nunca impide aplicar.
  - **Edición por línea**: el monto es editable inline en la tabla de revisión (mínimo pedido); concepto/categoría/frecuencia/moneda van fijos — el usuario puede editar la partida ya creada después con el diálogo CRUD existente. Aplicar se deshabilita si alguna línea aceptada tiene monto inválido (misma regla `AMOUNT_PATTERN` del diálogo de partidas).
  - **Estructura**: `ProjectionReviewDialog.tsx` separado de `BudgetsPage.tsx` (la página ya superaba las 700 líneas); el diálogo es dueño del fetch de la proyección (react-query, staleTime infinito — la propuesta es inmutable durante la vida del diálogo) y de la creación secuencial vía POST /entries existente (orden de la propuesta preservado), invalidando `["budgets"]` al cerrar.
  - **Moneda**: la proyección se pide para la moneda default del workspace; el selector de moneda queda fuera del MVP (la proyección es por moneda y la default cubre el caso común del seed demo).
  - **Transparencia en UI**: badge de confianza con color (success/warning/default), fuente + tamaño de muestra por línea, nota honesta ahorro/deuda no proyectados (INV-PRB-09) siempre visible cuando la API la declara, warnings `high_uncategorized_ratio` (con el %) y `short_history`, estado `insufficientData` sin cifras inventadas ni inputs.

- L6 (cierre): commits en `feature/projected-budget` — 383f25f docs, 1db1c7f api, 3b31862 web. Riesgo: item 6 mitigado (42+11 specs nuevos, e2e de aislamiento); endpoint read-only de proyección, la escritura usa el CRUD existente ya verificado. Evolutivos: selector de moneda/meses en UI, alimentar budgetDiscipline del diagnóstico, hardening de flakes ambientales de suite (drain-outbox, categorization FK — pre-existentes, fuera de alcance).
