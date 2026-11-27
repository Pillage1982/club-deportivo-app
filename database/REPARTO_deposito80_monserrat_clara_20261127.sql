-- =============================================================================
-- REPARTO — Depósito folio 80 (Monserrat Pascal Tapia Ardiles, $180.000, 09-11-2026)
-- Fecha: 2026-11-27   Base: PRODUCCIÓN
-- =============================================================================
-- Sin concepto. Revisado con tesorería: cubre a Monserrat y a Clara Ardiles Lera.
-- Enviado antes del reparto: quedó 100% a Monserrat (persona 1298).
--
-- Reparto (confirmado con tesorería):
--   Monserrat Pascal Tapia  (1298)  $120.000  año completo a $12.000
--   Clara Ardiles Lera      (993)   $ 60.000
--
-- Después, en el panel: Tablas → Depósitos → #80 → 👥 → "Confirmar reparto".
-- Luego, en Tablas → Pagos, fecha de pago 09-11-2026 a los 2 pagos nuevos.
--
-- REQUISITO: respaldo de comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura).
-- -----------------------------------------------------------------------------
-- 1a) Clara (993): debe salir activa; su total pendiente debería ser $60.000.
SELECT p.id, p.rut,
       CONCAT(p.nombres,' ',p.apellido_paterno,' ',COALESCE(p.apellido_materno,'')) AS nombre,
       p.estado, p.bloque, p.es_honorario,
       (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',c.monto) ORDER BY c.anio, c.mes)
          FROM cuotas c WHERE c.persona_id = p.id AND c.estado IN ('pendiente','vencido')) AS cuotas_pendientes,
       (SELECT SUM(c.monto)
          FROM cuotas c WHERE c.persona_id = p.id AND c.estado IN ('pendiente','vencido')) AS total_pendiente
FROM personas p
WHERE p.id = 993;

-- 1b) Asignación actual del folio 80: Monserrat, $180.000, 'automatica', sin pago.
SELECT a.id AS asignacion_id, a.integrante_id,
       CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id = 80;


-- -----------------------------------------------------------------------------
-- PASO 2 — REPARTO (ESCRIBE). Correr el bloque completo en una sola ejecución.
-- -----------------------------------------------------------------------------
SET @monto_monserrat = 120000;
SET @monto_clara     = 60000;

-- Clara Ardiles Lera = persona 993 (confirmado con tesorería). Si no existe o
-- está retirada queda NULL y no se escribe nada.
SET @clara_id = (SELECT id FROM personas WHERE id = 993 AND estado <> 'inactivo');

START TRANSACTION;

UPDATE comprobante_asignaciones
   SET monto_asignado = @monto_monserrat, estado = 'aprobada', revisado_en = NOW()
 WHERE comprobante_id = 80 AND integrante_id = 1298 AND pago_id IS NULL
   AND @clara_id IS NOT NULL
   AND @monto_monserrat + @monto_clara = 180000;

INSERT INTO comprobante_asignaciones
  (comprobante_id, integrante_id, monto_asignado, estado, revisado_en)
SELECT 80, @clara_id, @monto_clara, 'aprobada', NOW()
FROM DUAL
WHERE @clara_id IS NOT NULL
  AND @monto_monserrat + @monto_clara = 180000
  AND NOT EXISTS (SELECT 1 FROM comprobante_asignaciones
                  WHERE comprobante_id = 80 AND integrante_id = @clara_id);

COMMIT;
-- Debe reportar 1 fila en el UPDATE y 1 en el INSERT. Si da 0: la persona 993
-- no existe o está retirada, o los montos no suman $180.000.


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). 2 filas 'aprobada' que suman 180000.
-- -----------------------------------------------------------------------------
SELECT a.id AS asignacion_id, CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id = 80
ORDER BY a.id;

SELECT SUM(monto_asignado) AS total_repartido FROM comprobante_asignaciones WHERE comprobante_id = 80;
