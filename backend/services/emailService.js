// Servicio de correo: crea el transporte y notifica ausencias sin bloquear el cierre de una actividad.
const cuotaIntegracion = require('../config/cuotaIntegracion');
const cuentaDeposito = require('../config/cuentaDeposito');
const { ETIQUETA_ESTADO_CIVIL } = require('./fichaIngresoPdf');

let nodemailer = null;

try {
  nodemailer = require('nodemailer');
} catch (e) {
  console.warn('[Email] nodemailer no disponible. Ejecute npm install en el servidor.');
}

function emailConfigurado() {
  if (!nodemailer) return false;
  const pass = process.env.EMAIL_PASS || '';
  return pass.length > 0 && pass !== 'REEMPLAZAR_CON_CLAVE_DE_APLICACION';
}

// Sin EMAIL_HOST se mantiene Gmail (comportamiento original). Con EMAIL_HOST se
// usa ese SMTP, p. ej. los buzones @gdcayquina.cl de Hostinger:
// EMAIL_HOST=smtp.hostinger.com, EMAIL_PORT=465.
// authOverride: credenciales { user, pass } de otro buzón (p. ej. presidencia@) para
// que el correo salga realmente desde esa dirección; sin él usa EMAIL_USER/EMAIL_PASS.
// Tiempos límite: sin ellos un SMTP que no responde deja colgada la petición
// (p. ej. el envío de un comprobante desde el Portal espera este correo).
const TIEMPOS_SMTP = {
  connectionTimeout: 15000,
  greetingTimeout: 10000,
  socketTimeout: 30000
};

function opcionesTransporte(auth, extra) {
  if (process.env.EMAIL_HOST) {
    const port = Number(process.env.EMAIL_PORT) || 465;
    return {
      host: process.env.EMAIL_HOST,
      port,
      secure: port === 465,
      auth,
      ...TIEMPOS_SMTP,
      ...extra
    };
  }

  return { service: 'gmail', auth, ...TIEMPOS_SMTP, ...extra };
}

function authPorDefecto() {
  return {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  };
}

function crearTransporter(authOverride) {
  return nodemailer.createTransport(opcionesTransporte(authOverride || authPorDefecto()));
}

// ---------------------------------------------------------------------------
// ENVÍO MASIVO (avisos de inasistencia)
// ---------------------------------------------------------------------------
// El 28-11-2026 se cerraron 7 actividades a la vez y salieron ~2.100 correos en
// paralelo, cada uno con su propia conexión: Hostinger bloqueó la cuenta
// ("535 5.7.8 Temporarily blacklisted IP/Login Tuple") y solo llegaron 23.
// Ahora los avisos pasan por UNA fila global, con UNA conexión reutilizada y un
// máximo por minuto (EMAIL_MASIVO_POR_MINUTO, por defecto 30). Si el servidor
// rechaza la cuenta se detiene la fila para no prolongar el bloqueo.
// Un transporte por buzón (la cuenta por defecto o, p. ej., secretaria@ para el
// aviso de activación del Portal), cada uno con su propio límite por minuto.
const transportesMasivos = new Map();

function obtenerTransporteMasivo(auth) {
  const credenciales = auth || authPorDefecto();
  const clave = credenciales.user || '';
  if (!transportesMasivos.has(clave)) {
    const porMinuto = Math.max(1, Number(process.env.EMAIL_MASIVO_POR_MINUTO) || 30);
    transportesMasivos.set(clave, nodemailer.createTransport(opcionesTransporte(credenciales, {
      pool: true,
      maxConnections: 1,
      maxMessages: 100,
      rateDelta: 60000,
      rateLimit: porMinuto
    })));
  }
  return transportesMasivos.get(clave);
}

function cerrarTransporteMasivo(auth) {
  const clave = (auth || authPorDefecto()).user || '';
  const transporte = transportesMasivos.get(clave);
  if (transporte) transporte.close();
  transportesMasivos.delete(clave);
}

// Errores que indican que el servidor rechaza la cuenta o la IP: seguir
// intentando solo alarga el bloqueo.
function esBloqueoSmtp(err) {
  if (!err) return false;
  const texto = `${err.responseCode || ''} ${err.message || ''}`;
  return err.code === 'EAUTH'
    || /\b535\b|blacklist|too many failed logins|too many (connections|messages)|rate limit/i.test(texto);
}

const filaMasiva = [];
let filaMasivaActiva = false;

function encolarCorreoMasivo(opciones, auth) {
  return new Promise((resolve, reject) => {
    filaMasiva.push({ opciones, auth, resolve, reject });
    procesarFilaMasiva();
  });
}

async function procesarFilaMasiva() {
  if (filaMasivaActiva) return;
  filaMasivaActiva = true;

  try {
    while (filaMasiva.length > 0) {
      const tarea = filaMasiva.shift();
      try {
        tarea.resolve(await obtenerTransporteMasivo(tarea.auth).sendMail(tarea.opciones));
      } catch (err) {
        tarea.reject(err);

        if (esBloqueoSmtp(err)) {
          // Solo se descarta lo pendiente de ese mismo buzón.
          const usuario = (tarea.auth || authPorDefecto()).user;
          const descartados = [];
          for (let i = filaMasiva.length - 1; i >= 0; i--) {
            if ((filaMasiva[i].auth || authPorDefecto()).user === usuario) {
              descartados.unshift(filaMasiva.splice(i, 1)[0]);
            }
          }
          console.error(`[Email] Servidor SMTP rechazó la cuenta (${err.responseCode || err.code || 'sin código'}). Se detiene el envío masivo; ${descartados.length} correo(s) sin enviar.`);
          const errorBloqueo = new Error('Envío masivo detenido: el servidor SMTP rechazó la cuenta');
          errorBloqueo.code = 'EMASIVO_DETENIDO';
          descartados.forEach(t => t.reject(errorBloqueo));
          cerrarTransporteMasivo(tarea.auth);
        }
      }
    }
  } finally {
    filaMasivaActiva = false;
  }
}

// masivo: true → pasa por la fila de envío masivo (con la cuenta por defecto o con
// `auth`, cada buzón con su propio límite por minuto).
function enviarCorreo({ destinatario, asunto, cuerpo, cc, replyTo, adjuntos, remitente, auth, masivo }) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Correo no enviado a:', destinatario);
    return Promise.resolve();
  }

  const opciones = {
    from: remitente || `"Gran Diablada Calameña" <${process.env.EMAIL_USER}>`,
    to: destinatario,
    cc: cc || undefined,
    replyTo: replyTo || undefined,
    subject: asunto,
    html: cuerpo,
    attachments: adjuntos || undefined
  };

  if (masivo) return encolarCorreoMasivo(opciones, auth);

  return crearTransporter(auth).sendMail(opciones);
}

// Texto ingresado por el socio (motivo, nombres...) va dentro de HTML del correo.
function escaparHtml(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function formatearFechaTexto(fecha) {
  if (!fecha) return '';

  const d = new Date(String(fecha).replace(' ', 'T'));

  if (Number.isNaN(d.getTime())) return String(fecha).substring(0, 10);

  return d.toLocaleDateString('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

// Tipo de actividad como lo nombra la agrupación (eventos.tipo).
const NOMBRE_TIPO_ACTIVIDAD = {
  entrenamiento: 'el ensayo',
  misa: 'la misa',
  reunion: 'la reunión',
  partido: 'la presentación'
};

// Sin mención a multas: hoy no se cobran (deuda = cuotas − pagos). Lo que sí
// pesa es el puntaje (Art. 8.3/8.4), que define la ubicación en la formación.
function notificarAusenteEvento(persona, evento) {
  const nombre = [
    persona.nombres,
    persona.apellido_paterno,
    persona.apellido_materno || ''
  ].join(' ').trim();

  const actividad = NOMBRE_TIPO_ACTIVIDAD[evento.tipo] || 'la actividad';

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #222;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Estimado/a <strong>${escaparHtml(nombre)}</strong>:</p>
      <p>
        Usted ha quedado registrado/a como <strong style="color: #dc3545;">ausente</strong>
        en ${actividad} <strong>${escaparHtml(evento.nombre)}</strong>
        del ${escaparHtml(formatearFechaTexto(evento.fecha))}.
      </p>
      <p>
        No olvide que esto afectará su puntaje para la formación de futuras presentaciones.
      </p>
      <p style="margin-top: 24px;">
        Atentamente,<br>
        <strong>La Directiva</strong>
      </p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">
        Este es un mensaje automático. No responder a este correo.
      </p>
    </div>
  `;

  return enviarCorreo({
    destinatario: persona.email,
    asunto: `Ausencia registrada — ${evento.nombre}`,
    cuerpo,
    masivo: true
  });
}

async function notificarAusentesEvento(ausentes, evento) {
  if (!ausentes || ausentes.length === 0) return;

  const conEmail = ausentes.filter(p => p.email && p.email.trim() !== '');

  if (conEmail.length === 0) {
    console.log('[Email] Ningún ausente tiene email registrado.');
    return;
  }

  console.log(`[Email] Encolando avisos de inasistencia de "${evento.nombre}" para ${conEmail.length} ausente(s)...`);

  // Los correos se encolan todos, pero la fila los envía de a uno.
  const resultados = await Promise.allSettled(
    conEmail.map(persona => notificarAusenteEvento(persona, evento))
  );

  const enviados = resultados.filter(r => r.status === 'fulfilled').length;
  const rechazos = resultados.filter(r => r.status === 'rejected').map(r => r.reason);
  const detenidos = rechazos.filter(e => e && e.code === 'EMASIVO_DETENIDO').length;
  const fallidos = rechazos.length - detenidos;

  // Un resumen por tipo de error en vez de una línea por correo.
  if (fallidos > 0) {
    const porMensaje = {};
    rechazos
      .filter(e => !e || e.code !== 'EMASIVO_DETENIDO')
      .forEach(e => {
        const clave = (e && e.message) || String(e);
        porMensaje[clave] = (porMensaje[clave] || 0) + 1;
      });
    Object.entries(porMensaje).forEach(([mensaje, n]) =>
      console.error(`[Email] Error al enviar (${n}): ${mensaje}`));
  }

  console.log(`[Email] "${evento.nombre}": ${enviados} enviados, ${fallidos} fallidos${detenidos ? `, ${detenidos} sin enviar por bloqueo del servidor` : ''}.`);
}

// Enlace de "¿Olvidaste tu contraseña?" (directiva o socio).
// Devuelve false si el correo no está configurado, para que el controlador lo
// registre en el log (al usuario siempre se le responde un mensaje genérico).
function enviarEnlaceRecuperacion({ destinatario, nombre, enlace, esSocio, minutosVigencia }) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Enlace de recuperación no enviado a:', destinatario);
    return Promise.resolve(false);
  }

  const queCambia = esSocio ? 'tu contraseña del Portal del Integrante' : 'tu contraseña del panel de la directiva';
  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Hola <strong>${nombre}</strong>,</p>
      <p>Recibimos una solicitud para restablecer ${queCambia}.</p>
      <p style="text-align: center; margin: 28px 0;">
        <a href="${enlace}" style="background: #f47a22; color: #fff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">
          Crear una contraseña nueva
        </a>
      </p>
      <p style="font-size: 13px; color: #555;">
        El enlace sirve una sola vez y vence en ${minutosVigencia} minutos.
        Si no fuiste tú, ignora este correo: tu clave actual sigue funcionando.
      </p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">
        Este es un mensaje automático. No respondas a este correo.
      </p>
    </div>
  `;

  return enviarCorreo({
    destinatario,
    asunto: 'Restablecer tu contraseña — Gran Diablada Calameña',
    cuerpo
  }).then(() => true);
}

// =====================================
// CARTAS DEL PORTAL DEL SOCIO (pestaña Documentos)
// =====================================
// Mismo formato que las cartas en papel de la agrupación (Carta_Justificacion.doc
// y Carta_Postulacion_Bloques.doc): membrete, folio, "Calama, <fecha>",
// destinatarios, referencia con casillas marcadas, cuerpo y datos del firmante.
// La firma manuscrita se reemplaza por la constancia de envío autenticado.

const path = require('path');

const RUTA_LOGO = path.join(__dirname, '..', '..', 'frontend', 'img', 'logo-calamena.jpeg');

const DESTINO_JUSTIFICACIONES = () => process.env.EMAIL_JUSTIFICACIONES || 'justificaciones@gdcayquina.cl';
const DESTINO_CAPORALES = () => process.env.EMAIL_CAPORALES || 'caporales@gdcayquina.cl';

function formatearFolio(id) {
  return String(id).padStart(5, '0');
}

function fechaCarta(fecha) {
  const d = fecha ? new Date(String(fecha).replace(' ', 'T')) : new Date();
  const valida = Number.isNaN(d.getTime()) ? new Date() : d;
  return valida.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
}

function casilla(marcada) {
  return marcada ? '(<strong>&nbsp;X&nbsp;</strong>)' : '(&nbsp;&nbsp;&nbsp;)';
}

function membreteCarta(folio, fecha) {
  return `
    <table role="presentation" width="100%" style="border-collapse: collapse;">
      <tr>
        <td style="width: 90px; vertical-align: middle;">
          <img src="cid:logo-gdc" alt="GDC" width="80" style="display: block; border-radius: 50%;">
        </td>
        <td style="text-align: center; vertical-align: middle; font-size: 18px; color: #222;">
          BAILE RELIGIOSO<br>“GRAN DIABLADA CALAMEÑA”
        </td>
      </tr>
    </table>
    <p style="text-align: right; margin: 24px 0 4px;"><strong>Folio Nº ${formatearFolio(folio)}</strong></p>
    <p style="text-align: right; margin: 0 0 24px;"><strong>Calama,</strong> ${fechaCarta(fecha)}</p>
  `;
}

function constanciaEnvio(fecha) {
  return `Enviada electrónicamente desde el Portal del Integrante con la sesión del titular (${escaparHtml(fecha)}).`;
}

function adjuntoLogo() {
  return { filename: 'logo-gdc.jpeg', path: RUTA_LOGO, cid: 'logo-gdc' };
}

const ETIQUETA_TIPO_JUSTIFICACION = {
  justificado: 'Justificación',
  licencia_medica: 'Licencia médica'
};

const ETIQUETA_MOTIVO_JUSTIFICACION = {
  trabajo: 'Trabajo',
  licencia_medica: 'Licencia médica',
  estudio: 'Estudio',
  otro: 'Otros'
};

// datos: { folio, creadoEn, persona, referencia, referenciaOtro, evento, fechaActividad,
//          tipoSolicitado, motivoTipo, condicion, motivo, quienEntrega, adjunto: {path, filename} | null }
// Devuelve false si el correo no está configurado (la carta igual queda guardada).
function enviarCartaJustificacion(datos) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Carta de justificación no enviada, folio:', datos.folio);
    return Promise.resolve(false);
  }

  const p = datos.persona;
  const nombre = [p.nombres, p.apellido_paterno, p.apellido_materno || ''].join(' ').trim();
  const ref = datos.referencia;
  const horaEvento = datos.evento ? String(datos.evento.fecha).substring(11, 16) : '';
  const actividad = datos.evento
    ? `${escaparHtml(datos.evento.nombre)} — ${escaparHtml(formatearFechaTexto(datos.evento.fecha))}${horaEvento && horaEvento !== '00:00' ? `, ${horaEvento} hrs` : ''}`
    : `${escaparHtml(datos.referenciaOtro || 'Otra actividad')} — ${escaparHtml(formatearFechaTexto(datos.fechaActividad))}`;
  const motivoHtml = escaparHtml(datos.motivo).replace(/\r?\n/g, '<br>');

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; color: #222; font-size: 14px; line-height: 1.5;">
      ${membreteCarta(datos.folio, datos.creadoEn)}
      <p style="margin: 0 0 20px;"><strong>Señores<br>Directivos, Caporales.<br><u>Presente</u>.</strong></p>
      <p style="margin: 0; padding-bottom: 6px; border-bottom: 3px solid #222;">
        <strong>Referencia justifica inasistencia a:</strong>
        Ensayo ${casilla(ref === 'ensayo')}
        Misa ${casilla(ref === 'misa')}
        Reunión ${casilla(ref === 'reunion')}
        Presentación ${casilla(ref === 'salida')}
        Otros ${casilla(ref === 'otro')}
      </p>
      <p style="margin: 8px 0 18px; font-size: 13px; color: #555;">
        Actividad: <strong>${actividad}</strong><br>
        Motivo: <strong>${ETIQUETA_MOTIVO_JUSTIFICACION[datos.motivoTipo] || ETIQUETA_TIPO_JUSTIFICACION[datos.tipoSolicitado] || 'Justificación'}</strong>
        ${datos.adjunto ? ' · Se adjunta documento de respaldo' : ''}
      </p>
      <p style="margin: 0 0 8px;">Respetados Srs:</p>
      <p style="margin: 0 0 20px; padding: 10px 12px; border-bottom: 1px solid #222;">${motivoHtml}</p>
      <p style="margin: 0 0 28px;">Sin otro particular se despide atentamente,</p>
      <p style="margin: 0 0 8px;"><strong>Nombre:</strong> ${escaparHtml(nombre)}</p>
      <p style="margin: 0 0 8px;"><strong>Condición:</strong>
        Bailarín ${casilla(datos.condicion === 'bailarin')}
        Socio ${casilla(datos.condicion === 'socio')}
      </p>
      <p style="margin: 0 0 8px;"><strong>Rut:</strong> ${escaparHtml(p.rut)}</p>
      <p style="margin: 0 0 20px;"><strong>Firma:</strong> <em style="color: #555;">${constanciaEnvio(formatearFechaHoraTexto(datos.creadoEn))}</em></p>
      ${datos.quienEntrega ? `
      <p style="margin: 0 0 20px; font-size: 13px;">
        Nombre de quien entrega (no es el titular): <strong>${escaparHtml(datos.quienEntrega)}</strong>
      </p>` : ''}
      <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;">
      <p style="color: #888; font-size: 12px; margin: 0;">
        Recepción Junta de disciplina / Secretaría: revisar y aprobar o rechazar en el panel
        de la directiva → Tablas → Justificaciones (folio ${formatearFolio(datos.folio)}).
        Responder este correo le escribe directamente al integrante${p.email ? '' : ' (no tiene email registrado)'}.
      </p>
    </div>
  `;

  const adjuntos = [adjuntoLogo()];
  if (datos.adjunto) adjuntos.push(datos.adjunto);

  return enviarCorreo({
    destinatario: DESTINO_JUSTIFICACIONES(),
    cc: p.email || null,
    replyTo: p.email || null,
    asunto: `Justificación de inasistencia — Folio ${formatearFolio(datos.folio)} — ${nombre}`,
    cuerpo,
    adjuntos
  }).then(() => true);
}

// datos: { folio, creadoEn, persona, bloqueActual, esNuevo, opcion1, opcion2, celular, email }
function enviarPostulacionBloque(datos) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Postulación a bloque no enviada, folio:', datos.folio);
    return Promise.resolve(false);
  }

  const p = datos.persona;
  const nombre = [p.nombres, p.apellido_paterno, p.apellido_materno || ''].join(' ').trim();
  const bloqueActual = datos.esNuevo
    ? 'Integrante nuevo'
    : escaparHtml(datos.bloqueActual || '—');

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; color: #222; font-size: 14px; line-height: 1.5;">
      ${membreteCarta(datos.folio, datos.creadoEn)}
      <p style="margin: 0 0 20px;"><strong>Señores<br>Caporales.<br><u>Presente</u>.</strong></p>
      <p style="margin: 0 0 16px; padding-bottom: 6px; border-bottom: 3px solid #222;">
        <strong>Referencia Postulación a Bloques Cupos Limitado.</strong>
      </p>
      <p style="margin: 0 0 4px;">Respetados Srs:</p>
      <p style="margin: 0 0 24px; text-indent: 40px;">
        Me dirijo a Ustedes, para comunicar mi postulación como bailarín/a del
        Baile Religioso “Gran Diablada Calameña”.
      </p>
      <p style="margin: 0 0 16px;">Bloque y/o Fila al que pertenezco: <strong>${bloqueActual}</strong></p>
      <p style="margin: 0 0 8px;">Primera opción de postulación: <strong>${escaparHtml(datos.opcion1)}</strong></p>
      <p style="margin: 0 0 28px;">Segunda opción de postulación: <strong>${escaparHtml(datos.opcion2 || '—')}</strong></p>
      <p style="margin: 0 0 8px;"><strong>Nombre:</strong> ${escaparHtml(nombre)}</p>
      <p style="margin: 0 0 8px;"><strong>Rut:</strong> ${escaparHtml(p.rut)}</p>
      <p style="margin: 0 0 8px;"><strong>N° Celular:</strong> ${escaparHtml(datos.celular || '—')}</p>
      <p style="margin: 0 0 20px;"><strong>E-mail:</strong> ${escaparHtml(datos.email || '—')}</p>
      <p style="margin: 0 0 20px; font-size: 13px; color: #555;"><em>${constanciaEnvio(formatearFechaHoraTexto(datos.creadoEn))}</em></p>
      <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;">
      <p style="color: #888; font-size: 12px; margin: 0;">
        Recepción secretaría: queda registrada en el panel de la directiva → Tablas → Justificaciones
        (sección Postulaciones a bloques), folio ${formatearFolio(datos.folio)}.
      </p>
    </div>
  `;

  return enviarCorreo({
    destinatario: DESTINO_CAPORALES(),
    cc: datos.email || null,
    replyTo: datos.email || null,
    asunto: `Postulación a bloques — Folio ${formatearFolio(datos.folio)} — ${nombre}`,
    cuerpo,
    adjuntos: [adjuntoLogo()]
  }).then(() => true);
}

const DESTINO_TESORERIA = () => process.env.EMAIL_TESORERIA || 'tesoreria@gdcayquina.cl';

// datos: { folio, creadoEn, persona, monto, fechaDeposito, concepto, adjunto: {path, filename} }
// Devuelve false si el correo no está configurado (el comprobante igual queda guardado).
function enviarComprobanteDeposito(datos) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Comprobante de depósito no enviado, folio:', datos.folio);
    return Promise.resolve(false);
  }

  const p = datos.persona;
  const nombre = [p.nombres, p.apellido_paterno, p.apellido_materno || ''].join(' ').trim();
  const monto = `$${Number(datos.monto).toLocaleString('es-CL')}`;

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; color: #222; font-size: 14px; line-height: 1.5;">
      ${membreteCarta(datos.folio, datos.creadoEn)}
      <p style="margin: 0 0 20px;"><strong>Señores<br>Tesorería.<br><u>Presente</u>.</strong></p>
      <p style="margin: 0 0 16px;">Envío el comprobante adjunto del siguiente depósito o transferencia:</p>
      <table role="presentation" style="border-collapse: collapse; margin: 0 0 20px;">
        <tr><td style="padding: 4px 16px 4px 0;"><strong>Monto:</strong></td><td>${escaparHtml(monto)}</td></tr>
        <tr><td style="padding: 4px 16px 4px 0;"><strong>Fecha del depósito:</strong></td><td>${escaparHtml(formatearFechaTexto(`${datos.fechaDeposito}T12:00:00`))}</td></tr>
        <tr><td style="padding: 4px 16px 4px 0;"><strong>Concepto:</strong></td><td>${escaparHtml(datos.concepto || '—')}</td></tr>
      </table>
      <p style="margin: 0 0 8px;"><strong>Nombre:</strong> ${escaparHtml(nombre)}</p>
      <p style="margin: 0 0 8px;"><strong>Rut:</strong> ${escaparHtml(p.rut)}</p>
      <p style="margin: 0 0 8px;"><strong>Bloque:</strong> ${escaparHtml(p.bloque || '—')}</p>
      <p style="margin: 0 0 20px;"><strong>Firma:</strong> <em style="color: #555;">${constanciaEnvio(formatearFechaHoraTexto(datos.creadoEn))}</em></p>
      <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;">
      <p style="color: #888; font-size: 12px; margin: 0;">
        Tesorería: verificar el abono en la cartola y registrar el pago en el panel de la directiva
        → Formularios → Pago (el comprobante no registra el pago por sí solo).
        Responder este correo le escribe directamente al integrante${p.email ? '' : ' (no tiene email registrado)'}.
      </p>
    </div>
  `;

  return enviarCorreo({
    destinatario: DESTINO_TESORERIA(),
    cc: p.email || null,
    replyTo: p.email || null,
    asunto: `Comprobante de depósito ${monto} — Folio ${formatearFolio(datos.folio)} — ${nombre}`,
    cuerpo,
    adjuntos: [adjuntoLogo(), datos.adjunto]
  }).then(() => true);
}

// Aviso al socio cuando la directiva aprueba o rechaza su carta.
// manual: la carta llegó fuera del Portal y la directiva la ingresó ya aprobada.
function notificarResolucionJustificacion({ persona, folio, aprobada, estadoAplicado, observacion, actividad, manual }) {
  if (!emailConfigurado() || !persona.email) return Promise.resolve(false);

  const nombre = [persona.nombres, persona.apellido_paterno].join(' ').trim();
  const resultado = aprobada
    ? `<strong style="color: #2e7d32;">APROBADA</strong> (registrada como ${escaparHtml(ETIQUETA_TIPO_JUSTIFICACION[estadoAplicado] || 'justificación')})`
    : '<strong style="color: #c0392b;">RECHAZADA</strong>';

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
      ${manual
        ? `<p>Tu carta de justificación enviada por correo (${escaparHtml(actividad)}) quedó registrada
        con el folio <strong>${formatearFolio(folio)}</strong> y fue ${resultado}.</p>`
        : `<p>Tu carta de justificación folio <strong>${formatearFolio(folio)}</strong>
        (${escaparHtml(actividad)}) fue ${resultado}.</p>`}
      ${observacion ? `<p>Observación de la directiva: <em>${escaparHtml(observacion)}</em></p>` : ''}
      <p>Puedes revisarla en el Portal del Integrante → Documentos.</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">Este es un mensaje automático. No respondas a este correo.</p>
    </div>
  `;

  return enviarCorreo({
    destinatario: persona.email,
    asunto: `Justificación folio ${formatearFolio(folio)}: ${aprobada ? 'aprobada' : 'rechazada'}`,
    cuerpo
  }).then(() => true);
}

// Aviso al integrante cuando la directiva acepta o rechaza su postulación a bloques.
// Usa el email que puso en la carta y, si no, el de su ficha.
function notificarResolucionPostulacion({ postulacion, aprobada, observacion }) {
  const destinatario = postulacion.email || postulacion.email_persona;
  if (!emailConfigurado() || !destinatario) return Promise.resolve(false);

  const nombre = [postulacion.nombres, postulacion.apellido_paterno].join(' ').trim();
  const resultado = aprobada
    ? `<strong style="color: #2e7d32;">ACEPTADA</strong>: desde ahora tu bloque es <strong>${escaparHtml(postulacion.bloque_asignado)}</strong>`
    : '<strong style="color: #c0392b;">RECHAZADA</strong>';

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
      <p>Tu postulación a bloques folio <strong>${formatearFolio(postulacion.id)}</strong> fue ${resultado}.</p>
      ${observacion ? `<p>Observación de la directiva: <em>${escaparHtml(observacion)}</em></p>` : ''}
      <p>Puedes revisarla en el Portal del Integrante → Documentos.</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">Este es un mensaje automático. No respondas a este correo.</p>
    </div>
  `;

  return enviarCorreo({
    destinatario,
    asunto: `Postulación a bloques folio ${formatearFolio(postulacion.id)}: ${aprobada ? 'aceptada' : 'rechazada'}`,
    cuerpo
  }).then(() => true);
}

// =====================================
// SOLICITUDES "SÚMATE A LA PROMESA" (sitio gdcayquina.cl)
// =====================================
const DESTINO_SOLICITUDES_INGRESO = () => process.env.EMAIL_SOLICITUDES_INGRESO
  || 'presidencia@gdcayquina.cl, secretaria@gdcayquina.cl, caporales@gdcayquina.cl';

const URL_APP = () => process.env.FRONTEND_URL || 'https://app.gdcayquina.cl';

const ETIQUETA_CONDICION = { bailarin: 'Bailarín', socio: 'Socio' };
const ETIQUETA_ENTIDAD_BAILE = {
  asociacion: 'Asociación',
  federacion: 'Federación',
  central_caporales: 'Central de Caporales'
};

function sacramentosTexto(s) {
  return [['bautizo', 'Bautizo'], ['comunion', 'Comunión'], ['confirmacion', 'Confirmación']]
    .filter(([campo]) => Number(s[campo]))
    .map(([, etiqueta]) => etiqueta)
    .join(', ') || 'Ninguno';
}

function filaDato(etiqueta, valor) {
  return `<tr><td style="padding: 4px 16px 4px 0; vertical-align: top;"><strong>${etiqueta}:</strong></td><td>${escaparHtml(valor || '—')}</td></tr>`;
}

// s: fila de solicitudes_ingreso; ficha: adjunto PDF de la ficha (null si no se
// pudo generar). Devuelve false si el correo no está configurado (la solicitud
// igual queda guardada y se ve en el panel).
function enviarSolicitudIngreso(s, ficha) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Solicitud de ingreso no enviada, folio:', s.id);
    return Promise.resolve(false);
  }

  const nombre = [s.nombres, s.apellido_paterno, s.apellido_materno || ''].join(' ').trim();
  const fechaNacimiento = formatearFechaTexto(`${String(s.fecha_nacimiento).substring(0, 10)}T12:00:00`);

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; color: #222; font-size: 14px; line-height: 1.5;">
      ${membreteCarta(s.id, s.creado_en)}
      <p style="margin: 0 0 20px;"><strong>Señores<br>Directiva y Caporales.<br><u>Presente</u>.</strong></p>
      <p style="margin: 0 0 16px; padding-bottom: 6px; border-bottom: 3px solid #222;">
        <strong>Referencia: Solicitud de ingreso — Súmate a la promesa.</strong>
      </p>
      <p style="margin: 0 0 16px;">Se recibió una nueva solicitud desde el sitio gdcayquina.cl:</p>
      <table role="presentation" style="border-collapse: collapse; margin: 0 0 20px;">
        ${filaDato('Nombre', nombre)}
        ${filaDato('Rut', s.rut)}
        ${filaDato('Domicilio', [s.direccion, s.ciudad].filter(Boolean).join(', '))}
        ${filaDato('Fecha de nacimiento', fechaNacimiento)}
        ${filaDato('Estado civil', ETIQUETA_ESTADO_CIVIL[s.estado_civil] || s.estado_civil)}
        ${filaDato('Celular', s.telefono)}
        ${filaDato('E-mail', s.email)}
        ${filaDato('Sacramentos', sacramentosTexto(s))}
        ${filaDato('Condición', ETIQUETA_CONDICION[s.condicion])}
        ${s.condicion === 'bailarin' ? filaDato('Bloque/fila de interés', s.comparsa_interes || 'Aún no lo sabe') : ''}
        ${s.baile_anterior ? filaDato('Baile religioso anterior', `${s.baile_anterior} (${ETIQUETA_ENTIDAD_BAILE[s.baile_anterior_entidad] || '—'})`) : ''}
        ${s.mensaje ? filaDato('Mensaje', s.mensaje) : ''}
      </table>
      ${s.nombre_apoderado ? `
      <p style="margin: 0 0 8px;"><strong>Es menor de edad. Apoderado:</strong></p>
      <table role="presentation" style="border-collapse: collapse; margin: 0 0 20px;">
        ${filaDato('Nombre', s.nombre_apoderado)}
        ${filaDato('Rut', s.rut_apoderado)}
        ${filaDato('Celular', s.telefono_apoderado)}
      </table>` : ''}
      <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;">
      <p style="margin: 0 0 16px;">${ficha
        ? 'Se adjunta la <strong>Ficha de actualización de datos</strong> en PDF, firmada por el postulante.'
        : 'La ficha en PDF se puede descargar desde el panel.'}</p>
      <p style="color: #888; font-size: 12px; margin: 0;">
        Revisar y aceptar o rechazar en el panel de la directiva → Tablas → Solicitudes
        (folio ${formatearFolio(s.id)}). Al aceptarla, el postulante queda como integrante
        y completa el resto de sus datos en su primer ingreso al Portal del Integrante.
        Responder este correo le escribe directamente al postulante.
      </p>
    </div>
  `;

  return enviarCorreo({
    destinatario: DESTINO_SOLICITUDES_INGRESO(),
    replyTo: s.email,
    asunto: `Solicitud de ingreso — Folio ${formatearFolio(s.id)} — ${nombre}`,
    cuerpo,
    adjuntos: ficha ? [adjuntoLogo(), ficha] : [adjuntoLogo()]
  }).then(() => true);
}

// Acuse de recibo al postulante con la copia de su ficha en PDF.
function enviarCopiaSolicitudIngreso(s, ficha) {
  if (!emailConfigurado() || !s.email) return Promise.resolve(false);

  const nombre = [s.nombres, s.apellido_paterno].join(' ').trim();
  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
      <p>Recibimos tu solicitud de ingreso folio <strong>${formatearFolio(s.id)}</strong>.
        La directiva la revisará y te avisaremos por este medio.</p>
      ${ficha ? '<p>Te adjuntamos una copia de tu <strong>Ficha de actualización de datos</strong> en PDF.</p>' : ''}
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">Este es un mensaje automático. No respondas a este correo.</p>
    </div>
  `;

  return enviarCorreo({
    destinatario: s.email,
    asunto: `Recibimos tu solicitud de ingreso — Folio ${formatearFolio(s.id)}`,
    cuerpo,
    adjuntos: ficha ? [ficha] : undefined
  }).then(() => true);
}

// Cuota de integración y cuenta para depositarla (correo de bienvenida).
function bloqueCuotaIntegracion() {
  const cuenta = cuentaDeposito;
  const datosCuenta = cuenta.numero
    ? `
        <ul style="margin: 8px 0 0;">
          ${[
            ['Titular', cuenta.titular], ['RUT', cuenta.rut], ['Banco', cuenta.banco],
            ['Tipo de cuenta', cuenta.tipo_cuenta], ['N° de cuenta', cuenta.numero], ['Correo', cuenta.email]
          ].filter(([, v]) => v).map(([k, v]) => `<li><strong>${k}:</strong> ${escaparHtml(v)}</li>`).join('')}
        </ul>
        <p style="margin: 8px 0 0;">En el comentario de la transferencia escribe tu nombre, RUT y "cuota integrante nuevo".
        Después envía el comprobante desde el Portal → Documentos → "Enviar comprobante de depósito".</p>`
    : '<p style="margin: 8px 0 0;">Consulta con tesorería los datos para depositar.</p>';

  return `
      <div style="background: #fff8e1; border-left: 4px solid #f9a825; padding: 12px 16px; margin: 20px 0;">
        <p style="margin: 0;"><strong>Cuota integrante nuevo: $${Number(cuotaIntegracion.monto).toLocaleString('es-CL')}</strong> (pago único)</p>
        <p style="margin: 8px 0 0;">Todo nuevo integrante paga esta cuota una sola vez, además de las cuotas mensuales de la temporada.</p>
        ${datosCuenta}
      </div>`;
}

// Aviso al postulante cuando la directiva acepta o rechaza su solicitud. Si es
// aceptada, le explica cómo entrar por primera vez al Portal del Integrante.
function notificarResolucionSolicitudIngreso({ solicitud, aprobada, observacion }) {
  if (!emailConfigurado() || !solicitud.email) return Promise.resolve(false);

  const nombre = [solicitud.nombres, solicitud.apellido_paterno].join(' ').trim();
  const urlPortal = `${URL_APP()}/socio/login.html`;

  const detalle = aprobada
    ? `
      <p>¡Bienvenido/a a la promesa! Tu solicitud fue <strong style="color: #2e7d32;">aceptada</strong>.</p>
      <p>Para terminar tu inscripción, entra al Portal del Integrante:</p>
      <ul>
        <li><strong>RUT:</strong> tu RUT</li>
        <li><strong>Clave:</strong> tu RUT sin puntos ni guion (ej. 12345678K)</li>
      </ul>
      <p>En ese primer ingreso crearás tu contraseña y completarás los datos que faltan.</p>
      ${bloqueCuotaIntegracion()}
      <p style="margin: 24px 0;">
        <a href="${urlPortal}" style="background: #8b1a1a; color: #fff; padding: 12px 22px; text-decoration: none; border-radius: 4px; display: inline-block;">
          Ir al Portal del Integrante
        </a>
      </p>`
    : `<p>Tu solicitud de ingreso folio <strong>${formatearFolio(solicitud.id)}</strong> no fue aceptada por ahora.</p>`;

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
      ${detalle}
      ${observacion ? `<p>Mensaje de la directiva: <em>${escaparHtml(observacion)}</em></p>` : ''}
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">Este es un mensaje automático. No respondas a este correo.</p>
    </div>
  `;

  return enviarCorreo({
    destinatario: solicitud.email,
    asunto: aprobada
      ? 'Bienvenido/a a la Gran Diablada Calameña'
      : `Solicitud de ingreso folio ${formatearFolio(solicitud.id)}`,
    cuerpo
  }).then(() => true);
}

function formatearFechaHoraTexto(fecha) {
  const d = fecha ? new Date(String(fecha).replace(' ', 'T')) : new Date();
  if (Number.isNaN(d.getTime())) return String(fecha || '');
  return d.toLocaleString('es-CL', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

// =====================================
// CARTA DE PERMISO PARA EL COLEGIO
// =====================================
// Aviso de solicitud nueva: a secretaría con copia a presidencia (las aprueban los
// roles admin y secretaria en el panel).
const DESTINO_CARTAS_PERMISO = () => process.env.EMAIL_SECRETARIA || 'secretaria@gdcayquina.cl';
const COPIA_CARTAS_PERMISO = () => process.env.EMAIL_PRESIDENCIA || 'presidencia@gdcayquina.cl';

function nombreCompletoCarta(c) {
  return [c.nombres, c.apellido_paterno, c.apellido_materno || ''].join(' ').trim();
}

function rangoPermisoTexto(c) {
  const fecha = f => formatearFechaTexto(`${String(f).substring(0, 10)}T12:00:00`);
  return `${fecha(c.fecha_desde)} al ${fecha(c.fecha_hasta)}`;
}

// c: fila de cartaPermisoModel.obtener. Devuelve false si el correo no está
// configurado (la solicitud igual queda guardada y se ve en el panel).
function enviarSolicitudCartaPermiso(c) {
  if (!emailConfigurado()) {
    console.warn('[Email] No configurado. Solicitud de carta de permiso no enviada, folio:', c.id);
    return Promise.resolve(false);
  }

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; color: #222; font-size: 14px; line-height: 1.5;">
      ${membreteCarta(c.id, c.creado_en)}
      <p style="margin: 0 0 16px; padding-bottom: 6px; border-bottom: 3px solid #222;">
        <strong>Referencia: Solicitud de carta de permiso para el colegio (Ayquina).</strong>
      </p>
      <table role="presentation" style="border-collapse: collapse; margin: 0 0 20px;">
        ${filaDato('Alumno', nombreCompletoCarta(c))}
        ${filaDato('Rut', c.rut)}
        ${filaDato('Colegio', c.colegio)}
        ${filaDato('Director/a', c.director)}
        ${filaDato('Curso', c.curso)}
        ${filaDato('Permiso', rangoPermisoTexto(c))}
      </table>
      <p style="color: #888; font-size: 12px; margin: 0;">
        Aprobar o rechazar en el panel de la directiva → Tablas → Cartas colegio (folio ${formatearFolio(c.id)}).
        Al aprobarla, la carta firmada le llega en PDF al correo del integrante${c.email ? '' : ' (no tiene email registrado)'}.
      </p>
    </div>
  `;

  return enviarCorreo({
    destinatario: DESTINO_CARTAS_PERMISO(),
    cc: COPIA_CARTAS_PERMISO(),
    replyTo: c.email || null,
    asunto: `Carta de permiso colegio — Folio ${formatearFolio(c.id)} — ${nombreCompletoCarta(c)}`,
    cuerpo,
    adjuntos: [adjuntoLogo()]
  }).then(() => true);
}

// Carta aprobada: va el PDF firmado adjunto. Rechazada: el motivo.
function notificarResolucionCartaPermiso({ carta, aprobada, pdf }) {
  if (!emailConfigurado() || !carta.email) return Promise.resolve(false);

  const nombre = [carta.nombres, carta.apellido_paterno].join(' ').trim();
  const resultado = aprobada
    ? '<strong style="color: #2e7d32;">APROBADA</strong>. Te adjuntamos la carta firmada en PDF para que la presentes en el colegio'
    : '<strong style="color: #c0392b;">RECHAZADA</strong>';

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #333;">Gran Diablada Calameña</h2>
      <p>Hola <strong>${escaparHtml(nombre)}</strong>,</p>
      <p>Tu solicitud de carta de permiso para el colegio folio <strong>${formatearFolio(carta.id)}</strong>
        (${escaparHtml(carta.colegio)}, ${escaparHtml(rangoPermisoTexto(carta))}) fue ${resultado}.</p>
      ${carta.observacion_directiva ? `<p>Observación de la directiva: <em>${escaparHtml(carta.observacion_directiva)}</em></p>` : ''}
      <p>También puedes ${aprobada ? 'descargarla' : 'revisarla'} en el Portal del Integrante → Documentos.</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">Este es un mensaje automático. No respondas a este correo.</p>
    </div>
  `;

  return enviarCorreo({
    destinatario: carta.email,
    asunto: `Carta de permiso folio ${formatearFolio(carta.id)}: ${aprobada ? 'aprobada' : 'rechazada'}`,
    cuerpo,
    adjuntos: aprobada && pdf
      ? [{ filename: `Carta_permiso_${formatearFolio(carta.id)}.pdf`, content: pdf, contentType: 'application/pdf' }]
      : undefined
  }).then(() => true);
}

// =====================================
// SALUDO DE CUMPLEAÑOS
// =====================================
// El correo sale desde presidencia@ de verdad: se autentica con el buzón presidencia@
// (su propia clave en EMAIL_PRESIDENCIA_PASS), porque el SMTP de Hostinger rechaza
// enviar "como" una dirección que no sea la cuenta autenticada. Copia a secretaría y
// tesorería: reciben un correo por cada cumpleañero del día.
const DIRECCION_PRESIDENCIA = () => process.env.EMAIL_PRESIDENCIA || 'presidencia@gdcayquina.cl';

const COPIA_CUMPLEANOS = () =>
  [process.env.EMAIL_SECRETARIA || 'secretaria@gdcayquina.cl',
   process.env.EMAIL_TESORERIA || 'tesoreria@gdcayquina.cl'].join(', ');

// persona: { nombres, apellido_paterno, email }. Devuelve false si el correo no está
// configurado, falta la clave de presidencia@, o la persona no tiene email.
function enviarSaludoCumpleanos(persona) {
  if (!emailConfigurado() || !persona.email) return Promise.resolve(false);

  const clavePresidencia = process.env.EMAIL_PRESIDENCIA_PASS;
  if (!clavePresidencia) {
    console.warn('[Cumpleaños] Falta EMAIL_PRESIDENCIA_PASS: no se envía desde presidencia@');
    return Promise.resolve(false);
  }

  const primerNombre = String(persona.nombres || '').trim().split(/\s+/)[0] || 'integrante';

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #222; font-size: 15px; line-height: 1.6;">
      <table role="presentation" width="100%" style="border-collapse: collapse; margin-bottom: 12px;">
        <tr>
          <td style="width: 90px; vertical-align: middle;">
            <img src="cid:logo-gdc" alt="GDC" width="72" style="display: block; border-radius: 50%;">
          </td>
          <td style="vertical-align: middle; font-size: 26px;">🎂 🌷</td>
        </tr>
      </table>
      <p style="font-size: 20px; font-weight: bold; color: #2b1608; margin: 0 0 12px;">
        🎂 ¡Feliz cumpleaños, ${escaparHtml(primerNombre)} 🌷
      </p>
      <p>En este día tan especial, quienes formamos parte de la <strong>Directiva de la Gran Diablada
        Calameña</strong> queremos hacerte llegar nuestros más sinceros deseos de felicidad, salud y
        muchas bendiciones.</p>
      <p>Que la <strong>Virgen de Ayquina</strong> te acompañe y guíe siempre tu camino, llenando tu vida
        de alegrías y lindos momentos. Gracias por ser parte de esta gran familia y por compartir con
        nosotros la fe y la hermosa promesa a nuestra madre de Ayquina.</p>
      <p>Esperamos que disfrutes mucho tu día, rodeado del cariño de tu familia y de quienes te quieren.</p>
      <p style="margin-top: 20px;">Con mucho cariño,<br><strong>Directiva</strong><br>Gran Diablada Calameña</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
      <p style="color: #888; font-size: 12px;">Saludo enviado automáticamente por la agrupación.</p>
    </div>
  `;

  return enviarCorreo({
    remitente: `"Directiva Gran Diablada Calameña" <${DIRECCION_PRESIDENCIA()}>`,
    auth: { user: DIRECCION_PRESIDENCIA(), pass: clavePresidencia },
    destinatario: persona.email,
    cc: COPIA_CUMPLEANOS(),
    asunto: `¡Feliz cumpleaños, ${primerNombre}! 🎂`,
    cuerpo,
    adjuntos: [adjuntoLogo()]
  }).then(() => true);
}

// =====================================
// AVISO DIARIO: ACTIVAR EL PERFIL DEL PORTAL
// =====================================
// A los integrantes activos que aún no crean su contraseña del Portal (pedido de la
// directiva, dic-2026). Sale desde secretaria@ de verdad (su clave en
// EMAIL_SECRETARIA_PASS, igual que el cumpleaños con presidencia@) y por la fila
// masiva, para no superar el límite por minuto de Hostinger.
const DIRECCION_SECRETARIA = () => process.env.EMAIL_SECRETARIA || 'secretaria@gdcayquina.cl';

function avisoActivacionDisponible() {
  return emailConfigurado() && Boolean(process.env.EMAIL_SECRETARIA_PASS);
}

// persona: { nombres, apellido_paterno, email }. Lanza el error del SMTP si falla.
function enviarAvisoActivacionPortal(persona) {
  if (!avisoActivacionDisponible() || !persona.email) return Promise.resolve(false);

  const primerNombre = String(persona.nombres || '').trim().split(/\s+/)[0] || 'integrante';
  const urlPortal = `${URL_APP()}/socio/login.html`;
  const secretaria = DIRECCION_SECRETARIA();
  const paso = (n, texto) => `
    <tr>
      <td style="vertical-align: top; width: 34px; padding: 6px 0;">
        <span style="display: inline-block; width: 24px; height: 24px; line-height: 24px; text-align: center; border-radius: 50%; background: #8b1a1a; color: #fff; font-weight: bold; font-size: 13px;">${n}</span>
      </td>
      <td style="padding: 6px 0;">${texto}</td>
    </tr>`;

  const cuerpo = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #222; font-size: 15px; line-height: 1.6;">
      <img src="cid:logo-gdc" alt="GDC" width="72" style="display: block; border-radius: 50%; margin-bottom: 12px;">
      <p>Hola ${escaparHtml(primerNombre)}:</p>
      <p>Según nuestros registros, <strong>aún no has activado tu perfil</strong> en el Portal del Integrante de la
        Gran Diablada Calameña. Activarlo es <strong>obligatorio</strong> para todos los integrantes: ahí se informan
        tus cuotas, asistencia, puntaje, justificaciones y documentos.</p>
      <p style="margin-bottom: 4px;"><strong>Cómo activarlo</strong> (unos 5 minutos, desde el celular, sin instalar nada):</p>
      <table role="presentation" style="border-collapse: collapse; margin-bottom: 12px;">
        ${paso(1, `Entra a <a href="${urlPortal}">${escaparHtml(urlPortal.replace(/^https?:\/\//, ''))}</a> y revisa que esté marcada la pestaña «Integrante».`)}
        ${paso(2, 'En usuario escribe tu <strong>RUT con guion</strong>. Ejemplo: 12345678-9.')}
        ${paso(3, 'En clave escribe tu <strong>RUT sin puntos ni guion</strong>. Ejemplo: 12345678K (si termina en K, escríbela al final).')}
        ${paso(4, '<strong>Crea tu contraseña personal</strong>: al menos 8 caracteres, una mayúscula, una minúscula, un número y un símbolo, y que no contenga tu RUT. Toca «Guardar contraseña».')}
        ${paso(5, '<strong>Revisa y actualiza tus datos</strong> (celular, email, dirección) y guarda. ¡Listo!')}
      </table>
      <p style="margin: 20px 0;">
        <a href="${urlPortal}" style="background: #8b1a1a; color: #fff; padding: 12px 22px; text-decoration: none; border-radius: 4px; display: inline-block;">
          Activar mi perfil
        </a>
      </p>
      <p style="background: #fff4e5; border-left: 4px solid #e65100; padding: 10px 14px;">
        <strong>Importante:</strong> no activar tu perfil es un incumplimiento de tus deberes como integrante y
        <strong>te expone a sanciones disciplinarias</strong> según los Estatutos de la agrupación.
      </p>
      <p>Si tienes problemas (por ejemplo, tu clave quedó bloqueada o tu RUT no es reconocido), escribe a
        <a href="mailto:${escaparHtml(secretaria)}">${escaparHtml(secretaria)}</a>.</p>
      <p>Este aviso se enviará todos los días hasta que actives tu perfil.</p>
      <p style="margin-top: 20px;"><strong>Directiva</strong><br>Gran Diablada Calameña</p>
    </div>
  `;

  return enviarCorreo({
    remitente: `"Secretaría Gran Diablada Calameña" <${secretaria}>`,
    auth: { user: secretaria, pass: process.env.EMAIL_SECRETARIA_PASS },
    masivo: true,
    destinatario: persona.email,
    asunto: 'Activa tu perfil en el Portal del Integrante – Gran Diablada Calameña',
    cuerpo,
    adjuntos: [adjuntoLogo()]
  }).then(() => true);
}

module.exports = {
  avisoActivacionDisponible,
  enviarAvisoActivacionPortal,
  notificarAusentesEvento,
  esBloqueoSmtp,
  enviarSaludoCumpleanos,
  enviarEnlaceRecuperacion,
  enviarCartaJustificacion,
  enviarPostulacionBloque,
  enviarComprobanteDeposito,
  notificarResolucionJustificacion,
  notificarResolucionPostulacion,
  enviarSolicitudIngreso,
  enviarCopiaSolicitudIngreso,
  notificarResolucionSolicitudIngreso,
  enviarSolicitudCartaPermiso,
  notificarResolucionCartaPermiso,
  formatearFolio
};
