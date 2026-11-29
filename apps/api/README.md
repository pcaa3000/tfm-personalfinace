# @tfm/api — comandos de desarrollo

API Hono + Drizzle con worker pg-boss para OCR/voz, eventos y mantenimiento. Los comandos siguientes se ejecutan desde `apps/api` salvo indicación contraria.

## Quick path local

1. Desde la raíz del repositorio, levanta PostgreSQL con `pnpm db:up`.
2. Prepara `apps/api/.env` a partir de `apps/api/.env.example`; nunca escribas secretos reales en el repositorio. Los comandos `dev` y `dev:worker` cargan ese archivo. Para `pnpm db:migrate` o `pnpm db:push`, `DATABASE_URL` debe estar disponible en el entorno del proceso; `pnpm db:seed` usa el valor de entorno o la base local de desarrollo por defecto.
3. Aplica el esquema y datos base con `pnpm db:migrate` y `pnpm db:seed`.
4. Arranca la API con `pnpm dev` y, en otra terminal, el worker con `pnpm dev:worker`.

## Comandos

| Comando | Qué hace |
|---------|----------|
| `pnpm dev` | API en modo watch con `AUTH_MODE=dev` y carga de `.env`. |
| `pnpm qa` | API en modo OIDC para comprobaciones contra Supabase Auth. |
| `pnpm dev:worker` | Worker pg-boss en modo watch. |
| `pnpm worker` | Worker pg-boss sin modo watch. |
| `pnpm test` | Ejecuta la suite Vitest. |
| `pnpm test:arch` | Verifica las fronteras de módulos con dependency-cruiser. |
| `pnpm build` | Compila TypeScript a `dist`. |
| `pnpm typecheck` | Ejecuta solo la verificación TypeScript. |
| `pnpm db:generate` | Genera migraciones Drizzle desde el esquema. |
| `pnpm db:migrate` | Aplica migraciones a la base configurada. |
| `pnpm db:push` | Sincroniza el esquema en desarrollo (revísalo antes; no uses esta vía como migración de producción). |

## Variables de entorno principales

Nombres útiles, sin valores ni secretos:

- Base y auth: `DATABASE_URL`, `AUTH_MODE`; con `AUTH_MODE=oidc` también `OIDC_ISSUER`, `OIDC_AUDIENCE` y `OIDC_JWKS_URI`.
- Procesamiento real de tickets/voz: `GEMINI_API_KEY` (obligatoria en el worker y en dispatchers `inline`), `GEMINI_MODEL` opcional, `RECEIPT_SCAN_DISPATCHER`, `VOICE_DISPATCHER`.
- Almacenamiento: `STORAGE_DRIVER`; con `s3`, también `S3_ENDPOINT`, `S3_REGION`, `RECEIPT_S3_BUCKET`, `S3_ACCESS_KEY_ID` y `S3_SECRET_ACCESS_KEY`.
- Configuración operativa opcional: `PORT`, `DEMO_SUBJECT`, `RECEIPT_MAX_BYTES`, `VOICE_MAX_BYTES`, `RATE_LIMIT_*`.

## Demo y seeds

Base de datos local (`pnpm db:up` desde la raíz):

| Comando | Qué hace |
|---------|----------|
| `pnpm db:seed` | Siembra el workspace de desarrollo `local\|dev-user`: moneda PEN y catálogo de categorías (global + copias del workspace). |
| `POST /api/v1/demo/session` | (todos los modos, `caller.sub === DEMO_SUBJECT`) Crea un workspace efímero `kind='demo'` `issuer\|<sub>\|<sid>` y lo siembra async (mes actual → -1..-5). Devuelve `{sessionId, workspaceId}`. Requests del sujeto demo requieren header `x-demo-session` (fail-closed). |
| `DELETE /api/v1/demo/session` | Borra el workspace del sid (header `x-demo-session`) + workspaces `kind='demo'` con `createdAt` > 24h. 204 idempotente. |
| `pnpm db:demo:cleanup` | Depura workspaces `kind='demo'` huérfanos (>24h) — misma rutina que el sweep de login/logout. |
| `POST /api/v1/demo/refresh` | (todos los modos) Requiere auth y `caller.sub === DEMO_SUBJECT`. Devuelve 202 inmediato y corre async: depura transactions demo fuera de la ventana de 6 meses y genera los meses faltantes (actual, -1..-5) del workspace `<issuer>\|<DEMO_SUBJECT>`. La web lo dispara tras cada login demo. |
| `pnpm db:seed:demo:refresh` | Misma rutina de mantenimiento por CLI (depura + regenera meses faltantes). `DEMO_IDENTITY_KEY`/`DEMO_WORKSPACE_ID` overridables por env. |
| `POST /api/v1/demo/reset` | (solo `AUTH_MODE=dev`) Re-siembra `local\|demo-maria` — el login demo de la web lo llama antes de entrar. Devuelve `{seeded, counts}`. |
| `pnpm db:seed:demo` | Siembra el workspace demo `local\|demo-maria` ("María"): 4 cuentas y 357 transacciones sintéticas de los últimos 180 días. Es **idempotente**: re-ejecutarlo borra cuentas y transacciones previas del workspace demo y restaura el dataset original (los cambios hechos en la app se descartan). El generador usa PRNG de semilla fija, así el dataset es determinista salvo por las fechas relativas a `now`. Ver `odd/tasks/demo-maria-seed.md`. |
