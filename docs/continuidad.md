# Continuidad operativa — Lumen

Este documento respalda lo que se promete en el plan comercial: backups fuera
de la VPS, restore probado, monitoreo y un protocolo claro cuando algo falla.
Un backup sin restore probado no cuenta como backup.

## 1. Arquitectura por cliente

```
Local (tablets/caja)
      │ HTTPS
      ▼
App + base Postgres en la VPS del cliente
      │
      ▼
Bucket externo (S3/R2) con dumps cifrados en reposo
      │
      ▼
Restore mensual en una base limpia (simulacro)
```

Un cliente = un contenedor + una base + un bucket/prefijo de backups.
Credenciales, dominio y secretos son únicos por cliente.

## 2. Backup diario fuera de la VPS

Variables (ver `.env.example`):

- `BACKUP_S3_BUCKET` (o `S3_BUCKET`) — bucket destino.
- `BACKUP_S3_PREFIX` — prefijo, por defecto `backups/`.
- `BACKUP_RETENTION_DAYS` — retención local y remota, por defecto 14 días.
- `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`,
  `S3_FORCE_PATH_STYLE` — mismas credenciales que las fotos del menú.

Comando:

```bash
npm run db:backup
# o dentro del contenedor:
docker compose exec app node scripts/backup.mjs
```

El script:

1. corre `pg_dump --format=custom`;
2. aplica retención local;
3. sube el dump a `s3://<bucket>/<prefijo>/lumen-....dump`;
4. aplica retención remota;
5. **falla con código distinto de 0 si no puede subir** (para que el cron avise).

Programarlo en cron/Dokploy una vez por día, en horario de bajo movimiento.
Si el bucket no está configurado, el script avisa que el backup es solo local.

## 3. Verificación y restore probado

Verificación no destructiva del archivo:

```bash
npm run db:verify -- --file backups/lumen-YYYYMMDD-HHmmss.dump
```

Simulacro mensual (obligatorio):

1. Crear una base vacía de prueba (nunca la de producción):
   `createdb lumen_restore_test` o un contenedor Postgres temporal.
2. Restaurar el último backup:
   ```bash
   DB_URL=postgresql://.../lumen_restore_test \
   PG_RESTORE=pg_restore npm run db:restore -- --file backups/lumen-....dump --yes
   ```
3. Verificar integridad mínima:
   - `SELECT count(*) FROM orders;`
   - `SELECT count(*) FROM order_payments;`
   - `SELECT count(*) FROM "user";`
   - que el último pedido esperado exista.
4. Medir tiempo total del restore y registrarlo (objetivo RTO ≤ 4 h; en la
   práctica, minutos para bases de un restaurante).
5. Borrar la base de prueba.
6. Anotar fecha, responsable, backup usado y resultado.

Registrar el simulacro en el canal del cliente o en el runbook interno.

## 4. Monitoreo externo

El endpoint `/api/health` responde `200` solo si la app y la base responden.

```bash
npm run healthcheck -- https://tulocal.com
# o con HEALTHCHECK_URL definido:
npm run healthcheck
```

- Programar cada 1 minuto en un monitor externo (UptimeRobot, Better Stack,
  cron-job.org o un cron propio fuera de la VPS).
- Si falla, el script hace POST a `ALERT_WEBHOOK_URL` (Discord/Slack/endpoint).
- El mismo webhook recibe los errores del servidor (`src/lib/log.ts`).
- Revisar semanalmente que las alertas lleguen al responsable correcto.

## 5. Protocolo de incidentes

Tiempos medidos desde el aviso verificado por el canal acordado.

| Nivel | Qué cubre | Respuesta | Restablecimiento | Compensación |
|---|---|---|---|---|
| P0 | Servicio caído o pérdida de datos | ≤ 15 min | ≤ 4 h | Crédito por día + postmortem |
| P1 | Cocina, caja o pedidos inoperables | ≤ 1 h | ≤ 8 h | Crédito si supera 8 h |
| P2 | Función secundaria degradada | ≤ 4 h hábiles | ≤ 48 h | Sin crédito automático |
| P3 | Consulta, mejora o ajuste menor | ≤ 1 día hábil | Próxima versión | No aplica |

Horario de soporte: 7 días, 10:00 a 23:00. P0 fuera de horario: guardia con
respuesta ≤ 2 h. No cubre internet, luz o dispositivos del local, uso indebido,
fuerza mayor ni demoras de proveedores externos.

### Línea de tiempo

- **T+0** — Detección (monitoreo o aviso del local). Se abre el incidente y se
  asigna un responsable único.
- **T+15** — Acuse al dueño: qué está afectado, qué estamos haciendo y cuándo
  será la próxima actualización.
- **T+30** — Diagnóstico y plan. Medida provisoria para que el local opere.
- **Cada 60 min** — Actualización con hora estimada. Si cambia, se avisa antes.
- **Cierre** — Servicio restablecido, datos verificados y confirmación de qué se
  recuperó.
- **T+48 h** — Postmortem: causa raíz, impacto, datos afectados, acciones y
  fecha de revisión.

### Reglas de comunicación

- Un solo interlocutor (dueño o encargado designado).
- Hechos, no culpables: qué sabemos, qué no y qué vamos a hacer.
- Cada mensaje incluye qué puede hacer el local mientras tanto.
- Nunca una hora que no se puede cumplir; si cambia, avisar antes.
- Sin tecnicismos: impacto, no arquitectura.

### Plantillas

**Aviso inicial (P0, ≤ 15 min)**

> Hola [nombre]. Detectamos una interrupción que afecta [cocina/caja/pedidos].
> Ya estamos trabajando con prioridad máxima. Mientras tanto, [medida
> temporal]. Te escribo a las [hora] con la próxima actualización.

**Actualización (cada 60 min)**

> Hola [nombre]. Seguimos trabajando. El problema ya está identificado y
> [acción en curso]. La previsión de restablecimiento es alrededor de las
> [hora]. Próxima actualización: [hora].

**Resolución**

> Hola [nombre]. El servicio quedó restablecido a las [hora]. [No se perdió
> información / Se restauraron los datos hasta las [hora]]. En 48 horas te
> envío el informe con la causa y las acciones para que no vuelva a pasar.

**Pérdida de datos**

> Hola [nombre]. Detectamos un problema que afectó [datos]. Restauramos la copia
> de las [hora]. Se perdió el registro entre [hora] y [hora]. Asumimos
> [compensación] y te entrego el postmortem el [fecha].

## 6. Qué hace el local mientras tanto

1. Mantener una comanda de papel como respaldo y el QR impreso de cada mesa.
2. Registrar los pedidos en papel durante la interrupción; no reinstalar ni
   borrar nada.
3. Avisar por el canal acordado y esperar la próxima actualización.

## 7. Checklist previo al primer cliente pago

- [ ] `BACKUP_S3_BUCKET` configurado y backup diario programado.
- [ ] Primer backup subido y verificado con `npm run db:verify`.
- [ ] Restore de prueba realizado en base limpia y tiempo registrado.
- [ ] Monitor externo cada minuto apuntando a `/api/health`.
- [ ] `ALERT_WEBHOOK_URL` probado (provocar un fallo controlado).
- [ ] Runbook y plantillas compartidos con el responsable del cliente.
- [ ] Contacto de emergencia y ventana de actualización acordados.
- [ ] QR impreso probado con datos móviles y turno real acompañado.
