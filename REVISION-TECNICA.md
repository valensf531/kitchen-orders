# Revisión técnica — kitchen-orders (Lumen)

_Revisión: 2026-12-13_
_Método: skills de Next.js 16, Cache Components, React/Vercel Best Practices, Better Auth, Tailwind Design System y Web Interface Guidelines._

## Estado de resolución (2026-12-13)

| Área | Estado | Qué se hizo |
|---|---|---|
| RBAC y máquina de estados | Resuelto | Matriz de permisos, transiciones validadas, `resolveRole` fail-closed, cancelar/borrar oculto en cocina, tests unitarios y E2E negativos |
| TLS PostgreSQL | Resuelto | Verificación activa por defecto; `DATABASE_SSL_CA` y `DATABASE_SSL_NO_VERIFY` documentados; scripts comparten `db-ssl.mjs` |
| Transacciones | Resuelto | Categorías/etiquetas, zonas, mesas, usuarios, cancelación/borrado con stock y reservas |
| Reservas concurrentes | Resuelto | `withTransaction` + `pg_advisory_xact_lock` por restaurante/mesa/fecha |
| Multi-tenant | Resuelto | `instance.ts` + `PUBLIC_RESTAURANT_ID`; endpoints públicos validan el restaurante de la instancia; sin fallbacks de “primera fila” |
| Validación y errores | Resuelto | `validation.ts` para mesas/zonas/categorías; 400/401/403/409/500 coherentes; `logError` en todas las rutas |
| Esquema/migraciones | Resuelto | DDL de runtime eliminado; `schema.sql` es la única fuente; Docker ya migra al arrancar |
| Next.js | Resuelto | Carga inicial del panel por RSC + Suspense/loading; `error.tsx`, `global-error.tsx`, `not-found.tsx`; páginas públicas dinámicas con CSP nonce |
| Hardening | Resuelto | CSP con nonce (proxy), rate limit en PostgreSQL + Better Auth, SVG rechazado/servido con CSP, cookies Secure por HTTPS, orígenes confiables |
| UI/accesibilidad | Parcial | `Dialog` accesible reutilizable en modales, `aria-label` en acciones de zona, drawer móvil `inert`; migración de clases a tokens semánticos y limpieza del dark mode |
| Rendimiento | Parcial | Reloj compartido por buckets (1/5/15/60 s), sidebar sin polling propio, SSE cada 5 s; no se implementó pub/sub LISTEN/NOTIFY |
| Tests | Resuelto | `testTimeout` 15 s, tests de permisos/validación, E2E de roles negativos; 204 unitarios y 2 E2E en verde |
| Higiene | Resuelto | Carpetas duplicadas fuera, ROADMAP sin referencias rotas, `.env.example` actualizado, PWA con caché offline segura, `xlsx` reemplazado por `@e965/xlsx` |

**Pendientes no bloqueantes:** dividir a fondo `SettingsPage` (4.1k líneas y ~90 estados), `DiningRoom`, `menu/page.tsx` y el resto de `StatsDashboard`; evaluar `next/image` (los data URLs no se optimizan y las imágenes externas ya usan lazy loading); pub/sub para SSE antes de escalar a muchas tablets.

---

## Resumen

El stack está bien elegido: Next.js 16 App Router, React 19 con React Compiler, TypeScript strict, Tailwind v4, PostgreSQL con `pg` (SQL parametrizado), SSE con ETag como respaldo, tests de dominio con Vitest y Playwright. El circuito principal (QR → cocina → caja → estadísticas) funciona.

El foco de los próximos cambios **no debería ser agregar features**, sino cerrar riesgos de seguridad, consistencia de datos y mantenibilidad antes de escalar clientes.

---

## 1. Seguridad y autorización (bloqueante)

- **Pedidos sin RBAC ni máquina de estados**: las mutaciones solo usan `requireAccess` (`src/app/api/orders/[id]/route.ts:46`). Un usuario `kitchen` puede cancelar pedidos, liberar mesas y forzar estados vía API. Propuesta: matriz explícita de permisos por rol + transiciones válidas (`recibido → en proceso → listo → cobrado`) + tests negativos por rol.
- **Escalada de privilegios fail-open**: `resolveRole` (`src/lib/roles.ts:33-40`) convierte en `admin` a cualquier usuario sin `ownerId`; un `kitchen` huérfano queda como admin. Debe fallar cerrado (default `staff` o sin acceso).
- **TLS desactivado en PostgreSQL**: `rejectUnauthorized: false` en `src/lib/db.ts:63` y en los scripts (`migrate.mjs`, `create-owner.mjs`, `migrate-images.mjs`, `seed-e2e.mjs`). Validar certificado o documentar CA explícitamente.
- **Endurecimiento pendiente**: CSP de producción con `script-src 'unsafe-inline'` (`next.config.ts:8,13`), rate limit en memoria inservible con réplicas (`src/lib/rate-limit.ts`), logos SVG servidos same-origin que deberían sanitizarse/rasterizarse.
- **Better Auth**: revisar `rateLimit.storage: "database"`, `cookieCache`, `useSecureCookies` y `trustedOrigins` para producción.

## 2. Consistencia de datos

- **Operaciones destructivas sin transacción**: menú/categorías (`menu-store.ts:323-331,480-495`), zonas (`zone-store.ts:154-169`), mesas (`table-store.ts:114-166`), usuarios (`user-store.ts:100-122`), cancelación + reposición de stock (`orders/[id]:215-235`). Envolver en `withTransaction`.
- **Reservas con check-then-insert sin lock ni constraint**: dos requests concurrentes pueden duplicar la reserva (`src/lib/reservation-store.ts:230-268,282-324`). Usar transacción + constraint de exclusión.
- **Contrato multi-tenant difuso**: fallbacks de "primer restaurante" y aceptación de `restaurant` arbitrario en endpoints públicos (`menu-store.ts:202-206,235-249`; `api/public/menu/route.ts:22-24`). Formalizar "1 base por cliente" y eliminar heurísticas, o scopear todo por `restaurantId`.
- **Esquema duplicado**: `ensureSchema` (DDL en runtime) y `schema.sql` hacen lo mismo (`store.ts:96-156`, `branding-store.ts:124-154`, `menu-store.ts:166-200`, `reservation-store.ts:108-153`, `payment-store.ts:152-210`, `cash-session-store.ts:76-117`). Dejar las migraciones como única fuente de verdad.

## 3. Arquitectura Next.js 16

- **Todo es client component**: ningún RSC hace fetching; panel y menú cargan por `fetch`. Mover la carga inicial a Server Components con `Suspense`/streaming y dejar SSE solo para tiempo real.
- **Cache Components**: para datos estables (branding, settings, menú) evaluar `use cache` + `cacheTag`/`updateTag`; hoy no se usa.
- **Faltan boundaries de error**: no existen `error.tsx`, `global-error.tsx` ni `not-found.tsx`.
- **Códigos HTTP incorrectos**: `POST /api/orders` devuelve 400 ante fallos de DB (`orders/route.ts:144-150`); `GET /api/menu` devuelve 401 si falla la DB (`menu/route.ts:42-44`). Homogeneizar: 400 cliente / 401 sesión / 403 rol / 409 conflicto / 500 interno.
- **Validación parcial**: buena en reservas, preferencias, pedidos, menú y settings; débil en mesas/zonas/categorías (solo truthy, sin límites de longitud ni getters numéricos). Crear un parser compartido por dominio.

## 4. UI, accesibilidad y design system

- **Componentes monolíticos**: `SettingsPage.tsx` ~4.179 líneas y 91 `useState`; `menu/page.tsx` ~1.472; `StatsDashboard` ~1.729; `DiningRoom` ~1.582; `ReservationsPanel` ~1.026. Dividir por feature/pestaña.
- **Dialog accesible reutilizable**: modales sin `role`/`aria-modal` (`SettingsPage.tsx:3591-4009`), botones-icono sin `aria-label` (`SettingsPage.tsx:2332-2349`, `Sidebar.tsx:487-491`), drawer oculto focusable. Necesita focus trap, Escape y retorno de foco.
- **Tokens Tailwind v4 inconsistentes**: conviven `ink/canvas/brand` con `slate/teal/indigo` hardcodeados; dark mode resuelto con overrides `[class~=...]` frágiles (`globals.css:229-553`). Migrar todo a tokens semánticos y eliminar overrides por nombre de clase.
- **Rendimiento operativo**: un `setInterval` de 1s por tarjeta (`OrderCard.tsx:104`), SSE consultando la DB cada 3s por cliente (`api/orders/stream/route.ts:65`), polling redundante de orders/zones/settings en varias pantallas. Crear reloj compartido y consolidar polling.
- **Imágenes**: 18 usos de `<img>` sin configuración `images`/`remotePatterns` en `next.config.ts`; evaluar `next/image` donde aplique (hay data URLs justificadas).

## 5. Calidad y operación

- **Tests inestables**: `npm test` da 4 timeouts de 5s (PGlite pesado); aislados pasan. Subir `testTimeout` o aislar; agregar tests de API por rol, concurrencia de reservas e idempotencia.
- **ESLint lento**: `npx eslint src e2e` no terminó en 180s en local; CI sí lo ejecuta como gate.
- **Higiene del repo**: carpeta `A SE VA/`, docs borrados sin commit, `src/proxy.ts` no-op (código muerto), ROADMAP referencia `REPORTE-WHATSAPP.md` inexistente, PWA mínima sin caché/offline.
- **Dependencias**: `xlsx@0.18.5` antiguo (revisar CVEs; el import dinámico mitiga el bundle).

---

## Hallazgos priorizados

| Severidad | Hallazgo | Ubicación |
|---|---|---|
| Crítico | Mutaciones de pedidos sin RBAC ni máquina de estados | `src/app/api/orders/[id]/route.ts:46,140-239` |
| Crítico | `resolveRole` fail-open escala a admin sin `ownerId` | `src/lib/roles.ts:33-40` |
| Alto | TLS de PostgreSQL sin validación de certificado | `src/lib/db.ts:63` + scripts |
| Alto | Reservas sin transacción ni constraint de solapamiento | `src/lib/reservation-store.ts:230-324` |
| Alto | Escrituras destructivas multi-paso sin transacción | `menu-store.ts`, `zone-store.ts`, `table-store.ts`, `user-store.ts` |
| Alto | Multi-tenant ambiguo en endpoints públicos | `menu-store.ts:202-249`, `api/public/menu/route.ts` |
| Alto | Accesibilidad incompleta en modales/formularios | `SettingsPage.tsx:3591-4009`, `Sidebar.tsx:487-491` |
| Medio | Test suite con timeouts / sin tests de roles ni concurrencia | `vitest.config.mts`, `src/lib/*.test.ts` |
| Medio | DDL duplicado en runtime vs migraciones | `store.ts`, `*-store.ts`, `schema.sql` |
| Medio | Códigos HTTP y validación inconsistentes | `orders/route.ts:144-150`, `menu/route.ts:42-44`, `tables/route.ts:74-92` |
| Medio | Componentes monolíticos y re-renders globales | `SettingsPage.tsx`, `menu/page.tsx`, `StatsDashboard`, `DiningRoom` |
| Medio | Polling/timers redundantes | `OrderCard.tsx:104`, `KitchenDisplay.tsx:133-200`, `Sidebar.tsx:392` |
| Medio | Estilos híbridos y dark mode frágil | `globals.css:229-553`, `Sidebar.tsx:121-153` |
| Medio | CSP `unsafe-inline`, rate limit en memoria, SVG same-origin | `next.config.ts:8,13`, `rate-limit.ts`, `branding-store.ts:68-79` |
| Bajo | `<img>` sin `next/image` ni `remotePatterns` | 18 casos en `src/app` y `src/components` |
| Bajo | PWA mínima, código muerto y docs desalineados | `public/sw.js`, `src/proxy.ts`, `ROADMAP.md:40` |
| Bajo | `xlsx@0.18.5` desactualizado | `package.json:29` |

---

## Cambios primordiales propuestos (en orden)

1. **RBAC + máquina de estados en pedidos** y `resolveRole` fail-closed, con tests negativos por rol.
2. **TLS validado** en DB y scripts.
3. **Transacciones** en operaciones destructivas y **constraint/lock** en reservas.
4. **Contrato multi-tenant explícito** (1 base por cliente) y eliminación de fallbacks.
5. **Validación y errores HTTP homogéneos** con parsers por dominio y `logError` consistente.
6. **Carga inicial por Server Components** + `Suspense`/streaming; evaluar `use cache`/`cacheTag`; añadir `error.tsx`/`not-found.tsx`.
7. **Refactor de UI**: dividir `SettingsPage`, `menu/page.tsx`, `StatsDashboard` y `DiningRoom`; `Dialog` accesible reutilizable; migración completa a tokens y dark mode limpio.
8. **Rendimiento y calidad**: reloj compartido, polling consolidado, `testTimeout`/tests de API, hardening (CSP con nonces, rate limit compartido, sanitizar SVG) e higiene del repo (`A SE VA/`, docs, `proxy.ts`).

## Verificación rápida

```bash
npm run typecheck
npm test
npm run lint
npm run e2e   # requiere npm run seed:e2e
```
