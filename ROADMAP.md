# Roadmap — Lumen (kitchen-orders)

_Actualizado: 2026-11-22_

## Estado actual: listo para piloto, no para venta masiva

El circuito principal funciona de punta a punta y el producto ya tiene la
experiencia operativa mínima: cocina, salón mobile-first, caja con split,
propina/descuento, cancelación de ítems y fotos en storage externo.

La prioridad ahora **no es agregar features**, sino cerrar los riesgos
operativos del primer cliente pago.

## P0 — Bloqueantes antes del primer cliente pago

- [ ] **Deploy real en VPS/Dokploy** con dominio, HTTPS, secretos únicos por
      cliente, migración automática y actualización documentada.
- [ ] **Validar SSE y conexiones largas en el hosting definitivo.** No usar
      Vercel como producción de este modelo si corta el stream.
- [ ] **Backups automáticos fuera de la VPS** + restore probado en una base
      limpia. Un backup en el mismo disco no cuenta.
- [ ] **Prueba integral en el restaurante real:** QR impreso escaneado con
      datos móviles, pedido → cocina → caja → mesa libre → estadísticas.
- [ ] **Turno real de caja:** apertura, cobros con split/propina/descuento y
      cierre con arqueo.
- [ ] **Corrección de cobros:** anular/reembolsar un pago con motivo y actor.
      Hoy se puede dividir y cobrar, pero no devolver.
- [ ] **Confiabilidad de avisos en cocina:** push real o tablet dedicada en
      modo kiosco con pantalla siempre activa y procedimiento de control.
- [ ] **Limpieza de usuarios, sesiones y datos de prueba** antes de entregar.
- [ ] **Onboarding y soporte:** checklist de alta, runbook de restauración,
      contacto de emergencia y ventana de actualización.
- [ ] **Legal/fiscal:** términos, privacidad, tratamiento de datos y
      facturación del servicio.

## P1 — Muy recomendable antes de escalar o validar con el primer cliente

- [ ] **Reporte periódico al dueño** por email (WhatsApp después): ventas,
      cobrado/pendiente, ticket promedio, top platos, tiempos de cocina,
      cancelaciones y caja. Ver `REPORTE-WHATSAPP.md`.
- [ ] **Aviso al cliente** del estado del pedido en `/menu` (SSE + PWA).
- [ ] **Impresora de comandas/tickets.** Validar si el primer restaurante la
      necesita; hoy la cocina es 100% pantalla.
- [ ] **Modo kiosco con PIN** para tablets compartidas.
- [ ] **Reportes netos de descuentos y propinas** en Estadísticas (hoy se
      muestran por separado en Caja/Resumen).
- [ ] **Conciliación automática** contra el cierre de caja.
- [ ] **Split con asignación por comensal** (el split por ítems y por monto ya
      está implementado).
- [ ] **Reembolsos parciales por ítem** después de un cobro.

## P2 — Después de vender / producto futuro

- [ ] Puntos de fidelidad.
- [ ] Reservas con calendario, turnos y no-shows.
- [ ] Pago online (MercadoPago/QR o link de pago).
- [ ] WhatsApp Cloud API (fase 2 del reporte).
- [ ] Unir/transferir mesas y dividir cuentas desde Salón.
- [ ] Variantes/modificadores avanzados y disponibilidad por horario.
- [ ] Cancelar ítem individual desde Cocina (hoy se hace desde Caja).
- [ ] Preferencias por trabajador (sonido, idioma, modo oscuro).
- [ ] Personalización de QR por mesa/zona.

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
- [ ] Reembolsos/anulaciones de pago con motivo y actor.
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
- Análisis completo en `REPORTE-WHATSAPP.md`.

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
- [x] E2E del flujo completo en CI.
- [ ] Backups programados por cliente en Dokploy + monitoreo externo.
- [ ] Limpieza de usuarios/sesiones de prueba.
- [ ] QR impreso verificado con celular real.

## Modelo de negocio

- VPS única (€6–12/mes) + 1 contenedor + 1 DB por cliente + dominios con
  Dokploy.
- Actualizar a todos = rebuild de imagen + redeploy.
- Backups fuera de la VPS y restore probado por cliente.
- Antes de escalar: proceso de alta, soporte, monitoreo y contrato.
