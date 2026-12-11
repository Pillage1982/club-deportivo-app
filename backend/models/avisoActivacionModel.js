// Aviso diario "activa tu perfil del Portal" (dic-2026). Todo en hora de Chile: la
// conexión MySQL fija el time_zone de Chile (config/db.js), así que CURDATE() es local.
const db = require('../config/db');
const { CATEGORIAS_HONORARIAS } = require('../utils/formacionRules');

function ejecutar(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => {
      if (err) { reject(err); return; }
      resolve(result);
    });
  });
}

const marcadoresHonorarios = CATEGORIAS_HONORARIAS.map(() => '?').join(', ');

// Integrantes activos (bailarines y socios, sin honorarios), con un email con forma
// válida, que todavía no crean su contraseña del Portal (sin fila en socios_auth o
// con pin_cambiado = 0) y a quienes hoy aún no se les intentó el aviso.
function condicionPendientes() {
  return `
    p.activo = 1
    AND COALESCE(p.estado, 'activo') = 'activo'
    AND COALESCE(p.es_honorario, 0) = 0
    AND LOWER(TRIM(COALESCE(p.bloque, ''))) NOT IN (${marcadoresHonorarios})
    AND p.email REGEXP '^[^@[:space:]]+@[^@[:space:]]+\\\\.[^@[:space:]]+$'
    AND NOT EXISTS (
      SELECT 1 FROM socios_auth sa WHERE sa.persona_id = p.id AND sa.pin_cambiado = 1
    )
  `;
}

exports.obtenerPendientesHoy = limite =>
  ejecutar(`
    SELECT p.id, p.nombres, p.apellido_paterno, p.email
    FROM personas p
    WHERE ${condicionPendientes()}
      AND NOT EXISTS (
        SELECT 1 FROM avisos_activacion_portal a WHERE a.persona_id = p.id AND a.fecha = CURDATE()
      )
    ORDER BY p.id
    LIMIT ?
  `, [...CATEGORIAS_HONORARIAS, limite]);

// Totales del día: cuántos siguen sin activar y cuántos avisos se enviaron o fallaron hoy.
exports.resumenHoy = () =>
  ejecutar(`
    SELECT
      (SELECT COUNT(*) FROM personas p WHERE ${condicionPendientes()}) AS sin_activar,
      (SELECT COUNT(*) FROM avisos_activacion_portal WHERE fecha = CURDATE() AND estado = 'enviado') AS enviados_hoy,
      (SELECT COUNT(*) FROM avisos_activacion_portal WHERE fecha = CURDATE() AND estado = 'error') AS errores_hoy
  `, [...CATEGORIAS_HONORARIAS]).then(rows => rows[0]);

exports.marcar = (personaId, estado, detalle = null) =>
  ejecutar(`
    INSERT IGNORE INTO avisos_activacion_portal (persona_id, fecha, estado, detalle)
    VALUES (?, CURDATE(), ?, ?)
  `, [personaId, estado, detalle ? String(detalle).substring(0, 255) : null]);
