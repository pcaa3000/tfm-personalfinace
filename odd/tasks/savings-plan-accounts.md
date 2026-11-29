# Feature: plan de ahorro con 6 cuentas reales (`kind="savings"`)

Cuentas de ahorro reales (decisión B del usuario: no proyección virtual) con
porcentajes configurables, recomendación de ahorro y transferencias masivas/
individuales desde la cuenta corriente.

## Specs

- S1 (L2): las cuentas de ahorro son cuentas reales `kind="savings"` (no la
  proyección virtual de `docs/04` §Siete particiones).
- S2 (L2 + `docs/04` plantilla base ~L384-398): al iniciarse la funcionalidad de
  ahorro se crean las 6 cuentas con la plantilla base: Independencia Financiera
  40%, Millonaria 30%, Año Sabático 10%, Compras Grandes 10%, Generosidad 5%,
  Impuestos 5%.
- S3 (L1 + L3): recomendación de ahorro = porcentaje configurable del usuario
  (referencia inicial 10%) sobre ingresos confirmados del período; con ≥3 meses
  con datos se recomienda el promedio ahorrado de los meses anteriores. La
  recomendación es informativa: el usuario decide el monto/porcentaje.
- S4 (L1): el porcentaje de cada cuenta es configurable; los porcentajes activos
  deben sumar 100%.
- S5 (L2 + L3): la vista muestra el cuadro con las 6 cuentas con: saldo actual,
  porcentaje configurado, ingreso del mes **sugerido** (según % × recomendación)
  e ingreso del mes **transferido** (real, acumulado del mes).
- S6 (L1): desde esta ventana se transfiere desde la cuenta corriente (o cuenta
  de ingresos) hacia las cuentas de ahorro, de manera masiva (distribución por
  porcentajes configurados, con redondeo determinista del residuo según
  `docs/04` ~L47-49) o individual (una cuenta, monto libre).
- S7 (L1): las cuentas de ahorro se pueden usar para realizar compras o
  inversiones (path de gasto existente acepta cualquier cuenta como fuente).
- S8 (L5): el primer campo con label flotante de “Configurar plan de ahorro”
  debe tener aire superior dentro del contenedor scrolleable del diálogo, de
  modo que “% objetivo de ahorro” no quede recortado; la corrección no puede
  depender solo de `padding-top` en `DialogContent`, porque la regla MUI de
  `DialogTitle + DialogContent` puede dejarlo en cero.

## Tasks

| ID | Corte | S# | Ruta | Estado | Commit / Evidencia |
|----|-------|----|------|--------|--------------------|
| T1 | Módulo `savings` api: tabla de plan (porcentajes por cuenta, % objetivo), bootstrap idempotente que crea las 6 cuentas `savings` al iniciar | S1, S2 | worker | done | 64065f3; RED→GREEN 6 specs→32/32; e2e 6 cuentas en GET /accounts |
| T2 | `GET /api/v1/savings/summary`: por cuenta → saldo actual, %, sugerido y transferido del mes; recomendación (10% configurable vs promedio ≥3 meses) | S3, S5 | worker | done | 64065f3; basis reference/average ≥3 meses; % en unidades 10000=100.00% |
| T3 | `PATCH /api/v1/savings/plan`: actualizar % objetivo y porcentajes por cuenta, validando suma 100% | S4 | worker | done | 64065f3; PATCH rechaza suma≠10000 |
| T4 | `POST /api/v1/savings/distribute`: transferencia masiva desde cuenta origen, distribuye monto por % con redondeo determinista; individual vía `POST /transactions` existente | S6 | worker | done | 64065f3; 101→41/30/10/10/5/5 atómico en una db.tx; 51/51 specs savings; suite 1452 |
| T5 | Página web `features/savings/`: ruta `#/ahorro`, grid 6 cuentas, acciones masiva/individual, i18n es/en, nav | S5, S6 | worker | done | 76f9b04; RED→GREEN spec impl ausente→14/14; suite web 532; contrato real: Minor strings, targetPercent/currency top-level, PATCH requiere set completo |
| T6 | Verificar compra/inversión desde cuenta savings end-to-end (spec) | S7 | inline | done | spec e2e agregado: expense desde `savings` 201, balanceMinor 400→0, transferredThisMonth intacto; 7/7 e2e |
| T7 | Fix visual: label "% objetivo de ahorro" recortado en ConfigDialog (`DialogContent` pt 1→2) | S5 | inline | done | 0d71f05; spec savings 6/6 |
| T8 | Fix visual real: headroom interno para "% objetivo de ahorro" en ConfigDialog; corrige la recurrencia de T7 causada por padding-top inefectivo en DialogContent | S8 | inline | done | commit 4e67766; RED→GREEN: 2 fallos/25 pasan compartidos con budgets → 27/27 enfocados; suite web final 71 archivos/989 tests verdes; typecheck+eslint enfocados verdes; verificación visual CDP/Chromium mobile 390px confirma label dentro del contenido por 3px |

## Log

- L1: «Explora la opcion de la feature de ahorro, como referencia inicial 10% de
  Ingresos, este monto es configurable y de acuerdo a mas data se tenga se debe
  recomendar el promedio ahorrado de los meses anteriores. El monto ahorrado
  esta distribuido en las 6 cuentas de ahorro, el porcentaje de cada cuenta es
  configurable. desde esta ventana puedes transferir desde la cuenta de
  corriente o de ingresos hacia estas cuentas de ahorro, de manera masiva o
  individual. Asi mismo estas cuentas se deberian poder usar realizar compras o
  inversiones.»
- L2: «Vamos por la B, pero las cuentas se crearan cuando se de inicio desde la
  cuenta de ahorro, por defecto aplicar los porcentajes del doc/04 de las
  cuentas millonaria, sabatica,etc... la vista debe mostrar el cuadro con las 6
  cuentas, saldo Actual, porcentaje, Ingreso del mes» — decisión: cuentas
  reales `kind="savings"` (B), no proyección virtual.
- L3: respuestas del usuario: promedio reemplaza al 10% de referencia con ≥3
  meses con datos; el % es configurable desde la primera vez (el usuario decide
  el %, la recomendación es informativa); «Ingreso del mes» muestra ambos:
  sugerido según % y transferido real.
- L4: «En el form de configuracion de ahorro en el label de "% objetivo de
  ahorro", se ve recortado.» — corregido en T7 (`pt: 1` → `pt: 2` en el
  `DialogContent` del ConfigDialog, `0d71f05`).
- L5 (usuario): «el label de "% objetivo de ahorro" en el form de "Configurar plan de ahorro" se ve recortado. De igual forma en el label de "Tipo" del form "Nueva Partida" se ve recortado.» La reproducción visual actual confirma que T7 fue insuficiente: `DialogContent` computa `padding-top: 0px` por la regla MUI de adyacencia con `DialogTitle` aunque tenga `pt: 2`.
- L6 (proceso/cierre, T8): reproducción visual antes del fix en Chromium/CDP mobile 390px — "% objetivo de ahorro" quedaba 9px por encima del borde de `DialogContent` y la captura lo mostraba cortado. RED observado con spec estructural nueva: 2 fallos / 25 pasan al ejecutar budgets+savings (faltaba el contenedor interno con padding). Corrección: `ConfigDialog` mueve el grid a un `Box` interno `data-part="savings-config-dialog-fields"` con `pt: 1.5` (12px), dejando el aire dentro del área scrolleable en vez de depender del padding directo de `DialogContent`. GREEN enfocado observado: 27/27. Verificación posterior real: `padding-top` interno 12px, label queda 3px dentro del contenido; suite web completa 71 archivos / 989 tests, typecheck y eslint enfocados verdes. RDD assess invocado; el assess nativo no pudo construir candidato por untracked ajenos sin declaración (`mobile-chrome`). Implementación commiteada en `4e67766`.
