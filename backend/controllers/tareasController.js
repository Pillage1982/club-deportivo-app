// Tareas programadas disparadas por un cron externo (Hostinger), no desde el panel.
// Se protegen con un token (CRON_TOKEN) en vez de sesión de usuario, porque las
// invoca una máquina. Sin CRON_TOKEN configurado, la tarea queda deshabilitada.
const cumpleanosModel = require('../models/cumpleanosModel');
const avisoActivacionModel = require('../models/avisoActivacionModel');
const emailService = require('../services/emailService');

function tokenValido(req) {
  const esperado = process.env.CRON_TOKEN;
  if (!esperado) return false;
  const recibido = req.get('x-cron-token') || req.query.token || '';
  return recibido === esperado;
}

// GET /tareas/cumpleanos?token=... → envía el saludo a los cumpleañeros de hoy
// (hora de Chile) y marca cada envío para no repetirlo.
// Con &simular=1 solo devuelve a quién se enviaría, sin enviar ni marcar nada:
// sirve para verificar en dev (BD real pero desactualizada) sin mandar correos.
exports.enviarCumpleanos = async (req, res) => {
  if (!tokenValido(req)) {
    return res.status(403).json({ mensaje: 'No autorizado' });
  }

  const simular = req.query.simular === '1' || req.query.simular === 'true';
  const hoy = new Date().toISOString().substring(0, 10);

  try {
    const cumpleaneros = await cumpleanosModel.obtenerCumpleanerosHoy();

    if (simular) {
      return res.json({
        simulacion: true,
        fecha: hoy,
        candidatos: cumpleaneros.length,
        destinatarios: cumpleaneros.map(p => ({
          id: p.id,
          nombre: `${p.nombres} ${p.apellido_paterno || ''}`.trim(),
          email: p.email
        }))
      });
    }

    let enviados = 0;
    const errores = [];

    for (const persona of cumpleaneros) {
      try {
        const ok = await emailService.enviarSaludoCumpleanos(persona);
        if (ok) {
          await cumpleanosModel.marcarEnviado(persona.id);
          enviados += 1;
        }
      } catch (err) {
        console.error('[Cumpleaños] Error enviando saludo a persona', persona.id, err);
        errores.push({ id: persona.id, error: err && err.message ? err.message : String(err) });
      }
    }

    res.json({
      fecha: hoy,
      candidatos: cumpleaneros.length,
      enviados,
      errores
    });
  } catch (err) {
    console.error('[Cumpleaños] Error ejecutando la tarea:', err);
    res.status(500).json({ mensaje: 'Error ejecutando la tarea de cumpleaños' });
  }
};

// GET /tareas/activacion-portal?token=... → aviso diario "activa tu perfil" a los
// integrantes activos que no han creado su contraseña del Portal. Envía por tandas
// (`limite`, por defecto 20, máx. 50) para que cada llamada termine rápido: el cron
// de Hostinger la llama cada 2 minutos entre las 09:00 y las 09:58 y cada tanda
// toma a los que aún no tienen aviso hoy. Con &simular=1 solo devuelve a quién se
// enviaría, sin enviar ni marcar nada.
exports.enviarAvisosActivacion = async (req, res) => {
  if (!tokenValido(req)) {
    return res.status(403).json({ mensaje: 'No autorizado' });
  }

  const simular = req.query.simular === '1' || req.query.simular === 'true';
  const limite = Math.min(50, Math.max(1, Number(req.query.limite) || 20));

  try {
    if (!simular && !emailService.avisoActivacionDisponible()) {
      return res.status(503).json({ mensaje: 'Falta configurar el correo o EMAIL_SECRETARIA_PASS: no se envía el aviso' });
    }

    const pendientes = await avisoActivacionModel.obtenerPendientesHoy(simular ? 1000 : limite);

    if (simular) {
      const resumen = await avisoActivacionModel.resumenHoy();
      return res.json({
        simulacion: true,
        ...resumen,
        por_enviar_hoy: pendientes.length,
        destinatarios: pendientes.map(p => ({
          id: p.id,
          nombre: `${p.nombres} ${p.apellido_paterno || ''}`.trim(),
          email: p.email
        }))
      });
    }

    let enviados = 0;
    const errores = [];
    let detenido = false;

    for (const persona of pendientes) {
      try {
        await emailService.enviarAvisoActivacionPortal(persona);
        await avisoActivacionModel.marcar(persona.id, 'enviado');
        enviados += 1;
      } catch (err) {
        // Si el SMTP rechaza la cuenta, se corta la tanda sin marcar a nadie más: se
        // reintentan en la siguiente llamada del cron.
        if (err && (err.code === 'EMASIVO_DETENIDO' || emailService.esBloqueoSmtp(err))) {
          console.error('[Activación Portal] SMTP rechazó la cuenta; se detiene la tanda:', err.message);
          detenido = true;
          break;
        }
        const mensaje = err && err.message ? err.message : String(err);
        console.error('[Activación Portal] Error enviando aviso a persona', persona.id, mensaje);
        await avisoActivacionModel.marcar(persona.id, 'error', mensaje).catch(() => {});
        errores.push({ id: persona.id, error: mensaje });
      }
    }

    const resumen = await avisoActivacionModel.resumenHoy();
    res.json({ enviados, errores, detenido, ...resumen });
  } catch (err) {
    console.error('[Activación Portal] Error ejecutando la tarea:', err);
    res.status(500).json({ mensaje: 'Error ejecutando el aviso de activación' });
  }
};
