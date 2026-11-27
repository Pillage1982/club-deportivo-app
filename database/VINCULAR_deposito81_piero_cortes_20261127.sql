-- =============================================================================
-- REPARTO — Depósito folio 81 (Sebastián Alberto Cortés Saavedra, $180.000, 04-10-2026)
-- Fecha: 2026-11-27   Base: PRODUCCIÓN
-- =============================================================================
-- Concepto: "Cuotas anuales Sebastian cortes y Piero Cortes (infantil)".
-- Enviado antes del reparto: quedó 100% ($180.000) a Sebastián. Tesorería no lo
-- confirmó porque le dejaría $60.000 de saldo a favor.
--
--   Piero Emmanuel Cortés Castro    (1494)  su año YA está pagado (pago registrado
--                                           a mano) → se VINCULA ese pago, no se crea otro
--   Sebastián Alberto Cortés        (1493)  $180.000 − pago de Piero = $120.000
--                                           (su año completo, sin saldo a favor)
--
-- Después, en el panel: Tablas → Depósitos → #81 → 👥 → "Confirmar reparto":
-- crea SOLO el pago de Sebastián (la fila de Piero ya tiene pago).
-- Luego, en Tablas → Pagos, fecha de pago 04-10-2026 al pago nuevo de Sebastián
-- (octubre oportuno +10 y nov–jul anticipado +20, igual que si se hubiera
-- registrado a tiempo).
--
-- REQUISITO: respaldo de comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura).
-- -----------------------------------------------------------------------------
-- 1a) Pagos de Piero desde octubre. Debe haber UNO que cubra su año (sin otro
--     comprobante vinculado: ya_vinculado = 0).
SELECT pg.id AS pago_id, pg.monto_total, pg.tipo_pago, DATE(pg.fecha) AS registrado,
       pg.fecha_pago_real, pg.comprobante_path, pg.detalle,
       (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio) ORDER BY c.anio, c.mes)
          FROM pago_detalle pd JOIN cuotas c ON c.id = pd.referencia_id
         WHERE pd.pago_id = pg.id AND pd.tipo = 'cuota') AS cuotas,
       (SELECT COUNT(*) FROM comprobante_asignaciones a WHERE a.pago_id = pg.id) AS ya_vinculado
FROM pagos pg
WHERE pg.persona_id = 1494 AND pg.fecha >= '2026-09-01'
ORDER BY pg.id;

-- 1b) Cuotas pendientes de Sebastián: debe sumar $120.000.
SELECT SUM(c.monto) AS total_pendiente_sebastian,
       GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',c.monto) ORDER BY c.anio, c.mes) AS cuotas
FROM cuotas c
WHERE c.persona_id = 1493 AND c.estado IN ('pendiente','vencido');

-- 1c) Asignación actual del folio 81: Sebastián, $180.000, 'automatica', sin pago.
SELECT a.id AS asignacion_id, a.integrante_id, a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a WHERE a.comprobante_id = 81;


-- -----------------------------------------------------------------------------
-- PASO 2 — REPARTO (ESCRIBE). Correr el bloque completo en una sola ejecución.
-- -----------------------------------------------------------------------------
-- Pago de Piero: el único de tipo cuota desde octubre sin comprobante vinculado.
-- Si en 1a hay más de uno, reemplazar esta línea por:  SET @pago_piero = <id>;
SET @pago_piero = (SELECT IF(COUNT(*) = 1, MIN(pg.id), NULL)
                   FROM pagos pg
                   WHERE pg.persona_id = 1494 AND pg.tipo_pago = 'cuota'
                     AND pg.fecha >= '2026-09-01'
                     AND NOT EXISTS (SELECT 1 FROM comprobante_asignaciones a WHERE a.pago_id = pg.id));
SET @monto_piero     = (SELECT monto_total FROM pagos WHERE id = @pago_piero AND persona_id = 1494);
SET @monto_sebastian = 180000 - @monto_piero;
SET @pendiente_seb   = (SELECT COALESCE(SUM(monto),0) FROM cuotas
                        WHERE persona_id = 1493 AND estado IN ('pendiente','vencido'));

-- Revisar antes de seguir (debe ser: pago de Piero, 60000, 120000, 120000)
SELECT @pago_piero AS pago_piero, @monto_piero AS monto_piero,
       @monto_sebastian AS monto_sebastian, @pendiente_seb AS pendiente_sebastian;

START TRANSACTION;

-- Sebastián: de $180.000 a lo que queda tras Piero. Seguro: sin saldo a favor.
UPDATE comprobante_asignaciones
   SET monto_asignado = @monto_sebastian, estado = 'aprobada', revisado_en = NOW()
 WHERE comprobante_id = 81 AND integrante_id = 1493 AND pago_id IS NULL
   AND @pago_piero IS NOT NULL
   AND @monto_sebastian > 0
   AND @monto_sebastian <= @pendiente_seb;

-- Piero: asignación ya pagada con su pago existente (Confirmar la salta).
INSERT INTO comprobante_asignaciones
  (comprobante_id, integrante_id, monto_asignado, estado, revisado_en, pago_id)
SELECT 81, 1494, @monto_piero, 'aprobada', NOW(), @pago_piero
FROM DUAL
WHERE @pago_piero IS NOT NULL
  AND @monto_sebastian > 0
  AND @monto_sebastian <= @pendiente_seb
  AND NOT EXISTS (SELECT 1 FROM comprobante_asignaciones
                  WHERE comprobante_id = 81 AND integrante_id = 1494);

COMMIT;
-- Debe reportar 1 fila en el UPDATE y 1 en el INSERT. Si da 0: no se encontró
-- un único pago de Piero, o a Sebastián le quedaría saldo a favor.


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura).
--   Sebastián $120.000 'aprobada' SIN pago  → lo crea "Confirmar reparto"
--   Piero     $60.000  'aprobada' CON pago  → ya registrado
--   Total 180000.
-- -----------------------------------------------------------------------------
SELECT a.id AS asignacion_id, CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id = 81
ORDER BY a.id;

SELECT SUM(monto_asignado) AS total_repartido FROM comprobante_asignaciones WHERE comprobante_id = 81;
