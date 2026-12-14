# Roadmap — Lumen (kitchen-orders)

_Actualizado: 2026-12-14_

## Estado actual: listo para piloto pago, con continuidad a medio activar

El circuito principal funciona de punta a punta y la app ya incorpora el
endurecimiento técnico de la revisión de diciembre: RBAC y máquina de estados,
transacciones, reservas concurrentes, multi-tenant explícito, CSP con nonce,
rate limit en base, backups fuera de la VPS, reembolsos auditados y mejoras de
accesibilidad/rendimiento.

La prioridad **no es agregar features**, sino activar la operación del primer
cliente pago: deploy real, backup programado + restore probado, monitoreo
externo y piloto en el restaurante.

## Hecho recientemente (diciembre 2026)

- [x] RBAC por rol y transiciones de pedidos validadas; cocina no cancela.
- [x] `resolveRole` fail-closed; tests unitarios y E2E negativos.
- [x] TLS de PostgreSQL verificado; transacciones en operaciones destructivas.
- [x] Reservas con transacción + advisory lock (sin doble reserva).
- [x] Contrato multi-tenant explícito (`PUBLIC_RESTAURANT_ID` + inferencia segura).
- [x] Validación/errores HTTP homogéneos, DDL de runtime eliminado.
- [x] Carga inicial por Server Components + `Suspense`; error/not-found/loading.
- [x] CSP con nonce, rate limit en Postgres, Better Auth endurecido y SVG seguro.
- [x] Reservas: búsqueda, filtros, teclado, swipe y doble clic para crear.
- [x] Tokens de color y modo oscuro/claro consistentes; diálogos accesibles.
- [x] **Anulación de cobros con motivo y actor**, reapertura de mesa, caja neta y
      devoluciones en Estadísticas/exportación.
- [x] **Kit de continuidad en código:** backup a S3/R2 con retención,
      `db:verify`, `healthcheck` y runbook en `docs/continuidad.md`.
- [x] PWA con caché segura y fallback offline; `xlsx` reemplazado por fork
      mantenido (`@e965/xlsx`).
- [x] 204 tests unitarios y 3 E2E en verde; build de producción OK.

## P0 — Bloqueantes antes del primer cliente pago

- [ ] **Deploy real en VPS/Dokploy** con dominio, HTTPS, secretos únicos por
      cliente, migración automática y actualización documentada.
- [ ] **Validar SSE y conexiones largas en el hosting definitivo.** No usar
      Vercel como producción de este modelo si corta el stream.
- [x] **Backup fuera de la VPS y restore probado:** script S3/R2, retención,
      verificación y runbook listos.
- [ ] **Activar backup diario por cliente en Dokploy** y hacer el primer
      simulacro de restore en base limpia (registrar tiempo).
- [ ] **Monitoreo externo cada minuto** de `/api/health` + alerta al responsable.
- [ ] **Prueba integral en el restaurante real:** QR impreso escaneado con
      datos móviles, pedido → cocina → caja → mesa libre → estadísticas.
- [ ] **Turno real de caja:** apertura, cobros con split/propina/descuento,
      una anulación real y cierre con arqueo.
- [x] **Corrección de cobros:** anular/reembolsar un pago completo con motivo y
      actor, reabrir cuenta y registrar la devolución en la caja.
- [ ] **Confiabilidad de avisos en cocina:** push real o tablet dedicada en
      modo kiosco con pantalla siempre activa y procedimiento de control.
- [ ] **Limpieza de usuarios, sesiones y datos de prueba** antes de entregar.
- [x] **Onboarding y soporte (base):** runbook de restauración, protocolo de
      incidentes y plantillas de comunicación en `docs/continuidad.md`.
- [ ] **Onboarding y soporte (operación):** checklist de alta por escrito,
      contacto de emergencia y ventana de actualización acordados.
- [ ] **Legal/fiscal:** términos, privacidad, tratamiento de datos y
      facturación del servicio.

## P1 — Muy recomendable antes de escalar o validar con el primer cliente

- [ ] **Reporte periódico al dueño** por email (WhatsApp después): ventas,
      cobrado/pendiente, ticket promedio, top platos, tiempos de cocina,
      cancelaciones, devoluciones y caja. Base del “Copiloto de turno”.
- [ ] **Aviso al cliente** del estado del pedido en `/menu` (SSE + PWA).
- [ ] **Impresora de comandas/tickets.** Validar si el primer restaurante la
      necesita; hoy la cocina es 100% pantalla.
- [ ] **Modo kiosco con PIN** para tablets compartidas.
- [ ] **Reportes netos de descuentos, propinas y devoluciones** en Estadísticas
      (las devoluciones ya restan del cobrado; falta el desglose neto por medio).
- [ ] **Conciliación automática** contra el cierre de caja.
- [ ] **Split con asignación por comensal** (el split por ítems y por monto ya
      está implementado).
- [ ] **Reembolsos parciales por ítem** después de un cobro (hoy la anulación
      es del pago completo).

## P2 — Después de vender / producto futuro

- [ ] **Copiloto de turno** (ver sección propia).
- [ ] Puntos de fidelidad.
- [x] **Reservas internas con calendario:** el personal carga nombre, teléfono,
      fecha, hora libre, duración, personas, nota y mesa. Control de
      solapamiento por mesa y estados (llegada, no-show, cancelada, reabrir).
      El módulo se activa o desactiva desde Configuración → Reservas.
- [ ] Reservas públicas por link (hoy solo las carga el personal).
- [ ] Turnos configurables por día (hoy la hora se elige libremente).
- [ ] Recordatorios de reserva al cliente (WhatsApp/SMS).
- [ ] Pago online (MercadoPago/QR o link de pago).
- [ ] WhatsApp Cloud API (fase 2 del reporte).
- [ ] Unir/transferir mesas y dividir cuentas desde Salón.
- [ ] Variantes/modificadores avanzados y disponibilidad por horario.
- [ ] Cancelar ítem individual desde Cocina (hoy se hace desde Caja).
- [x] Preferencias por trabajador (5 tonos de sonido, modo oscuro e idioma
      preparado para sumar más adelante). También en Configuración → Preferencias.
- [ ] Personalización de QR por mesa/zona.
- [ ] Agregar ofertas falsas (que se le sume el 20% al precio del producto y aparezca tachado).
- [ ] Notas del administrador a empleados (algunas visibles para empleados y
      otras solo para admins).

## Notificaciones

- [x] Aviso al mesero: cocina termina un pedido → sonido, notificación del
      navegador y aviso visual de “Pedido listo”.
- [x] Aviso de pedido nuevo a cocina por SSE + sonido + Wake Lock/PWA.
- [ ] Push reales con service worker para cocina, salón y cliente, incluso
      con la app cerrada.
- [ ] Aviso al cliente del estado del pedido en el menú público.
- [ ] Sonidos configurables por rol (nuevo / demorado / listo).

## Pagos

- [x] Medios de pago, `paid_by`, `paid_at`, sesión de caja y auditoría.
- [x] Cierre de caja y arqueo (declarado vs. sistema).
- [x] Cobro con confirmación y liberación de mesa.
- [x] **Split de cuenta:** cuenta completa, por ítems o por monto.
- [x] **Propina y descuento** por cobro, con registro y total a cobrar.
- [x] **Cancelación de ítem individual** con motivo, actor, recálculo de total
      y reposición de stock.
- [x] **Anulación/reembolso de pago completo** con motivo, actor, caja de
      devolución, reapertura de mesa y neto en estadísticas.
- [ ] Reembolsos parciales por ítem.
- [ ] Split por comensal.
- [ ] Pago online.
- [ ] Conciliación automática completa contra el cierre de caja.

## Reportes

- [ ] Motor de reportes agnóstico al canal (períodos en zona horaria del
      restaurante, comparación con período anterior, idempotencia y registro
      de entregas).
- [ ] Configuración → Reportes: canal, frecuencia, horario, email/teléfono,
      opt-in, prueba, historial y baja.
- [ ] Email primero (Resend o SMTP) y botón manual “Compartir por WhatsApp”.
- [ ] Cron protegido con `REPORT_CRON_SECRET`.
- [ ] WhatsApp Cloud API (fase 2, opt-in y webhook de estados).

## Fotos y multimedia

- [x] **Fotos de menú y logo en S3/R2** con URL pública/CDN.
- [x] Fallback a data URLs si el storage no está configurado.
- [x] Script `npm run migrate:images` para subir fotos existentes.
- [ ] Validar CORS del bucket para exportar tarjetas QR con logo en PNG.
- [ ] Migrar todos los clientes existentes al bucket y verificar backups.

## Base de datos y operación

- [x] Driver único `pg` (Dokploy/Neon).
- [x] `/api/health`, logs JSON y webhook de errores.
- [x] Migración, `create-owner`, backup y restore probados en CI.
- [x] Build de imagen Docker en CI.
- [x] E2E del flujo completo en CI (incluye anulación de cobro).
- [x] Backup externo S3/R2 con retención + verificación (`db:verify`).
- [x] Healthcheck externo (`npm run healthcheck`) con alerta por webhook.
- [ ] Backups programados por cliente en Dokploy + monitoreo externo activo.
- [ ] Limpieza de usuarios/sesiones de prueba.
- [ ] QR impreso verificado con celular real.

## Estrategia comercial y precios

Referencia de mercado (precios públicos, Argentina 2026):

| Sistema | Entrada | Plan alto | Referencia |
|---|---:|---:|---|
| Fudo | ARS 23.900 | ARS 93.500 | Precio final; mesas + facturación incluidas en Pro |
| Bistrosoft | ARS 21.600 + IVA | ARS 110.000 + IVA | Con empleados: ARS 70.000 + IVA |
| Nikao | ARS 29.500 | ARS 69.900 | Precio final |
| Maxirest | ARS 42.500 | ARS 89.000 | IVA a confirmar |
| Waitry | Gratis | ARS 71.480 + IVA | Pago anual |
| Tango Restô | — | — | Soporte full ARS 103.500 + IVA aparte |

Plan vigente en el PDF comercial: **ARS 40.000 de lanzamiento + ARS 200.000/mes**.
Ese valor está ~2x el plan más alto del mercado y todavía no incluye facturación
ARCA, delivery ni inventario. Propuesta de ajuste:

- **Esencial:** ARS 89.000–99.000/mes + implementación ARS 40.000.
  QR, cocina, salón, caja y estadísticas. Compite con Fudo Pro.
- **Acompañado:** ARS 129.000–149.000/mes. Incluye backup externo, monitoreo,
  SLA, capacitación y primer turno acompañado. Es el plan a vender.
- **Multi-local:** desde ARS 249.000/mes.
- Mantener **ARS 200.000** solo si se suma facturación ARCA, impresora/hardware
  y guardia P1 real.
- Descuento anual 10–15% y cláusula de revisión trimestral por inflación.

## Idea nueva — Copiloto de turno

Asistente operativo que usa los datos existentes, no otro dashboard:

- **En vivo:** mesa sin pedido hace N minutos, cocina atrasada, plato que más
  demora, mesa terminada sin cobrar, stock bajo, descuentos/anulaciones fuera
  de umbral.
- **Post-turno:** email/WhatsApp al dueño con 3 acciones concretas, no solo
  métricas: “2 mesas esperaron +20 min”, “el plato X concentra el 30% de las
  ventas con margen bajo”, “se anularon ARS X en cobros”.
- **Por qué gana:** los competidores venden funciones; Lumen vende calma
  operativa. Difícil de copiar sin datos, sin hardware y apoyado en los
  reembolsos auditados y la continuidad.
- **MVP (1–2 semanas):** reglas simples + aviso en pantalla + email diario.
  Luego resumen asistido por IA.
- **Métrica de éxito:** menos mesas demoradas, menos cancelaciones y dueño con
  al menos una acción semanal tomada desde el reporte.

## Modelo de negocio

- VPS única (€6–12/mes) + 1 contenedor + 1 DB por cliente + dominios con
  Dokploy.
- Actualizar a todos = rebuild de imagen + redeploy.
- Backups fuera de la VPS y restore probado por cliente.
- Antes de escalar: proceso de alta, soporte, monitoreo y contrato.
