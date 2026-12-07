// Vincula las cartas de justificación con la actividad escrita a mano a la única
// actividad registrada ese día (justificacionModel.vincularCartasSinActividad) y
// recalcula el puntaje de quienes cambiaron de "ausente" a justificado. Se llama
// al iniciar el servidor (cartas antiguas) y al crear o editar una actividad (la
// carta suele llegar antes de que la actividad exista en el sistema). Nunca lanza.
const justificacionModel = require('../models/justificacionModel');
const puntajeModel = require('../models/puntajeModel');

async function vincularCartasSinActividad({ fecha, origen } = {}) {
  try {
    const { vinculadas, personas } = await justificacionModel.vincularCartasSinActividad({ fecha });
    if (!vinculadas) return;

    console.log(`[Justificaciones] ${origen || 'vínculo'}: ${vinculadas} carta(s) vinculada(s) a su actividad; ${personas.length} asistencia(s) pasaron a justificada.`);
    for (const personaId of personas) {
      await puntajeModel.recalcularPuntajesAsistencia(personaId)
        .catch(err => console.error(`[Justificaciones] Error recalculando puntaje de ${personaId}:`, err));
    }
  } catch (err) {
    console.error('[Justificaciones] Error vinculando cartas sin actividad:', err);
  }
}

module.exports = { vincularCartasSinActividad };
