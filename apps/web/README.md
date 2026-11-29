# @tfm/web — web y PWA

Interfaz React/Vite de la plataforma: landing pública, autenticación, panel, libro de movimientos, reportes, presupuestos, ahorro y diagnóstico. La PWA usa IndexedDB para la cola offline de registros manuales y consume la API mediante el proxy `/api` en desarrollo.

## Quick path

1. Desde la raíz, instala dependencias con `pnpm install`.
2. Prepara `apps/web/.env` a partir de `apps/web/.env.example` cuando uses autenticación real; no escribas secretos en el repositorio.
3. Arranca la API según [../api/README.md](../api/README.md).
4. En este paquete, ejecuta `pnpm dev` y abre `http://localhost:5173`.

## Comandos

Ejecutados desde `apps/web`:

| Comando | Qué hace |
|---------|----------|
| `pnpm dev` | Arranca Vite en `http://localhost:5173` con `VITE_AUTH_BYPASS=true` para desarrollo local. |
| `pnpm qa` | Arranca Vite en modo `qa` con `VITE_AUTH_BYPASS=false`; requiere configuración real de Supabase para autenticación. |
| `pnpm test` | Ejecuta la suite Vitest. |
| `pnpm build` | Ejecuta `tsc --noEmit` y genera el build de producción. |
| `pnpm typecheck` | Ejecuta solo la verificación TypeScript. |
| `pnpm preview` | Sirve el build generado para comprobación local. |

## Variables de entorno

| Variable | Uso |
|----------|-----|
| `VITE_SUPABASE_URL` | URL pública del proyecto Supabase. Necesaria para autenticación real cuando no hay bypass. |
| `VITE_SUPABASE_ANON_KEY` | Clave anónima pública de Supabase. Necesaria para autenticación real cuando no hay bypass. |
| `VITE_DEMO_EMAIL` | Email de la cuenta demo aprovisionada. Si está vacía o ausente, la entrada demo permanece oculta. |
| `VITE_AUTH_BYPASS` | Solo desarrollo: `true` omite el login y entra directo a la app. El código también exige `import.meta.env.DEV`, así que no es un mecanismo válido ni seguro para producción. |

## Rutas hash

La app no usa una dependencia de router; las rutas principales son hashes:

| Ruta | Resultado |
|------|-----------|
| `#/` | Sin sesión: landing pública que presenta capacidades implementadas y enlaza al flujo de autenticación. Con sesión o bypass: panel ejecutivo. |
| `#/login` | Sin sesión: login/registro existente con email/contraseña, Google, Facebook y demo cuando esté configurada. Con sesión o bypass: entra a la app. |
| `#/movimientos` | Libro operativo de ingresos y gastos. |
| `#/reports` | Reportes mensuales y exportación. |
| `#/ahorro` | Plan de ahorro en cuentas virtuales. |
| `#/presupuesto` | Presupuestos por categoría. |
| `#/salud` | Diagnóstico financiero. |

Las rutas privadas no exponen datos sin sesión: un visitante anónimo recibe la landing en `#/` o el login en el resto.
