-- =============================================================================
-- DIAGNÓSTICO (SOLO LECTURA) — Depósitos "Por confirmar" en Tablas → Depósitos
-- Fecha: 2026-11-27   Base: PRODUCCIÓN (app.gdcayquina.cl)
-- =============================================================================
-- NO escribe nada. Correr cada bloque por separado en phpMyAdmin y pegar el
-- resultado (o exportarlo a CSV).
-- Comprobantes vistos en la captura: 124, 96, 95, 81, 80, 79, 74, 42, 40.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- A) Depósitos pendientes y su reparto (una fila por asignación).
--    Muestra si el reparto es el "migrado" (1 sola asignación al que subió el
--    comprobante) aunque el concepto hable de varios integrantes.
-- -----------------------------------------------------------------------------
SELECT
  cd.id                         AS comprobante_id,
  CONCAT(sub.nombres,' ',sub.apellido_paterno) AS subido_por,
  cd.monto, cd.monto_total,
  cd.fecha_deposito, cd.creado_en,
  cd.banco, cd.numero_transaccion,
  LEFT(cd.hash_archivo, 12)     AS hash12,
  cd.pago_id                    AS pago_id_legacy,
  cd.concepto,
  a.id                          AS asignacion_id,
  CONCAT(ben.nombres,' ',ben.apellido_paterno) AS beneficiario,
  ben.estado                    AS estado_beneficiario,
  a.monto_asignado, a.estado    AS estado_asignacion,
  a.pago_id                     AS pago_asignacion,
  a.creado_en                   AS asignacion_creada
FROM comprobantes_deposito cd
JOIN personas sub ON sub.id = cd.persona_id
LEFT JOIN comprobante_asignaciones a ON a.comprobante_id = cd.id
LEFT JOIN personas ben ON ben.id = a.integrante_id
WHERE EXISTS (SELECT 1 FROM comprobante_asignaciones x
              WHERE x.comprobante_id = cd.id AND x.pago_id IS NULL
                AND x.estado IN ('automatica','aprobada','pendiente_revision'))
   OR (cd.pago_id IS NULL AND NOT EXISTS (SELECT 1 FROM comprobante_asignaciones y
                                         WHERE y.comprobante_id = cd.id))
ORDER BY cd.id DESC, a.id;


-- -----------------------------------------------------------------------------
-- B) ¿Tesorería YA registró a mano esos pagos? (desde el 01-10-2026)
--    Pagos de los integrantes con depósitos pendientes. Si aparece un pago del
--    mismo monto/fecha, confirmar el depósito crearía un pago DUPLICADO.
-- -----------------------------------------------------------------------------
SELECT
  p.persona_id,
  CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
  p.id AS pago_id, p.monto_total, p.tipo_pago, p.metodo,
  DATE(p.fecha) AS registrado, p.fecha_pago_real,
  p.comprobante_path, p.detalle,
  (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',pd.monto_pagado) ORDER BY c.anio,c.mes)
     FROM pago_detalle pd JOIN cuotas c ON c.id = pd.referencia_id
    WHERE pd.pago_id = p.id AND pd.tipo='cuota') AS cuotas_cubiertas
FROM pagos p
JOIN personas per ON per.id = p.persona_id
WHERE p.persona_id IN (
        SELECT a.integrante_id FROM comprobante_asignaciones a
        WHERE a.pago_id IS NULL AND a.estado IN ('automatica','aprobada','pendiente_revision')
        UNION
        SELECT cd.persona_id FROM comprobantes_deposito cd WHERE cd.pago_id IS NULL)
  AND p.fecha >= '2026-10-01'
ORDER BY integrante, p.fecha;


-- -----------------------------------------------------------------------------
-- C) Cuotas pendientes de cada beneficiario (lo que haría "Confirmar":
--    aplica el monto a las más antiguas, sobrante a favor).
-- -----------------------------------------------------------------------------
SELECT
  c.persona_id,
  CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
  c.id AS cuota_id, c.mes, c.anio, c.monto, c.estado,
  COALESCE(SUM(d.monto_pagado),0) AS abonado,
  GREATEST(c.monto - COALESCE(SUM(d.monto_pagado),0),0) AS saldo
FROM cuotas c
JOIN personas per ON per.id = c.persona_id
LEFT JOIN pago_detalle d ON d.tipo='cuota' AND d.referencia_id = c.id
WHERE c.estado IN ('pendiente','vencido')
  AND c.persona_id IN (
        SELECT a.integrante_id FROM comprobante_asignaciones a
        WHERE a.pago_id IS NULL AND a.estado IN ('automatica','aprobada','pendiente_revision'))
GROUP BY c.id
ORDER BY integrante, c.anio, c.mes;


-- -----------------------------------------------------------------------------
-- D) Integrantes nombrados en los conceptos (los otros beneficiarios del reparto)
--    y su relación con quien depositó (apoderado / pagador autorizado).
-- -----------------------------------------------------------------------------
SELECT
  p.id, p.rut, CONCAT(p.nombres,' ',p.apellido_paterno,' ',COALESCE(p.apellido_materno,'')) AS nombre,
  p.estado, p.apoderado_id,
  CONCAT(apo.nombres,' ',apo.apellido_paterno) AS apoderado
FROM personas p
LEFT JOIN personas apo ON apo.id = p.apoderado_id
WHERE (p.nombres LIKE '%Cesar%'  AND p.apellido_paterno LIKE '%Forma%')
   OR (p.nombres LIKE '%Maia%'   AND p.apellido_paterno LIKE '%Forma%')
   OR (p.nombres LIKE '%Piero%'  AND p.apellido_paterno LIKE '%Cort%')
   OR (p.nombres LIKE '%Mariam%' AND p.apellido_paterno LIKE '%Ramos%')
   OR REPLACE(REPLACE(p.rut,'.',''),'-','') IN ('236312658','242719581','24271958')
ORDER BY nombre;

SELECT pa.*, CONCAT(pg.nombres,' ',pg.apellido_paterno) AS pagador,
       CONCAT(bf.nombres,' ',bf.apellido_paterno) AS beneficiario
FROM pagadores_autorizados pa
JOIN personas pg ON pg.id = pa.pagador_id
JOIN personas bf ON bf.id = pa.beneficiario_id
ORDER BY pa.id;


-- -----------------------------------------------------------------------------
-- E) Depósitos repetidos: mismo integrante + mismo monto + misma fecha
--    (ej. Marianela Valdivia #40 y #42).
-- -----------------------------------------------------------------------------
SELECT
  cd.persona_id,
  CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
  cd.monto, cd.fecha_deposito,
  COUNT(*) AS veces,
  GROUP_CONCAT(cd.id ORDER BY cd.id)                         AS ids,
  GROUP_CONCAT(COALESCE(LEFT(cd.hash_archivo,12),'NULL') ORDER BY cd.id) AS hashes,
  GROUP_CONCAT(cd.adjunto_path ORDER BY cd.id SEPARATOR ' | ') AS archivos,
  GROUP_CONCAT(COALESCE(cd.pago_id,'-') ORDER BY cd.id)      AS pagos_legacy
FROM comprobantes_deposito cd
JOIN personas per ON per.id = cd.persona_id
GROUP BY cd.persona_id, cd.monto, cd.fecha_deposito
HAVING COUNT(*) > 1
ORDER BY cd.fecha_deposito DESC;


-- -----------------------------------------------------------------------------
-- F) Pagos que ya usan el archivo de un depósito pendiente (registrado por
--    "Formularios → Pago" o 📎 sin quedar vinculado).
-- -----------------------------------------------------------------------------
SELECT cd.id AS comprobante_id, cd.adjunto_path,
       p.id AS pago_id, p.persona_id, p.monto_total, DATE(p.fecha) AS registrado
FROM comprobantes_deposito cd
JOIN pagos p ON p.comprobante_path = cd.adjunto_path
WHERE cd.pago_id IS NULL
   OR EXISTS (SELECT 1 FROM comprobante_asignaciones a
              WHERE a.comprobante_id = cd.id AND a.pago_id IS NULL)
ORDER BY cd.id;


-- -----------------------------------------------------------------------------
-- G) Últimos intentos de confirmar (registro de actividad). Si "Confirmar" dio
--    error 500 no queda aquí (la auditoría solo guarda los exitosos), pero sí
--    se ven aprobaciones/rechazos y pagos creados.
-- -----------------------------------------------------------------------------
SELECT *
FROM auditoria
WHERE fecha >= '2026-11-10'
  AND (ruta LIKE '%deposit%' OR ruta LIKE '%pagos%')
ORDER BY id DESC
LIMIT 50;

-- -----------------------------------------------------------------------------
-- H) DEPÓSITOS DUPLICADOS QUE YA SE PAGARON DOS VECES.
--    Grupos del bloque E (mismo integrante + monto + fecha) con los pagos que
--    generó cada comprobante: por reparto (asignación), por el vínculo antiguo
--    (cd.pago_id) o porque el pago usa el mismo archivo. Si pagos_distintos > 1
--    el integrante quedó con el pago repetido (revisar el comprobante a ojo:
--    pueden ser dos meses distintos pagados el mismo día).
-- -----------------------------------------------------------------------------
SELECT
  g.persona_id,
  CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
  g.monto, g.fecha_deposito,
  GROUP_CONCAT(DISTINCT x.comprobante_id ORDER BY x.comprobante_id) AS comprobantes,
  COUNT(DISTINCT x.pago_id) AS pagos_distintos,
  GROUP_CONCAT(DISTINCT CONCAT(x.comprobante_id,'→pago ',x.pago_id,' $',pg.monto_total,
               ' (', COALESCE((SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio) ORDER BY c.anio,c.mes)
                                FROM pago_detalle pd JOIN cuotas c ON c.id = pd.referencia_id
                               WHERE pd.pago_id = pg.id AND pd.tipo='cuota'), 'sin cuotas = a favor'), ')')
               ORDER BY x.comprobante_id SEPARATOR ' | ') AS detalle_pagos
FROM (
  SELECT persona_id, monto, fecha_deposito
  FROM comprobantes_deposito
  GROUP BY persona_id, monto, fecha_deposito
  HAVING COUNT(*) > 1
) g
JOIN personas per ON per.id = g.persona_id
JOIN comprobantes_deposito cd
  ON cd.persona_id = g.persona_id AND cd.monto = g.monto AND cd.fecha_deposito = g.fecha_deposito
JOIN (
  SELECT a.comprobante_id, a.pago_id FROM comprobante_asignaciones a WHERE a.pago_id IS NOT NULL
  UNION
  SELECT id, pago_id FROM comprobantes_deposito WHERE pago_id IS NOT NULL
  UNION
  SELECT cd2.id, p.id FROM comprobantes_deposito cd2 JOIN pagos p ON p.comprobante_path = cd2.adjunto_path
) x ON x.comprobante_id = cd.id
JOIN pagos pg ON pg.id = x.pago_id
GROUP BY g.persona_id, g.monto, g.fecha_deposito
ORDER BY pagos_distintos DESC, g.fecha_deposito DESC;


-- -----------------------------------------------------------------------------
-- I) Tarifa de los beneficiarios de los repartos a corregir (cuotas pendientes
--    con su monto), para saber cuánto le toca a cada uno.
--    Katherine/César/Maia (#95, #96), Sebastián/Piero (#81), Monserrat (#80),
--    Antonella/Mariam (#74), Marianela (#40/#42), Fernanda (#124), Constanza (#79).
-- -----------------------------------------------------------------------------
SELECT c.persona_id, CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
       GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',c.monto) ORDER BY c.anio, c.mes) AS cuotas_pendientes,
       SUM(c.monto) AS total_pendiente
FROM cuotas c
JOIN personas per ON per.id = c.persona_id
WHERE c.estado IN ('pendiente','vencido')
  AND c.persona_id IN (SELECT persona_id FROM comprobantes_deposito WHERE id IN (40,42,74,79,80,81,95,96,124)
                       UNION SELECT 1212 UNION SELECT 1341 UNION SELECT 1326 UNION SELECT 1494)
GROUP BY c.persona_id
ORDER BY integrante;

-- =============================================================================
-- FIN
-- =============================================================================
