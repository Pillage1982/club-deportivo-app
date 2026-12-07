// Controlador HTTP de actividades: valida CRUD, cierre, ausencias, multas y notificaciones por correo.
const eventoModel = require('../models/eventoModel');
const asistenciaModel = require('../models/asistenciaModel');
const multaModel = require('../models/multaModel');
const puntajeModel = require('../models/puntajeModel');
const multasConfig = require('../config/multas');
const { notificarAusentesEvento } = require('../services/emailService');
const { vincularCartasSinActividad } = require('../services/vinculoJustificacionService');

// Cartas de justificación enviadas con la actividad escrita a mano para ese día:
// ahora que la actividad existe, se vinculan si es la única del día.
function vincularCartasDelDia(fecha, origen) {
  const dia = String(fecha || '').substring(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(dia)) vincularCartasSinActividad({ fecha: dia, origen });
}

// Categorías de actividad de la agrupación: ensayo, misa, reunión, presentación y otros.
const tiposPermitidos = [
  'entrenamiento',
  'misa',
  'reunion',
  'partido',
  'otro'
];

function textoValido(valor, minimo = 3) {
  if (typeof valor !== 'string') return false;

  const texto = valor.trim();

  if (texto.length < minimo) return false;

  const tieneLetrasONumeros = /[a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]/.test(texto);
  const caracteresPermitidos = /^[a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s.,#°-]+$/.test(texto);

  return tieneLetrasONumeros && caracteresPermitidos;
}

function validarEvento(body) {
  const nombre = body.nombre ? body.nombre.trim() : '';
  const tipo = body.tipo ? body.tipo.trim() : '';
  const fecha = body.fecha ? body.fecha.trim() : '';
  const ubicacion = body.ubicacion ? body.ubicacion.trim() : '';
  const descripcion = body.descripcion ? body.descripcion.trim() : '';

  if (!textoValido(nombre)) {
    return 'Ingrese un nombre de actividad valida';
  }

  if (!tiposPermitidos.includes(tipo)) {
    return 'Seleccione un tipo de actividad valida';
  }

  if (!fecha || Number.isNaN(Date.parse(fecha))) {
    return 'Seleccione una fecha valida';
  }

  if (!textoValido(ubicacion)) {
    return 'Ingrese una ubicacion valida';
  }

  if (descripcion && !textoValido(descripcion)) {
    return 'Ingrese una descripcion valida';
  }

  const tolerancia = body.tolerancia_minutos;
  if (tolerancia !== undefined && tolerancia !== null && tolerancia !== '') {
    const minutos = Number(tolerancia);
    if (!Number.isInteger(minutos) || minutos < 0 || minutos > 180) {
      return 'Seleccione un margen de tolerancia valido';
    }
  }

  return null;
}

exports.listar = (req, res) => {
  eventoModel.obtenerEventos((err, results) => {
    if (err) {
      return res.status(500).send(err);
    }

    res.json(results);
  });
};

exports.crear = (req, res) => {

    const errorValidacion = validarEvento(req.body);

  if (errorValidacion) {
    return res.status(400).json({
      mensaje: errorValidacion
    });
  }

  eventoModel.crearEvento(

    req.body,

    (err, result) => {

      if (err) {

        return res.status(500).json(err);

      }

      vincularCartasDelDia(req.body.fecha, 'actividad creada');
      res.json({
        mensaje: 'Actividad creada'
      });

    }

  );

};

exports.actualizar = (req, res) => {

  const errorValidacion = validarEvento(req.body);

  if (errorValidacion) {
    return res.status(400).json({
      mensaje: errorValidacion
    });
  }

  eventoModel.actualizarEvento(

    req.params.id,

    req.body,

    (err, result) => {

      if (err) {

        return res.status(500).json(err);

      }

      vincularCartasDelDia(req.body.fecha, 'actividad actualizada');
      res.json({
        mensaje: 'Actividad actualizada'
      });

    }

  );

};

exports.eliminar = (req, res) => {

  eventoModel.eliminarEvento(

    req.params.id,

    (err, result) => {

      if (err) {

        return res.status(500).json(err);

      }

      // Las asistencias se borran en cascada, pero los puntos no (puntajes no
      // tiene clave foránea) y seguían sumando en el ranking.
      puntajeModel.eliminarPuntajesEvento(req.params.id)
        .then(() => res.json({ mensaje: 'Actividad eliminada' }))
        .catch(errPuntaje => {
          console.error('Error eliminando puntajes de la actividad:', errPuntaje);
          res.json({ mensaje: 'Actividad eliminada, pero no se pudieron quitar sus puntos del ranking' });
        });

    }

  );

};

exports.cerrar = (req, res) => {

  const id = req.params.id;

  eventoModel.obtenerEventoPorId(id, (err, evento) => {

    if (err) {
      return res.status(500).json({ mensaje: 'Error al verificar actividad' });
    }

    if (!evento) {
      return res.status(404).json({ mensaje: 'Actividad no encontrada' });
    }

    if (evento.finalizado) {
      return res.status(400).json({ mensaje: 'La actividad ya está finalizada' });
    }

    asistenciaModel.registrarAusentesEvento(id, (ausErr, ausResult) => {

      if (ausErr) {
        return res.status(500).json({ mensaje: 'Error al registrar ausentes' });
      }

      const totalAusentes = ausResult ? ausResult.affectedRows : 0;

      // Con las multas deshabilitadas se salta la generación y se cierra igual
      const generarMultas = multasConfig.habilitadas
        ? (cb) => multaModel.crearMultasAusentes(id, cb)
        : (cb) => cb(null);

      generarMultas((multaErr) => {

        if (multaErr) {
          return res.status(500).json({ mensaje: 'Error al generar multas por inasistencia' });
        }

        eventoModel.cerrarEvento(id, (cerrarErr) => {

          if (cerrarErr) {
            return res.status(500).json({ mensaje: 'Error al finalizar actividad' });
          }

          const detalle = totalAusentes > 0
            ? ` Se registraron ${totalAusentes} ausente(s)${multasConfig.habilitadas ? ' con multa de $5.000' : ''}.`
            : ' Todos los integrantes tenían asistencia registrada.';

          res.json({
            mensaje: `Actividad finalizada.${detalle}`
          });

          // Envía correos en segundo plano (no bloquea la respuesta)
          asistenciaModel.obtenerAusentesConContacto(id, (contactErr, ausentes) => {
            if (contactErr || !ausentes) return;
            notificarAusentesEvento(ausentes, evento).catch(err => {
              console.error('[Email] Error general en notificaciones:', err);
            });
          });

        });

      });

    });

  });

};

// GET /publico/actividades (sin sesión): próximas actividades para gdcayquina.cl.
exports.listarProximosPublicos = (req, res) => {
  eventoModel.obtenerProximosPublicos(6, (err, rows) => {
    if (err) {
      console.error('Error al listar actividades públicas:', err);
      return res.status(500).json({ error: 'No se pudieron obtener las actividades' });
    }

    res.set('Cache-Control', 'public, max-age=300');
    res.json(rows);
  });
};
