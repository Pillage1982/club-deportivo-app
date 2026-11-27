-- =============================================================================
-- LIMPIEZA — Depósito duplicado de Marianela Susana Valdivia (persona 973)
-- Fecha: 2026-11-27   Base: PRODUCCIÓN
-- =============================================================================
-- Folios 40 y 42: mismo depósito ($24.000, 07-11-2026, octubre y noviembre)
-- subido dos veces antes del control de duplicados (ambos sin hash).
-- Revisado con tesorería: es el mismo depósito.
--
--   #40  (borrar)  "Cuotas octubre y noviembre"  subido 13:37
--   #42  (queda)   "Cuota octubre y noviembre"   subido 14:54
--
-- Al borrar el comprobante se borra en cascada su asignación (pendiente, sin
-- pago). El archivo físico queda huérfano en uploads (inofensivo).
-- Después, en el panel: Tablas → Depósitos → #42 → 👥 → "Confirmar reparto"
-- (paga octubre y noviembre de Marianela, $12.000 c/u).
--
-- REQUISITO: respaldo de comprobantes_deposito y comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura). Deben salir los 2 folios, de Marianela,
--          con pago_id NULL y la asignación de cada uno sin pago.
-- -----------------------------------------------------------------------------
SELECT cd.id AS folio,
       CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
       cd.monto, cd.fecha_deposito, cd.concepto, cd.creado_en, cd.adjunto_path,
       cd.pago_id,
       a.id AS asignacion_id, a.estado AS estado_asignacion, a.pago_id AS pago_asignacion
FROM comprobantes_deposito cd
JOIN personas per ON per.id = cd.persona_id
LEFT JOIN comprobante_asignaciones a ON a.comprobante_id = cd.id
WHERE cd.id IN (40, 42)
ORDER BY cd.id;


-- -----------------------------------------------------------------------------
-- PASO 2 — BORRADO (ESCRIBE). Solo si el PASO 1 muestra ambos sin pago.
--          Los seguros impiden borrar si el #40 ya tuviera un pago.
-- -----------------------------------------------------------------------------
DELETE FROM comprobantes_deposito
WHERE id = 40
  AND persona_id = 973
  AND pago_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM (SELECT comprobante_id FROM comprobante_asignaciones
                                 WHERE comprobante_id = 40 AND pago_id IS NOT NULL) x);
-- Debe reportar "1 fila afectada". Si da 0, no borrar a mano: revisar el PASO 1.


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). Debe quedar solo el #42, con su
--          asignación 'automatica' por $24.000 sin pago (lista para confirmar).
-- -----------------------------------------------------------------------------
SELECT cd.id AS folio, cd.monto, cd.pago_id,
       a.id AS asignacion_id, a.monto_asignado, a.estado, a.pago_id AS pago_asignacion
FROM comprobantes_deposito cd
LEFT JOIN comprobante_asignaciones a ON a.comprobante_id = cd.id
WHERE cd.id IN (40, 42);
