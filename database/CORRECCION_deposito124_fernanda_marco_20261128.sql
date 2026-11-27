-- =============================================================================
-- CORRECCIÓN — Folios 68/71 y 124: pagos de Fernanda Salvador y Marco Flores
-- Base: PRODUCCIÓN
-- =============================================================================
-- Revisado con tesorería:
--   * Los pagos 2712 (folio 71) y 2715 (folio 68), $12.000 c/u, salen de UN mismo
--     depósito de $24.000 = OCTUBRE de Fernanda + OCTUBRE de Marco Flores.
--     Hoy los dos están a nombre de Fernanda (1258): uno pagó su octubre y el
--     otro su noviembre.
--   * El folio 124 ($24.000, "Noviembre", sin procesar) = NOVIEMBRE de los dos.
--
-- Qué hace:
--   1) El pago que hoy cubre el NOVIEMBRE de Fernanda pasa a Marco y se aplica a
--      su cuota de OCTUBRE (pago, detalle, estado de ambas cuotas, puntaje y la
--      asignación del folio de ese pago).
--   2) Folio 124: Fernanda $12.000 + Marco $12.000, ambas 'aprobada'.
--
-- Después, en el panel:
--   a) Tablas → Pagos → el pago traspasado (ahora de Marco) → "fecha de pago":
--      guardar la misma fecha que tiene → recalcula el puntaje de octubre de Marco.
--   b) Tablas → Depósitos → #124 → 👥 → "Confirmar reparto" → noviembre de ambos.
--   c) Si producción aún no tiene el despliegue c7b04ed: fecha de pago 04-11-2026
--      a los 2 pagos nuevos del #124.
--
-- REQUISITO: respaldo de pagos, pago_detalle, cuotas, puntajes y
-- comprobante_asignaciones.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura)
-- -----------------------------------------------------------------------------
-- 1a) Marco Flores: debe salir UNA persona activa. Anotar su id.
--     Revisar sus cuotas pendientes: octubre debe ser la más antigua ($12.000).
SELECT p.id, p.rut,
       CONCAT(p.nombres,' ',p.apellido_paterno,' ',COALESCE(p.apellido_materno,'')) AS nombre,
       p.estado, p.apoderado_id,
       (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',c.monto) ORDER BY c.anio, c.mes)
          FROM cuotas c WHERE c.persona_id = p.id AND c.estado IN ('pendiente','vencido')) AS cuotas_pendientes
FROM personas p
WHERE p.nombres LIKE '%Marco%' AND p.apellido_paterno LIKE '%Flores%';

-- 1b) Los dos pagos de Fernanda: uno debe cubrir 10/2026 y el otro 11/2026.
SELECT pg.id AS pago_id, pg.persona_id, pg.monto_total, DATE(pg.fecha) AS registrado,
       pg.fecha_pago_real, pg.comprobante_path,
       (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',pd.monto_pagado))
          FROM pago_detalle pd JOIN cuotas c ON c.id = pd.referencia_id
         WHERE pd.pago_id = pg.id AND pd.tipo = 'cuota') AS cuotas,
       (SELECT GROUP_CONCAT(a.comprobante_id) FROM comprobante_asignaciones a
         WHERE a.pago_id = pg.id) AS folio
FROM pagos pg
WHERE pg.id IN (2712, 2715);

-- 1c) Folio 124: 1 asignación, Fernanda, $12.000, sin pago.
SELECT a.id, a.comprobante_id, a.integrante_id, a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a WHERE a.comprobante_id = 124;


-- -----------------------------------------------------------------------------
-- PASO 2 — CORRECCIÓN (ESCRIBE). Correr el bloque completo en una sola ejecución.
-- -----------------------------------------------------------------------------
-- Marcos Antonio Flores Marin = persona 1011 (PASO 1). NULL si no está activo.
SET @marco = (SELECT id FROM personas WHERE id = 1011 AND estado <> 'inactivo');

SET @cuota_nov_fer   = (SELECT id FROM cuotas WHERE persona_id = 1258 AND mes = 11 AND anio = 2026);
SET @cuota_oct_marco = (SELECT id FROM cuotas WHERE persona_id = @marco AND mes = 10 AND anio = 2026
                          AND estado IN ('pendiente','vencido'));
-- El pago (2712 o 2715) que hoy cubre el noviembre de Fernanda: según el PASO 1
-- es el 2715 (folio 68, fecha real 06-10-2026)
SET @pago_mover = (SELECT IF(COUNT(*) = 1, MIN(pd.pago_id), NULL) FROM pago_detalle pd
                   WHERE pd.tipo = 'cuota' AND pd.referencia_id = @cuota_nov_fer
                     AND pd.pago_id IN (2712, 2715));

-- Seguros: todo encontrado, montos de $12.000, octubre de Marco sin abonos,
-- el pago cubre solo esa cuota y es el único pago del noviembre de Fernanda.
SET @ok = (@marco IS NOT NULL AND @cuota_nov_fer IS NOT NULL
       AND @cuota_oct_marco IS NOT NULL AND @pago_mover IS NOT NULL
       AND (SELECT monto FROM cuotas WHERE id = @cuota_oct_marco) = 12000
       AND (SELECT COALESCE(SUM(monto_pagado),0) FROM pago_detalle
             WHERE tipo = 'cuota' AND referencia_id = @cuota_oct_marco) = 0
       AND (SELECT monto_total FROM pagos WHERE id = @pago_mover AND persona_id = 1258) = 12000
       AND (SELECT COUNT(*) FROM pago_detalle WHERE pago_id = @pago_mover) = 1
       AND (SELECT COUNT(*) FROM pago_detalle
             WHERE tipo = 'cuota' AND referencia_id = @cuota_nov_fer) = 1);

-- Revisar: ok debe ser 1. Si es 0 o NULL, NO se escribe nada (ver PASO 1).
-- Esperado: ok=1, marco=1011, pago_a_traspasar=2715.
SELECT @ok AS ok, @marco AS marco, @pago_mover AS pago_a_traspasar,
       @cuota_nov_fer AS cuota_nov_fernanda, @cuota_oct_marco AS cuota_oct_marco;

START TRANSACTION;

-- 1) Traspasar el pago a Marco y aplicarlo a su octubre
UPDATE pagos SET persona_id = @marco
 WHERE id = @pago_mover AND persona_id = 1258 AND @ok;

UPDATE pago_detalle SET referencia_id = @cuota_oct_marco
 WHERE pago_id = @pago_mover AND tipo = 'cuota' AND referencia_id = @cuota_nov_fer AND @ok;

UPDATE cuotas SET estado = 'pagado'
 WHERE id = @cuota_oct_marco AND estado IN ('pendiente','vencido') AND @ok;

-- El noviembre de Fernanda vuelve a quedar por pagar (lo paga el folio 124)
UPDATE cuotas
   SET estado = CASE WHEN fecha_vencimiento < CURDATE() THEN 'vencido' ELSE 'pendiente' END
 WHERE id = @cuota_nov_fer AND estado = 'pagado' AND @ok;

DELETE FROM puntajes WHERE cuota_id = @cuota_nov_fer AND @ok;

-- La asignación del folio de ese pago pasa a Marco
UPDATE comprobante_asignaciones SET integrante_id = @marco
 WHERE pago_id = @pago_mover AND integrante_id = 1258 AND @ok;

-- 2) Folio 124: Fernanda $12.000 + Marco $12.000
UPDATE comprobante_asignaciones
   SET estado = 'aprobada', revisado_en = NOW()
 WHERE comprobante_id = 124 AND integrante_id = 1258
   AND monto_asignado = 12000 AND pago_id IS NULL AND @ok;

INSERT INTO comprobante_asignaciones
  (comprobante_id, integrante_id, monto_asignado, estado, revisado_en)
SELECT 124, @marco, 12000, 'aprobada', NOW()
FROM DUAL
WHERE @ok
  AND NOT EXISTS (SELECT 1 FROM comprobante_asignaciones
                  WHERE comprobante_id = 124 AND integrante_id = @marco);

-- Bitácora (Actividad → Pagos)
INSERT INTO auditoria (actor_tipo, actor_id, actor_nombre, rol, rol_base, modulo, accion,
                       metodo, ruta, registro_id, persona_id, detalle, resultado)
SELECT 'usuario', NULL, 'Ajuste SQL (soporte)', 'soporte', 'admin', 'pagos', 'traspasar-pago',
       'SQL', 'database/CORRECCION_deposito124_fernanda_marco_20261128.sql', @pago_mover, @marco,
       CONCAT('{"de_persona":1258,"a_persona":', @marco, ',"cuota_antes":', @cuota_nov_fer,
              ',"cuota_ahora":', @cuota_oct_marco, '}'),
       'Pago del octubre de Marco registrado a nombre de Fernanda; folio 124 repartido a ambos'
FROM DUAL WHERE @ok;

COMMIT;


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). Usa @marco: correrlo en la misma
-- ejecución que el PASO 2 (o reemplazar @marco por su id).
-- -----------------------------------------------------------------------------
-- Pagos 2712/2715: uno de Fernanda (10/2026) y otro de Marco (10/2026)
SELECT pg.id AS pago_id, pg.persona_id,
       CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
       (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,' persona ',c.persona_id))
          FROM pago_detalle pd JOIN cuotas c ON c.id = pd.referencia_id
         WHERE pd.pago_id = pg.id AND pd.tipo = 'cuota') AS cuotas
FROM pagos pg JOIN personas per ON per.id = pg.persona_id
WHERE pg.id IN (2712, 2715);

-- Octubre y noviembre de ambos: octubre 'pagado', noviembre pendiente/vencido
SELECT c.persona_id, c.mes, c.anio, c.monto, c.estado
FROM cuotas c
WHERE c.persona_id IN (1258, @marco) AND c.anio = 2026 AND c.mes IN (10, 11)
ORDER BY c.persona_id, c.mes;

-- Folio 124: 2 filas 'aprobada' sin pago, suma 24000
SELECT a.comprobante_id, a.integrante_id, a.monto_asignado, a.estado, a.pago_id
FROM comprobante_asignaciones a WHERE a.comprobante_id = 124;
