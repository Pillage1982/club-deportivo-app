-- =============================================================================
-- CORRECCIÓN — Monto del depósito folio 79 (Constanza Fuentes Rivera, persona 1148)
-- Fecha: 2026-11-27   Base: PRODUCCIÓN
-- =============================================================================
-- La integrante escribió $240.000 (un 0 de más). El depósito real es $24.000:
-- "Octubre y noviembre", $12.000 c/u (revisado con tesorería contra el comprobante).
--
-- Se corrige el comprobante (monto y monto_total) y su asignación.
-- Después, en el panel: Tablas → Depósitos → #79 → 👥 → "Confirmar reparto"
-- (paga octubre y noviembre de Constanza).
--
-- REQUISITO: respaldo de comprobantes_deposito y comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura). Debe salir el folio 79 de Constanza,
--          $240.000, con 1 asignación de $240.000 sin pago.
-- -----------------------------------------------------------------------------
SELECT cd.id AS folio, cd.persona_id,
       CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
       cd.monto, cd.monto_total, cd.fecha_deposito, cd.concepto, cd.pago_id,
       a.id AS asignacion_id, a.monto_asignado, a.estado, a.pago_id AS pago_asignacion
FROM comprobantes_deposito cd
JOIN personas per ON per.id = cd.persona_id
LEFT JOIN comprobante_asignaciones a ON a.comprobante_id = cd.id
WHERE cd.id = 79;


-- -----------------------------------------------------------------------------
-- PASO 2 — CORRECCIÓN (ESCRIBE). Seguros: solo si sigue en $240.000 y sin pago.
-- -----------------------------------------------------------------------------
START TRANSACTION;

UPDATE comprobantes_deposito
   SET monto = 24000, monto_total = 24000
 WHERE id = 79 AND persona_id = 1148 AND monto = 240000 AND pago_id IS NULL;

UPDATE comprobante_asignaciones
   SET monto_asignado = 24000
 WHERE comprobante_id = 79 AND integrante_id = 1148
   AND monto_asignado = 240000 AND pago_id IS NULL;

COMMIT;
-- Cada UPDATE debe reportar "1 fila afectada".


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). Folio 79 y su asignación en $24.000.
-- -----------------------------------------------------------------------------
SELECT cd.id AS folio, cd.monto, cd.monto_total,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobantes_deposito cd
LEFT JOIN comprobante_asignaciones a ON a.comprobante_id = cd.id
WHERE cd.id = 79;
