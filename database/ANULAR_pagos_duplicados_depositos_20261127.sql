-- =============================================================================
-- ANULACIÓN DE PAGOS DUPLICADOS POR DEPÓSITOS REENVIADOS — PRODUCCIÓN
-- Fecha: 2026-11-27
-- =============================================================================
-- Origen: comprobantes subidos ANTES del control de duplicados (sin hash) y
-- reenviados DESPUÉS del 10-11 (con hash) no se detectaron como iguales. El
-- 25-11 tesorería confirmó ambos (registro de actividad 1836-1885), así que el
-- integrante quedó con DOS pagos por un solo depósito.
--
-- Se anula el pago del comprobante ANTIGUO: se confirmó después, por eso se
-- aplicó a los meses siguientes (o quedó como saldo a favor). El pago del
-- comprobante reenviado se conserva.
--
--   pago  comprobante (par)   integrante                     efecto actual
--   2696  101 (par 130)       Manuel Angel Matias Molina     12/2026, 1/2027
--   2695  102 (par 131)       Isaías Eliam Molina            12/2026, 1/2027
--   2713   70 (par 114)       Oscar Manuel Santader          12/2026
--   2710   75 (par 117)       Julian Alonso Nogales          $66.000 a favor
--   2714   69 (par 115)       Isabel de la Guadalupe Molina  12/2026
--   2721   58 (par 110)       Ingri Andrea Gahona            11/2026
--   2719   60 (par 112)       Rayen Millaray Painequeo       11/2026
--   2731   41 (par 107)       Agustina Pascal Tapia          $60.000 a favor
--   2718   61 (par 111)       Gabriel Jesus Painequeo        11/2026
--
-- NO incluidos (revisar imagen primero):
--   Fernanda Salvador #68 (pago 2715) / #71 (pago 2712): ambos antiguos, pueden
--   ser octubre y noviembre en dos transferencias del mismo día.
--   Ximena Cure #20/#29: un solo pago (2616), ya estaba resuelto.
--
-- ANTES DE CORRER EL PASO 2:
--   1) Respaldo de pagos, pago_detalle, cuotas, puntajes,
--      comprobante_asignaciones y comprobantes_deposito.
--   2) Mirar los dos comprobantes de cada par en Tablas → Depósitos (📄) y
--      confirmar que es el MISMO depósito. Si un par resulta ser legítimo
--      (dos depósitos distintos), quitar su pago de la lista del PASO 0.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- PASO 0 — Lista de pagos a anular (editar aquí si algún par es legítimo)
-- -----------------------------------------------------------------------------
DROP TEMPORARY TABLE IF EXISTS anular_pagos;
CREATE TEMPORARY TABLE anular_pagos (pago_id BIGINT PRIMARY KEY);
INSERT INTO anular_pagos (pago_id) VALUES
  (2696), (2695), (2713), (2710), (2714), (2721), (2719), (2731), (2718);


-- -----------------------------------------------------------------------------
-- PASO 1 — VISTA PREVIA (solo lectura). Debe dar 9 filas, cada una con su par.
-- -----------------------------------------------------------------------------
SELECT
  p.id AS pago_id, p.persona_id,
  CONCAT(per.nombres,' ',per.apellido_paterno) AS integrante,
  p.monto_total, DATE(p.fecha) AS registrado, p.comprobante_path, p.detalle,
  (SELECT GROUP_CONCAT(CONCAT(c.mes,'/',c.anio,'=',pd.monto_pagado) ORDER BY c.anio,c.mes)
     FROM pago_detalle pd JOIN cuotas c ON c.id = pd.referencia_id
    WHERE pd.pago_id = p.id AND pd.tipo='cuota') AS cuotas_que_se_liberan,
  (SELECT GROUP_CONCAT(CONCAT('#',o.id,' ',COALESCE(o.concepto,'-')) ORDER BY o.id SEPARATOR ' | ')
     FROM comprobantes_deposito o
     JOIN comprobantes_deposito d ON d.adjunto_path = p.comprobante_path
    WHERE o.persona_id = d.persona_id AND o.monto = d.monto
      AND o.fecha_deposito = d.fecha_deposito) AS par_de_comprobantes
FROM pagos p
JOIN personas per ON per.id = p.persona_id
WHERE p.id IN (SELECT pago_id FROM anular_pagos)
ORDER BY p.id;


-- -----------------------------------------------------------------------------
-- PASO 2 — ANULACIÓN (ESCRIBE). phpMyAdmin abre una sesión nueva en cada
-- "Continuar" y las tablas temporales se pierden: pegar PASO 0 + PASO 2 juntos
-- en una sola ejecución. Primero correr PASO 0 + PASO 1 solos para revisar.
-- -----------------------------------------------------------------------------
DROP TEMPORARY TABLE IF EXISTS anular_cuotas;
CREATE TEMPORARY TABLE anular_cuotas (cuota_id BIGINT PRIMARY KEY);
INSERT INTO anular_cuotas (cuota_id)
SELECT DISTINCT referencia_id FROM pago_detalle
WHERE tipo = 'cuota' AND pago_id IN (SELECT pago_id FROM anular_pagos);

START TRANSACTION;

-- Bitácora en el registro de actividad (Actividad → Pagos)
INSERT INTO auditoria (actor_tipo, actor_id, actor_nombre, rol, rol_base, modulo, accion,
                       metodo, ruta, registro_id, persona_id, detalle, resultado)
SELECT 'usuario', NULL, 'Ajuste SQL (soporte)', 'soporte', 'admin', 'pagos', 'anular-duplicado',
       'SQL', 'database/ANULAR_pagos_duplicados_depositos_20261127.sql', p.id, p.persona_id,
       CONCAT('{"monto_total":', p.monto_total, ',"comprobante":"', COALESCE(p.comprobante_path,''), '"}'),
       'Pago duplicado por depósito reenviado (confirmado dos veces el 25-11)'
FROM pagos p WHERE p.id IN (SELECT pago_id FROM anular_pagos);

-- 1) Quitar el detalle del pago (libera las cuotas)
DELETE FROM pago_detalle WHERE pago_id IN (SELECT pago_id FROM anular_pagos);

-- 2) Recalcular el estado de las cuotas liberadas con lo que les queda pagado
UPDATE cuotas c
LEFT JOIN (SELECT referencia_id, SUM(monto_pagado) AS pagado
             FROM pago_detalle WHERE tipo = 'cuota'
            GROUP BY referencia_id) d ON d.referencia_id = c.id
SET c.estado = CASE
      WHEN COALESCE(d.pagado,0) >= c.monto THEN 'pagado'
      WHEN c.fecha_vencimiento < CURDATE()  THEN 'vencido'
      ELSE 'pendiente' END
WHERE c.id IN (SELECT cuota_id FROM anular_cuotas)
  AND c.estado IN ('pagado','pendiente','vencido');

-- 3) Quitar el puntaje de las cuotas que ya no están pagadas
DELETE pu FROM puntajes pu
JOIN cuotas c ON c.id = pu.cuota_id
JOIN anular_cuotas a ON a.cuota_id = c.id
WHERE c.estado <> 'pagado';

-- 4) El comprobante antiguo queda "Descartado" (no vuelve a "Por confirmar")
UPDATE comprobante_asignaciones
   SET pago_id = NULL, estado = 'rechazada', revisado_en = NOW()
 WHERE pago_id IN (SELECT pago_id FROM anular_pagos);
UPDATE comprobantes_deposito SET pago_id = NULL
 WHERE pago_id IN (SELECT pago_id FROM anular_pagos);

-- 5) Eliminar los pagos duplicados
DELETE FROM pagos WHERE id IN (SELECT pago_id FROM anular_pagos);

COMMIT;

-- Resultado: debe dar 0 pagos y mostrar las cuotas liberadas (pendiente/vencido).
SELECT COUNT(*) AS pagos_restantes FROM pagos WHERE id IN (SELECT pago_id FROM anular_pagos);
SELECT c.persona_id, c.id AS cuota_id, c.mes, c.anio, c.monto, c.estado
FROM cuotas c WHERE c.id IN (SELECT cuota_id FROM anular_cuotas)
ORDER BY c.persona_id, c.anio, c.mes;


-- -----------------------------------------------------------------------------
-- PASO 3 — VERIFICACIÓN (solo lectura). El bloque H del diagnóstico ya no debe
-- mostrar pagos_distintos = 2 para estos integrantes (salvo Fernanda).
-- -----------------------------------------------------------------------------
