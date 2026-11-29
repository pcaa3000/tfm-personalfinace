# Feature: landing pública y actualización documental

Implementar una landing pública que presente las capacidades actuales de la app y permita entrar a ella, junto con la actualización de README y documentación operativa.

## Specs

- S1: «crear un landing que muestre las funcionalidaes de la app»
- S2: «desde la landing deberia de poder acceder a la app.»
- S3: «actualiza la documentacion, README.md, etc.»
- S4: alcance elegido por el usuario: «Implementar landing + docs»

## Tasks

| ID | Corte | S# | Ruta | Estado | Commit / Evidencia |
|----|-------|----|------|--------|--------------------|
| T1 | Specs RED de landing pública, contenido y acceso a la app | S1, S2 | worker | done | 160ac84 (`feat(web): add public landing entry`; staging selectivo por hunks en i18n para excluir cambios ajenos). RED observado: `vitest run src/App.spec.tsx src/features/landing/LandingPage.spec.tsx` → 2 archivos fallaron; 2 tests fallaron y 12 pasaron (14); `LandingPage.spec.tsx` no existía y fallaron las specs de landing/CTA en `App.spec.tsx`. Riesgo: item 2 (routing asociado al gate de autenticación). |
| T2 | Implementar landing pública, routing y acceso a login/demo | S1, S2 | worker | done | 160ac84 (`feat(web): add public landing entry`). GREEN observado: specs focales 19/19; suite web completa 980/980; `tsc --noEmit` y eslint de archivos tocados limpios. Verificación independiente: S1/S2 met, 8 archivos/88 tests focales verdes, `tsc` limpio; sin overwrite de cambios ajenos en i18n. Riesgo: item 2 cubierto por verificador independiente. |
| T3 | Actualizar README y documentación operativa de ejecución/demo/estado | S3 | worker | done | 9c4e05b (`docs: document landing and local setup`). Documentación pasiva: RED no aplicable; verificación estructural de 23 enlaces/rutas locales y 32 comandos documentados OK; passkeys/Azure framing OK; `git diff --check` limpio. Verificación independiente inicial: S3 met con reservas y 3 hallazgos no bloqueantes; correcciones posteriores reconciliaron capturas offline de medios como post-MVP/no implementadas y passkeys como post-MVP en docs/01/03/05/06. Spot check del padre + ajuste menor de alcance offline en README. Riesgo: none. |
| T4 | Verificación integral y cierre de evidencia | S1-S4 | inline | done | suite web 71 archivos/980 tests verdes; build web de producción correcto (warning preexistente de chunk >500kB); `pnpm lint` limpio; depcruise 0 violaciones (539 módulos, 2588 dependencias). Revisión nativa high-risk del commit 160ac84 aprobada y acknowledgement quemado (`review-560d7bed319cab97`); 3 findings advisory/no bloqueantes registrados en L8. Riesgo final: item 2 cubierto por verificador independiente + revisión nativa aprobada. |

## Log

- L1: «actualiza la documentacion, README.md, etc. y explora la opcion para crear un landing que muestre las funcionalidaes de la app, desde la landing deberia de poder acceder a la app.»
- L2: ante la pregunta de alcance, el usuario seleccionó «Implementar landing + docs».
- L3: exploración inicial por subagente: no existía router público; `AuthGate` mostraba `LoginPage` a todo visitante anónimo. Decisión técnica del padre: `#/` anónimo muestra landing pública, `#/login` muestra el login existente, `#/` autenticado sigue entrando al panel, las rutas privadas quedan protegidas y el bypass de desarrollo conserva el acceso directo.
- L4: verificación independiente de T1-T2: S1/S2 cumplidos. Hallazgos no bloqueantes: falta cobertura directa en `route.spec.ts` para `#/login`/`navigateToLogin`; solo `#/movimientos` tiene spec de ruta privada; tras login el hash puede permanecer `#/login` aunque renderiza panel (comportamiento intencional cubierto por spec).
- L5: verificación independiente de T3: S3 cumplido con reservas, sin bloqueantes, pero detectó contradicciones documentales a corregir antes del cierre: capturas foto/voz offline descritas como encolables cuando la implementación solo encola movimientos manuales (`docs/01` CA-021 y `docs/03` líneas aproximadas 31/254/369), y passkeys aún presentadas como vigentes en `docs/05`/`docs/06` aunque README/docs 01-03 ya las corrigen como post-MVP.
- L6: corrección documental posterior a L5: el worker ajustó docs/01/03/05/06 con framing explícito «planificado post-MVP/no implementado» para capturas offline de medios y passkeys; el padre verificó por grep que no quedan passkeys como capacidad vigente en docs/05/06 y que las afirmaciones operativas de medios offline quedaron acotadas. Se conservaron menciones de diseño objetivo claramente futuras. Ajuste menor inline en la primera línea de README: offline actual limitado a movimientos manuales.
- L7: el corte de código se commitió como 160ac84 (`feat(web): add public landing entry`, 7 archivos, 384 inserciones/4 borrados) usando staging selectivo por hunks en `apps/web/src/i18n/{es,en}.ts` para excluir el cambio ajeno `closingBalance`; la documentación se commitió aparte como 9c4e05b (`docs: document landing and local setup`, 8 archivos, 169 inserciones/70 borrados). El aviso de slicing del harness queda registrado: la rama acumulada supera con creces ~400 líneas desde `origin/main`; la forma de entrega/publicación sigue siendo decisión del usuario.
- L8: revisión nativa high-risk de 160ac84 (`review-560d7bed319cab97`) con lentes risk/readability/reliability: aprobada y acknowledgement quemado. Advisory findings no bloqueantes: R2-1 copy offline podría leerse más amplio que el alcance implementado; R2-2 `AnonymousGate` no preserva ruta de retorno post-login; R3-001 hashes desconocidos caen a `panel` y por tanto un anónimo puede ver landing en vez del login anterior. No abren corrección ni reejecutan review para este candidato; quedan como trabajo posterior separado si se decide.
