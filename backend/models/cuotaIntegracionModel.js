// Cuota de integración por integrante (tabla cuotas_integracion, ver migrations.js).
// Lo pagado no se guarda: es la suma de sus pagos tipo 'integracion', así un pago
// nuevo, editado o eliminado se refleja solo. Estado: exenta | pagada | pendiente.
const db = require('../config/db');
const { monto: MONTO_INTEGRACION } = require('../config/cuotaIntegracion');
const { CATEGORIAS_HONORARIAS } = require('../utils/formacionRules');

function ejecutar(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => (err ? reject(err) : resolve(result)));
  });
}

const marcadoresHonorarios = CATEGORIAS_HONORARIAS.map(() => '?').join(', ');

// Genera el cargo a un integrante nuevo (no a honorarios). Idempotente: si ya lo
// tiene, no cambia nada. `conexion` opcional: una conexión mysql2/promise para
// hacerlo dentro de la misma transacción (aceptar solicitud).
const SQL_GENERAR = `
  INSERT IGNORE INTO cuotas_integracion (persona_id, monto, origen)
  SELECT p.id, ?, ?
  FROM personas p
  WHERE p.id = ?
    AND COALESCE(p.es_honorario, 0) = 0
    AND LOWER(TRIM(COALESCE(p.bloque, ''))) NOT IN (${marcadoresHonorarios})
`;

exports.generar = (personaId, origen, conexion = null) => {
  const params = [MONTO_INTEGRACION, origen, personaId, ...CATEGORIAS_HONORARIAS];
  if (conexion) return conexion.query(SQL_GENERAR, params);
  return ejecutar(SQL_GENERAR, params);
};

// Columnas de estado para unir a una consulta de personas (alias p).
exports.SQL_JOIN = `
  LEFT JOIN cuotas_integracion ci ON ci.persona_id = p.id
  LEFT JOIN (
    SELECT persona_id, SUM(monto_total) AS pagado
    FROM pagos WHERE tipo_pago = 'integracion'
    GROUP BY persona_id
  ) pint ON pint.persona_id = p.id
`;
exports.SQL_COLUMNAS = `
  ci.monto AS integracion_monto,
  COALESCE(pint.pagado, 0) AS integracion_pagado,
  CASE
    WHEN ci.id IS NULL THEN NULL
    WHEN ci.exenta = 1 THEN 'exenta'
    WHEN COALESCE(pint.pagado, 0) >= ci.monto THEN 'pagada'
    ELSE 'pendiente'
  END AS integracion_estado,
  CASE WHEN ci.id IS NOT NULL AND ci.exenta = 0
       THEN GREATEST(ci.monto - COALESCE(pint.pagado, 0), 0) ELSE 0 END AS integracion_pendiente
`;

exports.obtenerPorPersona = personaId =>
  ejecutar(`
    SELECT ${exports.SQL_COLUMNAS}, ci.exenta, ci.observacion
    FROM personas p
    ${exports.SQL_JOIN}
    WHERE p.id = ?
  `, [personaId]).then(rows => {
    const fila = rows[0];
    if (!fila || !fila.integracion_estado) return null;
    return {
      monto: Number(fila.integracion_monto),
      pagado: Number(fila.integracion_pagado),
      pendiente: Number(fila.integracion_pendiente),
      estado: fila.integracion_estado,
      observacion: fila.observacion || null
    };
  });

// Tesorería: 'exentar' (no la paga, p. ej. alguien que regresa) o 'cobrar'
// (quitar la exención, o generarla a quien no la tenía).
exports.cambiar = (personaId, accion, usuario, observacion) => {
  const exenta = accion === 'exentar' ? 1 : 0;
  return ejecutar(`
    INSERT INTO cuotas_integracion (persona_id, monto, exenta, origen, observacion, actualizado_por)
    VALUES (?, ?, ?, 'manual', ?, ?)
    ON DUPLICATE KEY UPDATE exenta = VALUES(exenta), observacion = VALUES(observacion),
                            actualizado_por = VALUES(actualizado_por)
  `, [personaId, MONTO_INTEGRACION, exenta, observacion || null, usuario || null]);
};

// Para la exportación de deudores: persona_id → saldo pendiente (solo con saldo).
exports.listarPendientes = () =>
  ejecutar(`
    SELECT p.id AS persona_id, ${exports.SQL_COLUMNAS}
    FROM personas p
    ${exports.SQL_JOIN}
    WHERE ci.id IS NOT NULL AND ci.exenta = 0
  `).then(rows => rows
    .filter(r => Number(r.integracion_pendiente) > 0)
    .map(r => ({ persona_id: r.persona_id, pendiente: Number(r.integracion_pendiente) })));
