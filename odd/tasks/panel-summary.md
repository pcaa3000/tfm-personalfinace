# Feature: Panel de resumen — home ejecutiva orientada a decisión

Implementación del artboard `design/panel-summary/01-panel-resumen.html` como home real de la app, sin copiar el HTML verbatim: una vista ejecutiva que ya no duplica el registro operativo de Movimientos, sino que resume el mes, prioriza alertas, muestra escenarios y distribución, propone acciones y enlaza al diagnóstico profundo.

## Specs

### Specs de diseño (artboard `01-panel-resumen.html`)

- **S1** (L1, artboard): El hero debe ser la home ejecutiva “Tu mes en una mirada”: score de salud compacto, flujo neto del mes, liquidez en meses y alertas activas. La narrativa debe derivarse de datos reales; el copy de demostración del artboard no puede aparecer como hecho cuando no esté respaldado.
- **S2** (L1, artboard): La “Zona de atención” prioriza como máximo 3 alertas accionables, con severidad visible en texto (“Crítica”, “Atención”, “Oportunidad”), explicación financiera y una acción clara hacia una ruta real existente.
- **S3** (L1, artboard): “Saldo y escenarios” muestra saldo real del mes y exactamente tres escenarios estadísticos a 30 días: Óptimo `p90`, Medio `p50` y Malo `p20`, etiquetados honestamente como “Bandas estadísticas, no certezas”. No se muestran escenarios parciales ni cifras inventadas.
- **S4** (L1, artboard + comentario `ip8udsjz`): “Distribución del gasto” usa un gráfico de barras horizontales como visualización principal, con categoría, porcentaje, monto y total visible; las barras son proporcionales a la categoría mayor y la escala se aclara.
- **S5** (L1, artboard): “Últimos movimientos” es solo una muestra breve de los movimientos recientes, con salida clara al registro operativo completo. El Panel no duplica filtros, edición, registro ni la tabla operativa de Movimientos.
- **S6** (L1, artboard): “Plan sugerido” muestra hasta 3 acciones ordenadas por impacto estimado, cada una con impacto visible y explicación. Las acciones deben ser específicas y data-driven cuando exista evidencia; si no existe evidencia suficiente, el panel muestra estado insuficiente honesto en vez de recomendaciones genéricas fabricadas.
- **S7** (L1, artboard): El CTA “Ver diagnóstico completo” lleva a Salud y describe el análisis profundo: score por dimensión, cumplimiento del presupuesto, bandas estadísticas p20/p50/p90, alertas explicadas y plan completo de acción.
- **S8** (L1, artboard): La navegación diferencia roles: Panel = resumen ejecutivo, Movimientos = registro operativo, Reportes = análisis, Ahorro = metas, Salud = diagnóstico. Desktop usa sidebar; móvil/tablet usa tabbar inferior. El item activo expone `aria-current`.
- **S9** (L1, artboard): Responsive sin scroll horizontal: desktop en grid de dos columnas, tablet compacta y móvil apilado con hero, alertas, minis, plan, muestra y CTA en orden comprensible. Incluye skip-link, foco visible y respeto de `prefers-reduced-motion`.
- **S10** (L1): Implementar en el stack real del proyecto, mapeando partes del artboard a componentes y estilos existentes; no copiar el artboard HTML verbatim.

### Specs de implementación y datos

- **S11** (L1, decisión de arquitectura): El hash `#/` representa el Panel ejecutivo. El registro operativo actual se preserva sin perder funcionalidad en una ruta real `#/movimientos`; los enlaces de Panel y Movimientos dejan de ser duplicados. La navegación anterior al cambio debe quedar pineada con tests de contrato.
- **S12** (L1): Los datos provienen de endpoints reales existentes donde estén disponibles y de view-models derivados con constantes documentadas cuando corresponda. Nunca se inventan cifras cuando falten datos: estados loading/error/empty/insufficient honestos en lugar del badge o números de demostración del artboard.
- **S13** (L1, docs/04): Todo agregado respeta invariantes de dominio: solo transacciones confirmadas y no anuladas, sin consolidación ni conversión implícita entre monedas, montos con la convención del proyecto y nunca totales combinados entre monedas.
- **S14** (L1): Al tocar navegación/compartidos, todo comportamiento existente no pedido que comparta código (Sidebar, MobileNav, rutas y páginas consumidoras) debe conservarse y cubrirse con tests de preservación.

## Tasks

| ID | Corte | S# | Ruta | Estado | Commit / Evidencia |
|----|-------|----|------|--------|--------------------|
| T1 | Contrato de navegación: ruta `#/movimientos`, dispatch de rutas, items Panel/Movimientos diferenciados y tests de preservación del chrome | S8, S11, S14 | web | in-progress | RED→GREEN parcial observado en contrato Sidebar/MobileNav/hash; falta reemplazo real de `#/` por PanelPage |
| T2 | View-model/data wiring del Panel: agregados reales por moneda, score/resumen, alertas, plan, escenarios, distribución y movimientos recientes con estados honestos | S1, S2, S3, S4, S5, S6, S12, S13 | web | pending | — |
| T3 | UI del hero ejecutivo, zona de atención, plan sugerido y CTA a Salud | S1, S2, S6, S7, S10 | web | pending | — |
| T4 | Minis de escenarios estadísticos y distribución horizontal dentro del grid de decisión | S3, S4, S10 | web | pending | — |
| T5 | Muestra de últimos movimientos, navegación al registro operativo y composición responsive/accesible completa | S5, S8, S9, S10 | web | pending | — |
| T6 | Verificación final: suites enfocadas y completas, typecheck, lint, depcruise si aplica, evidencia responsive, espejo Engram y handoff implemented | S1-S14 | web+docs | pending | — |

## Log

- **L1** (usuario/handoff): "Implement the design artboard design/panel-summary/01-panel-resumen.html

Artboard: design/panel-summary/01-panel-resumen.html
Title: Panel de resumen — home ejecutiva (desktop)
Tradeoff: Sidebar con secciones de rol diferenciado (Panel=resumen ejecutivo, Movimientos=registro operativo, Reportes=análisis, Ahorro=metas, Salud=diagnóstico) y grid de decisión en dos columnas; máxima claridad ejecutiva a costa de menor densidad operativa, que queda delegada a Movimientos.

Implement it in the project's real stack. Use the artboard as the visual spec: map its parts to the project's existing components and styles, and do not copy the artboard HTML verbatim.

Report progress with the gentle_design tool: action "handoff", target "panel-summary/01-panel-resumen.html", status "in_progress" when you start; status "implemented" when it is done, with previewUrl set to the running app's loopback URL (localhost, 127.0.0.1 or [::1]) when one is running, so the canvas can compare it with the artboard.
This design is not linked to an ODD feature document: size it under the project's ODD rules as usual.
This handoff itself commits nothing."
- **L2** (proceso): tamaño clasificado como grande — la implementación cambia la arquitectura de navegación Panel/Movimientos, compone múltiples unidades visuales/data-driven y no es razonable reanudarla solo desde el diff sin perder requisitos del artboard. Se crea este documento antes de la primera escritura de código. Riesgo alto item 3 por cambio de contrato de rutas/navegación consumido por usuarios y páginas existentes.
- **L3** (proceso): rama de trabajo creada: `feature/panel-summary`, partiendo del estado actual que ya contiene el wiring de diagnóstico con presupuesto y bandas p20/p50/p90. El directorio `design/panel-summary/` existe aún sin commitear como artefacto de diseño previo.
- **L4** (proceso, T1): RED observado — specs escritos primero en `route.spec.ts`, `Sidebar.spec.tsx` y `MobileNav.spec.tsx`; ejecución enfocada previa a implementación: 5 tests fallando / 20 pasando. Fallos exactamente los comportamientos nuevos: helper/hash `#/movimientos`, `active="movements"` y navegación diferenciada Panel/Movimientos.
- **L5** (proceso, T1): GREEN parcial observado — tras implementar `navigateToMovements`, unión `movements`, `aria-current` y destinos por defecto, una primera ejecución siguió fallando en 2 tests porque el harness pasaba `onNavigateList` explícito mientras afirmaba probar el default; corrección de harness sin debilitar aserciones (omitir el override en esos tests). Segunda ejecución: 25/25 verde en las 3 suites enfocadas. `#/movimientos` ya despacha `LedgerPage`; `#/` todavía permanece temporalmente en `LedgerPage` hasta la composición real del Panel, por eso T1 queda `in-progress`.
