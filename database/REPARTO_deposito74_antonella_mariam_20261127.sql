-- =============================================================================
-- REPARTO — Depósito folio 74 (Antonella Zuan Ramos Vilte, $24.000, 17-10-2026)
-- Fecha: 2026-11-27   Base: PRODUCCIÓN
-- =============================================================================
-- Concepto: "Cuota del mes de octubre de antonella ramos 23.631.265-8 y cuota de
-- mariam ramos 24 271 958 1". Enviado antes del reparto: quedó 100% a Antonella.
--
--   Antonella Zuan Ramos Vilte  (1301, 23631265-8)  $12.000  octubre
--   Mariam Yamai Ramos Vilte    (1326, 24271958-1)  $12.000  octubre
--
-- Después, en el panel: Tablas → Depósitos → #74 → 👥 → "Confirmar reparto"
-- (crea un pago para cada una, aplicado a su cuota de octubre).
-- Luego, en Tablas → Pagos, poner fecha de pago 17-10-2026 a los 2 pagos nuevos
-- (el código actual en producción los deja con la fecha de hoy y el puntaje
-- de octubre sería 0 en vez de +10 por pago oportuno).
--
-- REQUISITO: respaldo de comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura). Debe salir 1 asignación: Antonella,
--          $24.000, 'automatica', sin pago.
-- -----------------------------------------------------------------------------
SELECT a.id AS asignacion_id, a.comprobante_id, a.integrante_id,
       CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id = 74;


-- -----------------------------------------------------------------------------
-- PASO 2 — REPARTO (ESCRIBE). Correr los dos sentencias juntas.
-- -----------------------------------------------------------------------------
START TRANSACTION;

-- Antonella: de $24.000 a $12.000 (solo si sigue sin pago)
UPDATE comprobante_asignaciones
   SET monto_asignado = 12000, estado = 'aprobada', revisado_en = NOW()
 WHERE comprobante_id = 74 AND integrante_id = 1301 AND pago_id IS NULL;

-- Mariam: nueva asignación por $12.000
INSERT INTO comprobante_asignaciones
  (comprobante_id, integrante_id, monto_asignado, estado, revisado_en)
SELECT 74, 1326, 12000, 'aprobada', NOW()
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM comprobante_asignaciones
                  WHERE comprobante_id = 74 AND integrante_id = 1326);

COMMIT;


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). Deben salir 2 filas, $12.000 c/u,
--          'aprobada', sin pago; la suma debe ser 24000.
-- -----------------------------------------------------------------------------
SELECT a.id AS asignacion_id, CONCAT(p.nombres,' ',p.apellido_paterno) AS beneficiario,
       a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a
JOIN personas p ON p.id = a.integrante_id
WHERE a.comprobante_id = 74
ORDER BY a.id;

SELECT SUM(monto_asignado) AS total_repartido FROM comprobante_asignaciones WHERE comprobante_id = 74;
