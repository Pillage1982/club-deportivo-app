-- =============================================================================
-- REPARTO — Depósitos folio 95 y 96 (Katherine Elizabeth Tapia Araya, $36.000 c/u)
-- Fecha: 2026-11-27   Base: PRODUCCIÓN
-- =============================================================================
--   #95  16-10-2026  "cuota octubre de Katherine Tapia, Cesar Formas y Maia Formas"
--   #96  10-11-2026  "cuota de noviembre de Katherine Tapia, Cesar Formas Y Maia Formas"
-- Enviados antes del reparto: quedaron 100% a Katherine.
--
-- Reparto de cada folio ($12.000 c/u, tarifa de los tres):
--   Katherine Elizabeth Tapia  (1043)
--   César Alejandro Formas     (1212)
--   Maia Belen Formas          (1341)
--
-- Después, en el panel, EN ESTE ORDEN (Confirmar aplica a la cuota más antigua):
--   1) Depósitos → #95 → 👥 → "Confirmar reparto"  → octubre de los tres
--   2) Depósitos → #96 → 👥 → "Confirmar reparto"  → noviembre de los tres
--   3) Tablas → Pagos: fecha de pago 16-10-2026 a los 3 pagos del #95
--      (octubre oportuno +10). Los del #96 pueden quedar con la de hoy (sigue
--      siendo noviembre) o ponerles 10-11-2026.
--
-- REQUISITO: respaldo de comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura).
-- -----------------------------------------------------------------------------
-- 1a) Asignación actual: una por folio, Katherine, $36.000, 'automatica', sin pago.
SELECT a.id AS asignacion_id, a.comprobante_id, a.integrante_id,
       CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id IN (95, 96)
ORDER BY a.comprobante_id, a.id;

-- 1b) Cuotas pendientes de octubre y noviembre de los tres (deben ser $12.000).
SELECT c.persona_id, CONCAT(p.nombres,' ',p.apellido_paterno) AS integrante,
       c.mes, c.anio, c.monto, c.estado
FROM cuotas c
JOIN personas p ON p.id = c.persona_id
WHERE c.persona_id IN (1043, 1212, 1341)
  AND c.anio = 2026 AND c.mes IN (10, 11)
ORDER BY c.persona_id, c.mes;


-- -----------------------------------------------------------------------------
-- PASO 2 — REPARTO (ESCRIBE). Correr el bloque completo en una sola ejecución.
-- -----------------------------------------------------------------------------
START TRANSACTION;

-- Katherine: de $36.000 a $12.000 en ambos folios (solo si siguen sin pago)
UPDATE comprobante_asignaciones
   SET monto_asignado = 12000, estado = 'aprobada', revisado_en = NOW()
 WHERE comprobante_id IN (95, 96) AND integrante_id = 1043
   AND monto_asignado = 36000 AND pago_id IS NULL;

-- César y Maia: nueva asignación de $12.000 en cada folio
INSERT INTO comprobante_asignaciones
  (comprobante_id, integrante_id, monto_asignado, estado, revisado_en)
SELECT f.folio, b.integrante_id, 12000, 'aprobada', NOW()
FROM (SELECT 95 AS folio UNION ALL SELECT 96) f
CROSS JOIN (SELECT 1212 AS integrante_id UNION ALL SELECT 1341) b
WHERE NOT EXISTS (SELECT 1 FROM comprobante_asignaciones x
                  WHERE x.comprobante_id = f.folio AND x.integrante_id = b.integrante_id);

COMMIT;
-- Debe reportar 2 filas en el UPDATE y 4 en el INSERT.


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). 3 filas por folio, $12.000 'aprobada'
--          sin pago; cada folio suma 36000.
-- -----------------------------------------------------------------------------
SELECT a.comprobante_id, CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id IN (95, 96)
ORDER BY a.comprobante_id, a.id;

SELECT comprobante_id, SUM(monto_asignado) AS total_repartido
FROM comprobante_asignaciones
WHERE comprobante_id IN (95, 96)
GROUP BY comprobante_id;
