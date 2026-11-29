// Portal del Integrante → Documentos: cartas de justificación de inasistencia y de
// postulación a bloques con el mismo formato que las cartas en papel de la
// agrupación. Nombre, RUT, celular y email se autocompletan (el servidor los toma
// de la BD, no del formulario); la vista previa muestra la carta tal como llega
// por correo a la directiva/caporales. También muestra la cuenta para depositar,
// envía comprobantes de depósito a tesorería, pide la carta de permiso para el
// colegio (Ayquina) y abre los Estatutos en PDF.

let datosDocumentos = null;

// Categorías de actividad de la agrupación ('salida' es el valor histórico de Presentación).
const ETIQUETA_REFERENCIA = {
  ensayo: 'Ensayo',
  misa: 'Misa',
  reunion: 'Reunión',
  salida: 'Presentación',
  otro: 'Otros'
};

const ETIQUETA_TIPO_JUST = {
  justificado: 'Justificación',
  licencia_medica: 'Licencia médica'
};

const ETIQUETA_MOTIVO_JUST = {
  trabajo: 'Trabajo',
  licencia_medica: 'Licencia médica',
  estudio: 'Estudio',
  otro: 'Otros'
};

// Cartas anteriores al motivo (oct-2026) solo tienen tipo_solicitado.
function etiquetaMotivoJust(j) {
  return ETIQUETA_MOTIVO_JUST[j.motivo_tipo] || ETIQUETA_TIPO_JUST[j.tipo_solicitado] || 'Justificación';
}

function cargarDocumentos() {
  return fetch(`${API_URL}/socio-auth/documentos`, { headers: getAuthHeadersSocio() })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.mensaje || 'No se pudieron cargar los documentos');
      return data;
    })
    .then(data => {
      datosDocumentos = data;
      document.getElementById('txt_minutos_cierre').textContent = data.minutos_cierre;
      renderizarHistorialDocumentos();
      renderizarAvisoIntegracion();
      prepararFormularioJustificacion();
      prepararFormularioPostulacion();
      prepararFormularioCartaPermiso();
    })
    .catch(err => {
      console.error('Error cargando documentos:', err);
      document.getElementById('docs_historial').innerHTML =
        `<p class="text-danger small mb-0">${escaparHtml(err.message)}</p>`;
    });
}

// =====================================
// NAVEGACIÓN INTERNA (menú ↔ formularios)
// =====================================
function mostrarVistaDocumentos(id) {
  ['docs_menu', 'docs_form_justificacion', 'docs_form_postulacion', 'docs_cuenta', 'docs_form_comprobante', 'docs_form_carta_permiso'].forEach(v => {
    document.getElementById(v).classList.toggle('d-none', v !== id);
  });
  window.scrollTo(0, 0);
}

function volverMenuDocumentos() {
  mostrarVistaDocumentos('docs_menu');
}

function abrirFormularioJustificacion() {
  if (!datosDocumentos) return;
  document.getElementById('docs_respuesta').innerHTML = '';
  document.getElementById('just_respuesta').innerHTML = '';
  mostrarVistaDocumentos('docs_form_justificacion');
  actualizarPreviewJustificacion();
}

function abrirFormularioPostulacion() {
  if (!datosDocumentos) return;
  document.getElementById('docs_respuesta').innerHTML = '';
  document.getElementById('post_respuesta').innerHTML = '';
  mostrarVistaDocumentos('docs_form_postulacion');
  actualizarPreviewPostulacion();
}

function alertaDocumentos(tipo, mensaje) {
  const icono = tipo === 'success' ? 'check-circle-fill' : 'exclamation-triangle-fill';
  return `
    <div class="alert alert-${tipo} mt-2">
      <i class="bi bi-${icono}"></i> ${escaparHtml(mensaje)}
    </div>
  `;
}

// =====================================
// HISTORIAL
// =====================================
function badgeEstadoCarta(estado) {
  const mapa = {
    pendiente: ['bg-warning text-dark', 'En revisión'],
    aprobada: ['bg-success', 'Aprobada'],
    rechazada: ['bg-danger', 'Rechazada']
  };
  const [clase, texto] = mapa[estado] || ['bg-secondary', estado];
  return `<span class="badge ${clase}">${texto}</span>`;
}

function folioTexto(id) {
  return String(id).padStart(5, '0');
}

function renderizarHistorialDocumentos() {
  const contenedor = document.getElementById('docs_historial');
  const items = [
    ...datosDocumentos.justificaciones.map(j => ({ tipo: 'j', fecha: j.creado_en, dato: j })),
    ...datosDocumentos.postulaciones.map(p => ({ tipo: 'p', fecha: p.creado_en, dato: p })),
    ...(datosDocumentos.comprobantes || []).map(c => ({ tipo: 'c', fecha: c.creado_en, dato: c })),
    ...(datosDocumentos.cartas_permiso || []).map(c => ({ tipo: 'cp', fecha: c.creado_en, dato: c }))
  ].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));

  if (!items.length) {
    contenedor.innerHTML = '<p class="text-muted small mb-0">Todavía no has enviado cartas ni comprobantes.</p>';
    return;
  }

  contenedor.innerHTML = items.map(({ tipo, dato }) => {
    if (tipo === 'cp') {
      return `
        <div class="item socio-doc-item">
          <div>
            <div><strong>Carta de permiso colegio</strong> · Folio ${folioTexto(dato.id)}</div>
            <small class="text-muted">${escaparHtml(dato.colegio)} · ${formatearFecha(dato.fecha_desde)} al ${formatearFecha(dato.fecha_hasta)}</small>
            ${dato.observacion_directiva ? `<small class="d-block fst-italic">Directiva: ${escaparHtml(dato.observacion_directiva)}</small>` : ''}
            ${dato.estado === 'aprobada' ? `
            <button type="button" class="btn btn-link btn-sm px-0" onclick="descargarCartaPermiso(${Number(dato.id)}, this)">
              <i class="bi bi-file-earmark-pdf"></i> Descargar PDF
            </button>` : ''}
          </div>
          ${badgeEstadoCarta(dato.estado)}
        </div>
      `;
    }
    if (tipo === 'c') {
      return `
        <div class="item socio-doc-item">
          <div>
            <div><strong>Comprobante de depósito</strong> · Folio ${folioTexto(dato.id)}</div>
            <small class="text-muted">
              ${formatearMonto(dato.monto)} · depositado ${formatearFecha(dato.fecha_deposito)}${dato.concepto ? ` · ${escaparHtml(dato.concepto)}` : ''}
            </small>
          </div>
          ${dato.pago_id
            ? '<span class="badge bg-success">Pago registrado</span>'
            : dato.email_enviado
            ? '<span class="badge bg-secondary">Enviado a tesorería</span>'
            : '<span class="badge bg-warning text-dark">Correo no enviado</span>'}
        </div>
      `;
    }

    if (tipo === 'p') {
      return `
        <div class="item socio-doc-item">
          <div>
            <div><strong>Postulación a bloques</strong> · Folio ${folioTexto(dato.id)}</div>
            <small class="text-muted">
              ${escaparHtml(dato.opcion_1)}${dato.opcion_2 ? ` / ${escaparHtml(dato.opcion_2)}` : ''}
              · enviada ${formatearFecha(dato.creado_en)}
            </small>
            ${dato.observacion_directiva ? `<small class="d-block fst-italic">Directiva: ${escaparHtml(dato.observacion_directiva)}</small>` : ''}
          </div>
          ${dato.estado === 'aprobada'
            ? `<span class="badge bg-success">Aceptada · ${escaparHtml(dato.bloque_asignado || '')}</span>`
            : badgeEstadoCarta(dato.estado || 'pendiente')}
        </div>
      `;
    }

    const actividad = dato.evento
      ? `${escaparHtml(dato.evento)} (${formatearFecha(dato.fecha_evento)})`
      : `${escaparHtml(dato.referencia_otro || ETIQUETA_REFERENCIA[dato.referencia])} (${formatearFecha(dato.fecha_actividad)})`;

    return `
      <div class="item socio-doc-item">
        <div>
          <div><strong>Justificación · ${etiquetaMotivoJust(dato)}</strong> · Folio ${folioTexto(dato.id)}</div>
          <small class="text-muted">${actividad}</small>
          ${dato.observacion_directiva ? `<small class="d-block fst-italic">Directiva: ${escaparHtml(dato.observacion_directiva)}</small>` : ''}
        </div>
        ${badgeEstadoCarta(dato.estado)}
      </div>
    `;
  }).join('');
}

// =====================================
// CARTA DE JUSTIFICACIÓN
// =====================================
function hoyIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fechaLargaHoy() {
  return new Date().toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' });
}

let formularioJustificacionListo = false;

function prepararFormularioJustificacion() {
  const select = document.getElementById('just_evento');
  const eventos = datosDocumentos.eventos;

  select.innerHTML = `
    <option value="">Selecciona una actividad...</option>
    ${eventos.length ? `<optgroup label="Próximas actividades">
      ${eventos.map(e => `
        <option value="${e.id}">
          ${ETIQUETA_REFERENCIA[e.referencia]} · ${formatearFechaHora(e.fecha)} · ${escaparHtml(e.nombre)}
        </option>`).join('')}
    </optgroup>` : ''}
    <option value="otro">Otra actividad (no está en la lista)</option>
  `;

  document.getElementById('just_sin_eventos').classList.toggle('d-none', eventos.length > 0);
  document.getElementById('just_fecha').min = hoyIso();

  if (formularioJustificacionListo) return;
  formularioJustificacionListo = true;

  select.addEventListener('change', () => {
    document.getElementById('just_otro_campos').classList.toggle('d-none', select.value !== 'otro');
  });

  const form = document.getElementById('form_justificacion');
  form.addEventListener('input', actualizarPreviewJustificacion);
  form.addEventListener('change', actualizarPreviewJustificacion);
}

function valorRadio(nombre) {
  return document.querySelector(`input[name="${nombre}"]:checked`)?.value || '';
}

function leerFormularioJustificacion() {
  const seleccion = document.getElementById('just_evento').value;
  const evento = datosDocumentos.eventos.find(e => String(e.id) === seleccion) || null;
  const esOtra = seleccion === 'otro';

  return {
    seleccion,
    evento,
    esOtra,
    referencia: evento ? evento.referencia : (esOtra ? valorRadio('just_referencia') : ''),
    referenciaOtro: document.getElementById('just_referencia_otro').value.trim(),
    fecha: document.getElementById('just_fecha').value,
    motivoTipo: valorRadio('just_motivo_tipo'),
    condicion: valorRadio('just_condicion'),
    motivo: document.getElementById('just_motivo').value.trim(),
    quienEntrega: document.getElementById('just_quien_entrega').value.trim(),
    archivo: document.getElementById('just_adjunto').files[0] || null
  };
}

function casillaCarta(marcada) {
  return `<span class="carta-casilla">(${marcada ? '<strong>X</strong>' : '&nbsp;&nbsp;'})</span>`;
}

function membreteCarta(destinatarios) {
  return `
    <div class="carta-membrete">
      <img src="../img/logo-calamena.jpeg" alt="GDC">
      <div>BAILE RELIGIOSO<br>“GRAN DIABLADA CALAMEÑA”</div>
    </div>
    <p class="carta-derecha"><strong>Folio Nº</strong> <span class="text-muted">(se asigna al enviar)</span></p>
    <p class="carta-derecha"><strong>Calama,</strong> ${fechaLargaHoy()}</p>
    <p class="carta-destinatarios"><strong>Señores<br>${destinatarios}<br><u>Presente</u>.</strong></p>
  `;
}

function nombreCompletoSocio() {
  const p = datosDocumentos.persona;
  return `${p.nombres} ${p.apellido_paterno} ${p.apellido_materno || ''}`.trim();
}

function textoOVacio(valor, vacio) {
  return valor
    ? escaparHtml(valor).replace(/\n/g, '<br>')
    : `<span class="carta-vacio">${vacio}</span>`;
}

function actualizarPreviewJustificacion() {
  if (!datosDocumentos) return;
  const f = leerFormularioJustificacion();
  const p = datosDocumentos.persona;

  let actividad = '<span class="carta-vacio">(elige la actividad)</span>';
  if (f.evento) {
    actividad = `${escaparHtml(f.evento.nombre)} — ${formatearFechaHora(f.evento.fecha)}`;
  } else if (f.esOtra) {
    actividad = `${textoOVacio(f.referenciaOtro, '(nombre de la actividad)')} — ${f.fecha ? formatearFecha(f.fecha) : '<span class="carta-vacio">(fecha)</span>'}`;
  }

  document.getElementById('just_adjunto_ayuda').textContent = f.motivoTipo === 'licencia_medica'
    ? 'Adjunta la licencia médica (foto o PDF, máximo 5 MB).'
    : 'Foto o PDF, máximo 5 MB.';

  document.getElementById('preview_justificacion').innerHTML = `
    ${membreteCarta('Directivos, Caporales.')}
    <p class="carta-referencia">
      <strong>Referencia justifica inasistencia a:</strong>
      Ensayo ${casillaCarta(f.referencia === 'ensayo')}
      Misa ${casillaCarta(f.referencia === 'misa')}
      Reunión ${casillaCarta(f.referencia === 'reunion')}
      Presentación ${casillaCarta(f.referencia === 'salida')}
      Otros ${casillaCarta(f.referencia === 'otro')}
    </p>
    <p class="carta-nota">
      Actividad: <strong>${actividad}</strong><br>
      Motivo: <strong>${ETIQUETA_MOTIVO_JUST[f.motivoTipo] || '—'}</strong>${f.archivo ? ' · Se adjunta documento de respaldo' : ''}
    </p>
    <p class="mb-1">Respetados Srs:</p>
    <p class="carta-cuerpo">${textoOVacio(f.motivo, '(aquí va el motivo que escribas)')}</p>
    <p>Sin otro particular se despide atentamente,</p>
    <p class="mb-1"><strong>Nombre:</strong> ${escaparHtml(nombreCompletoSocio())}</p>
    <p class="mb-1"><strong>Condición:</strong>
      Bailarín ${casillaCarta(f.condicion === 'bailarin')}
      Socio ${casillaCarta(f.condicion === 'socio')}
    </p>
    <p class="mb-1"><strong>Rut:</strong> ${escaparHtml(p.rut)}</p>
    <p class="mb-1"><strong>Firma:</strong> <em class="text-muted">envío electrónico con tu sesión del portal</em></p>
    ${f.quienEntrega ? `<p class="mb-0 small">Nombre de quien entrega (no es el titular): <strong>${escaparHtml(f.quienEntrega)}</strong></p>` : ''}
  `;
}

function validarJustificacion(f) {
  if (!f.seleccion) return 'Elige la actividad a la que no podrás asistir';
  if (f.esOtra) {
    if (!f.referencia) return 'Indica el tipo de actividad (ensayo, misa, reunión, presentación u otros)';
    if (!f.referenciaOtro) return 'Indica el nombre de la actividad';
    if (!f.fecha) return 'Indica la fecha de la actividad';
    if (f.fecha < hoyIso()) return 'La fecha debe ser hoy o posterior (Art. 8.7: solo hasta el cierre de asistencia)';
  }
  if (!f.motivoTipo) return 'Indica el motivo: trabajo, licencia médica, estudio u otros';
  if (!f.condicion) return 'Indica tu condición (bailarín o socio)';
  if (f.motivo.length < 10) return 'Explica el motivo de tu inasistencia (mínimo 10 caracteres)';
  if (f.archivo && f.archivo.size > 5 * 1024 * 1024) return 'El archivo supera los 5 MB';
  return null;
}

function enviarJustificacion() {
  const respuesta = document.getElementById('just_respuesta');
  const f = leerFormularioJustificacion();
  const error = validarJustificacion(f);

  if (error) {
    respuesta.innerHTML = alertaDocumentos('warning', error);
    return;
  }

  const boton = document.getElementById('btn_enviar_justificacion');
  boton.disabled = true;
  respuesta.innerHTML = '';

  archivoParaEnviar('just_adjunto')
    .then(archivo => {
      const datos = new FormData();
      if (f.evento) {
        datos.append('evento_id', f.evento.id);
      } else {
        datos.append('referencia', f.referencia);
        datos.append('referencia_otro', f.referenciaOtro);
        datos.append('fecha_actividad', f.fecha);
      }
      datos.append('motivo_tipo', f.motivoTipo);
      datos.append('condicion', f.condicion);
      datos.append('motivo', f.motivo);
      if (f.quienEntrega) datos.append('quien_entrega', f.quienEntrega);
      if (archivo) datos.append('adjunto', archivo);

      // Sin Content-Type: el navegador arma el multipart con su boundary.
      return fetch(`${API_URL}/socio-auth/documentos/justificaciones`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getSocioToken()}` },
        body: datos
      });
    })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.mensaje || 'No se pudo enviar la carta');
      return data;
    })
    .then(data => {
      document.getElementById('form_justificacion').reset();
      delete archivosEnMemoria.just_adjunto;
      document.getElementById('just_otro_campos').classList.add('d-none');
      volverMenuDocumentos();
      document.getElementById('docs_respuesta').innerHTML =
        alertaDocumentos(data.correoEnviado ? 'success' : 'warning', data.mensaje);
      cargarDocumentos();
    })
    .catch(err => {
      respuesta.innerHTML = alertaDocumentos('danger', mensajeErrorEnvio(err, 'No se pudo enviar la carta'));
      // La actividad pudo cerrarse mientras escribía: refresca la lista.
      cargarDocumentos();
    })
    .finally(() => { boton.disabled = false; });
}

// =====================================
// POSTULACIÓN A BLOQUES
// =====================================
let formularioPostulacionListo = false;

function prepararFormularioPostulacion() {
  const p = datosDocumentos.persona;
  document.getElementById('post_bloque_actual').textContent = p.bloque || 'Sin bloque asignado';
  document.getElementById('lista_bloques').innerHTML = datosDocumentos.bloques
    .map(b => `<option value="${escaparHtml(b)}"></option>`)
    .join('');

  if (formularioPostulacionListo) return;
  formularioPostulacionListo = true;

  const form = document.getElementById('form_postulacion');
  form.addEventListener('input', actualizarPreviewPostulacion);
  form.addEventListener('change', actualizarPreviewPostulacion);
}

function leerFormularioPostulacion() {
  return {
    esNuevo: document.getElementById('post_es_nuevo').checked,
    opcion1: document.getElementById('post_opcion_1').value.trim(),
    opcion2: document.getElementById('post_opcion_2').value.trim()
  };
}

function actualizarPreviewPostulacion() {
  if (!datosDocumentos) return;
  const f = leerFormularioPostulacion();
  const p = datosDocumentos.persona;
  const bloqueActual = f.esNuevo ? 'Integrante nuevo' : (p.bloque || '—');

  document.getElementById('preview_postulacion').innerHTML = `
    ${membreteCarta('Caporales.')}
    <p class="carta-referencia"><strong>Referencia Postulación a Bloques Cupos Limitado.</strong></p>
    <p class="mb-1">Respetados Srs:</p>
    <p class="carta-sangria">
      Me dirijo a Ustedes, para comunicar mi postulación como bailarín/a del
      Baile Religioso “Gran Diablada Calameña”.
    </p>
    <p>Bloque y/o Fila al que pertenezco: <strong>${escaparHtml(bloqueActual)}</strong></p>
    <p class="mb-1">Primera opción de postulación: <strong>${textoOVacio(f.opcion1, '(primera opción)')}</strong></p>
    <p>Segunda opción de postulación: <strong>${f.opcion2 ? escaparHtml(f.opcion2) : '—'}</strong></p>
    <p class="mb-1"><strong>Nombre:</strong> ${escaparHtml(nombreCompletoSocio())}</p>
    <p class="mb-1"><strong>Rut:</strong> ${escaparHtml(p.rut)}</p>
    <p class="mb-1"><strong>N° Celular:</strong> ${textoOVacio(p.telefono, 'sin celular registrado')}</p>
    <p class="mb-0"><strong>E-mail:</strong> ${textoOVacio(p.email, 'sin email registrado')}</p>
  `;
}

function enviarPostulacion() {
  const respuesta = document.getElementById('post_respuesta');
  const f = leerFormularioPostulacion();

  if (!f.opcion1) {
    respuesta.innerHTML = alertaDocumentos('warning', 'Indica tu primera opción de postulación');
    return;
  }
  if (f.opcion2 && f.opcion2.toLowerCase() === f.opcion1.toLowerCase()) {
    respuesta.innerHTML = alertaDocumentos('warning', 'La segunda opción debe ser distinta de la primera');
    return;
  }

  const boton = document.getElementById('btn_enviar_postulacion');
  boton.disabled = true;
  respuesta.innerHTML = '';

  fetch(`${API_URL}/socio-auth/documentos/postulaciones`, {
    method: 'POST',
    headers: getAuthHeadersSocio(),
    body: JSON.stringify({
      es_nuevo: f.esNuevo,
      opcion_1: f.opcion1,
      opcion_2: f.opcion2 || null
    })
  })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.mensaje || 'No se pudo enviar la postulación');
      return data;
    })
    .then(data => {
      document.getElementById('form_postulacion').reset();
      volverMenuDocumentos();
      document.getElementById('docs_respuesta').innerHTML =
        alertaDocumentos(data.correoEnviado ? 'success' : 'warning', data.mensaje);
      cargarDocumentos();
    })
    .catch(err => {
      respuesta.innerHTML = alertaDocumentos('danger', err.message);
    })
    .finally(() => { boton.disabled = false; });
}

// =====================================
// DATOS PARA DEPOSITAR
// =====================================
const CAMPOS_CUENTA = [
  ['titular', 'Titular'],
  ['rut', 'RUT'],
  ['banco', 'Banco'],
  ['tipo_cuenta', 'Tipo de cuenta'],
  ['numero', 'N° de cuenta'],
  ['email', 'Correo']
];

function abrirDatosCuenta() {
  if (!datosDocumentos) return;
  document.getElementById('docs_respuesta').innerHTML = '';
  document.getElementById('cuenta_respuesta').innerHTML = '';
  const cuenta = datosDocumentos.cuenta_deposito || {};
  const contenedor = document.getElementById('cuenta_datos');

  if (!cuenta.numero) {
    contenedor.innerHTML = '<p class="text-muted small mb-0">Tesorería aún no publica los datos de la cuenta. Consulta directamente con tesorería.</p>';
  } else {
    const filas = CAMPOS_CUENTA.filter(([clave]) => cuenta[clave]);
    contenedor.innerHTML = filas.map(([clave, etiqueta]) => `
      <div class="item align-items-center">
        <div>
          <small class="text-muted d-block">${etiqueta}</small>
          <strong>${escaparHtml(cuenta[clave])}</strong>
        </div>
        <button type="button" class="btn btn-sm btn-outline-secondary" onclick="copiarDatoCuenta('${clave}')" aria-label="Copiar ${etiqueta}">
          <i class="bi bi-copy"></i>
        </button>
      </div>
    `).join('') + `
      <button type="button" class="btn btn-sm btn-outline-secondary w-100 mt-2" onclick="copiarDatoCuenta()">
        <i class="bi bi-clipboard me-1"></i>Copiar todos los datos
      </button>
      ${cuenta.nota ? `<p class="text-muted small mt-2 mb-0">${escaparHtml(cuenta.nota)}</p>` : ''}
    `;
  }
  mostrarVistaDocumentos('docs_cuenta');
}

// Cuota de integración: solo llega para quienes ingresaron por solicitud y
// aún no tienen el pago registrado por tesorería.
function renderizarAvisoIntegracion() {
  const cuota = datosDocumentos.cuota_integracion;
  const html = cuota ? `
    <div class="alert alert-warning small mb-3">
      <i class="bi bi-info-circle-fill me-1"></i>
      <strong>Cuota de integración: ${formatearMonto(cuota.monto)}</strong> (pago único).
      Todo nuevo integrante la paga una sola vez, además de las cuotas mensuales de la temporada.
      Deposítala en la cuenta de la agrupación (en el comentario escribe
      "cuota de integración") y envía el comprobante a tesorería.
    </div>` : '';
  document.getElementById('docs_aviso_integracion').innerHTML = html;
  document.getElementById('cuenta_aviso_integracion').innerHTML = html;
}

// Sin clave copia todos los datos (para pegarlos en la app del banco).
function copiarDatoCuenta(clave) {
  const cuenta = datosDocumentos.cuenta_deposito || {};
  const texto = clave
    ? String(cuenta[clave])
    : CAMPOS_CUENTA.filter(([c]) => cuenta[c]).map(([c, etiqueta]) => `${etiqueta}: ${cuenta[c]}`).join('\n');
  const aviso = document.getElementById('cuenta_respuesta');

  const copiar = navigator.clipboard
    ? navigator.clipboard.writeText(texto)
    : Promise.reject(new Error('sin portapapeles'));
  copiar
    .then(() => { aviso.innerHTML = alertaDocumentos('success', clave ? 'Copiado.' : 'Datos de la cuenta copiados.'); })
    .catch(() => { aviso.innerHTML = alertaDocumentos('warning', 'No se pudo copiar. Mantén presionado el dato para copiarlo.'); });
}

// =====================================
// COMPROBANTE DE DEPÓSITO → TESORERÍA
// =====================================
// Reparto del comprobante: a quién cubre el pago. Cada fila guarda su monto en el
// propio objeto para no perderlo al re-renderizar.
let repartoRows = [];
let repartoSeq = 0;

function compEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
  ));
}

function abrirFormularioComprobante() {
  if (!datosDocumentos) return;
  document.getElementById('docs_respuesta').innerHTML = '';
  document.getElementById('comp_respuesta').innerHTML = '';
  const fecha = document.getElementById('comp_fecha');
  fecha.max = hoyIso();
  if (!fecha.value) fecha.value = hoyIso();

  document.getElementById('comp_banco').value = '';
  const bancoOtro = document.getElementById('comp_banco_otro');
  bancoOtro.classList.add('d-none');
  bancoOtro.value = '';

  // El reparto empieza con el propio socio (caso más común: paga solo lo suyo).
  const p = datosDocumentos.persona || {};
  const nombre = `${p.nombres || ''} ${p.apellido_paterno || ''}`.trim() || 'Yo';
  repartoRows = [{ key: 'r' + (++repartoSeq), tipo: 'yo', integrante_id: null, rut: p.rut || '', nombre, monto: '' }];
  renderReparto();

  const menores = datosDocumentos.menores_a_cargo || [];
  document.getElementById('btn_add_menor').disabled = menores.length === 0;

  mostrarVistaDocumentos('docs_form_comprobante');
}

function toggleBancoOtro() {
  const otro = document.getElementById('comp_banco').value === 'Otro';
  const inp = document.getElementById('comp_banco_otro');
  inp.classList.toggle('d-none', !otro);
  if (!otro) inp.value = '';
}

function renderReparto() {
  const cont = document.getElementById('comp_reparto_lista');
  if (!repartoRows.length) {
    cont.innerHTML = '<p class="text-muted small mb-0">Agrega al menos a una persona que cubra este pago.</p>';
  } else {
    cont.innerHTML = repartoRows.map(r => {
      const quien = r.tipo === 'otro'
        ? `<input type="text" class="form-control form-control-sm" maxlength="12" placeholder="RUT del integrante" value="${compEsc(r.rut)}" oninput="setRutReparto('${r.key}', this.value)">`
        : `<span class="small">${compEsc(r.nombre)}${r.tipo === 'yo' ? ' <span class="text-muted">(yo)</span>' : ' <span class="text-muted">(a cargo)</span>'}</span>`;
      return `
        <div class="d-flex align-items-center gap-2 mb-2">
          <div class="flex-grow-1" style="min-width:0">${quien}</div>
          <div class="input-group input-group-sm" style="width:132px">
            <span class="input-group-text">$</span>
            <input type="text" class="form-control" inputmode="numeric" maxlength="11" value="${compEsc(r.monto)}" oninput="setMontoReparto('${r.key}', this.value)">
          </div>
          <button type="button" class="btn btn-sm btn-outline-danger" onclick="quitarReparto('${r.key}')" aria-label="Quitar"><i class="bi bi-x-lg"></i></button>
        </div>`;
    }).join('');
  }
  actualizarSaldoReparto();
}

function setMontoReparto(key, val) {
  const r = repartoRows.find(x => x.key === key);
  if (r) { r.monto = val; actualizarSaldoReparto(); }
}

function setRutReparto(key, val) {
  const r = repartoRows.find(x => x.key === key);
  if (r) r.rut = val;
}

function quitarReparto(key) {
  repartoRows = repartoRows.filter(r => r.key !== key);
  renderReparto();
}

function agregarMenorReparto() {
  const menores = (datosDocumentos && datosDocumentos.menores_a_cargo) || [];
  const yaId = new Set(repartoRows.filter(r => r.integrante_id).map(r => String(r.integrante_id)));
  const siguiente = menores.find(m => !yaId.has(String(m.id)));
  if (!siguiente) {
    document.getElementById('comp_respuesta').innerHTML = alertaDocumentos(
      'info',
      menores.length
        ? 'Ya agregaste a todos tus menores a cargo.'
        : 'No tienes menores a cargo registrados. Usa “Otro integrante (RUT)”.'
    );
    return;
  }
  const nombre = `${siguiente.nombres} ${siguiente.apellido_paterno}`.trim();
  repartoRows.push({ key: 'r' + (++repartoSeq), tipo: 'menor', integrante_id: siguiente.id, rut: '', nombre, monto: '' });
  renderReparto();
}

function agregarOtroReparto() {
  repartoRows.push({ key: 'r' + (++repartoSeq), tipo: 'otro', integrante_id: null, rut: '', nombre: '', monto: '' });
  renderReparto();
}

function montoDe(valor) {
  return Number(String(valor).replace(/\D/g, '')) || 0;
}

function actualizarSaldoReparto() {
  const total = montoDe(document.getElementById('comp_monto').value);
  const repartido = repartoRows.reduce((s, r) => s + montoDe(r.monto), 0);
  const saldo = total - repartido;
  const fmt = n => '$' + (n || 0).toLocaleString('es-CL');
  const el = document.getElementById('comp_saldo');
  if (saldo < 0) {
    el.className = 'form-text mt-2 text-danger';
    el.textContent = `Te pasaste por ${fmt(-saldo)}: el reparto supera el monto transferido.`;
  } else {
    el.className = 'form-text mt-2 text-muted';
    el.textContent = `Repartido ${fmt(repartido)} de ${fmt(total)} · saldo ${fmt(saldo)}.`;
  }
}

function leerFormularioComprobante() {
  const bancoSel = document.getElementById('comp_banco').value;
  const banco = bancoSel === 'Otro' ? document.getElementById('comp_banco_otro').value.trim() : bancoSel;
  return {
    banco,
    numero: document.getElementById('comp_numero').value.trim(),
    monto_total: montoDe(document.getElementById('comp_monto').value),
    fecha: document.getElementById('comp_fecha').value,
    concepto: document.getElementById('comp_concepto').value.trim(),
    archivo: document.getElementById('comp_archivo').files[0] || null,
    reparto: repartoRows
      .map(r => ({
        integrante_id: r.integrante_id || undefined,
        rut: (!r.integrante_id && r.rut) ? r.rut.trim() : undefined,
        monto: montoDe(r.monto)
      }))
      .filter(r => r.monto > 0 && (r.integrante_id || r.rut))
  };
}

function validarComprobante(f) {
  if (!f.banco) return 'Indica el banco de la transferencia';
  if (!f.numero) return 'Indica el número de transacción';
  if (!f.monto_total || f.monto_total < 100) return 'Indica el monto total transferido';
  if (!f.fecha) return 'Indica la fecha del depósito';
  if (f.fecha > hoyIso()) return 'La fecha del depósito no puede ser futura';
  const faltaRut = repartoRows.some(r => montoDe(r.monto) > 0 && !r.integrante_id && !String(r.rut || '').trim());
  if (faltaRut) return 'Falta el RUT de un integrante del reparto';
  if (!f.reparto.length) return 'Indica a quién cubre este pago (al menos una persona con monto)';
  const suma = f.reparto.reduce((s, r) => s + r.monto, 0);
  if (suma > f.monto_total) return 'La suma del reparto supera el monto transferido';
  if (!f.archivo) return 'Adjunta la foto o el PDF del comprobante';
  if (f.archivo.size > 5 * 1024 * 1024) return 'El archivo supera los 5 MB';
  return null;
}

function enviarComprobante() {
  const respuesta = document.getElementById('comp_respuesta');
  const f = leerFormularioComprobante();
  const error = validarComprobante(f);

  if (error) {
    respuesta.innerHTML = alertaDocumentos('warning', error);
    return;
  }

  const boton = document.getElementById('btn_enviar_comprobante');
  boton.disabled = true;
  respuesta.innerHTML = '';

  archivoParaEnviar('comp_archivo')
    .then(archivo => {
      const datos = new FormData();
      datos.append('banco', f.banco);
      datos.append('numero_transaccion', f.numero);
      datos.append('monto_total', f.monto_total);
      datos.append('fecha_deposito', f.fecha);
      if (f.concepto) datos.append('concepto', f.concepto);
      datos.append('reparto', JSON.stringify(f.reparto));
      datos.append('comprobante', archivo);

      // Sin Content-Type: el navegador arma el multipart con su boundary.
      return fetch(`${API_URL}/socio-auth/documentos/comprobantes`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getSocioToken()}` },
        body: datos
      });
    })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.mensaje || 'No se pudo enviar el comprobante');
      return data;
    })
    .then(data => {
      document.getElementById('form_comprobante').reset();
      delete archivosEnMemoria.comp_archivo;
      volverMenuDocumentos();
      document.getElementById('docs_respuesta').innerHTML =
        alertaDocumentos(data.correoEnviado ? 'success' : 'warning', data.mensaje);
      cargarDocumentos();
    })
    .catch(err => {
      respuesta.innerHTML = alertaDocumentos('danger', mensajeErrorEnvio(err, 'No se pudo enviar el comprobante'));
    })
    .finally(() => { boton.disabled = false; });
}

// =====================================
// ESTATUTOS
// =====================================
// El PDF exige el token del socio, así que no basta un <a href>: se descarga con
// fetch y se abre como blob. La pestaña se abre antes del fetch para que el
// navegador no la bloquee como popup.
function abrirEstatutos() {
  const pestana = window.open('', '_blank');
  const boton = document.getElementById('btn_estatutos');
  boton.disabled = true;

  fetch(`${API_URL}/socio-auth/documentos/estatutos`, {
    headers: { Authorization: `Bearer ${getSocioToken()}` }
  })
    .then(res => {
      if (!res.ok) throw new Error('No se pudieron abrir los Estatutos');
      return res.blob();
    })
    .then(blob => {
      const url = URL.createObjectURL(blob);
      if (pestana) {
        pestana.location.href = url;
      } else {
        const enlace = document.createElement('a');
        enlace.href = url;
        enlace.download = 'Estatutos_GDC_2016.pdf';
        enlace.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    })
    .catch(err => {
      if (pestana) pestana.close();
      document.getElementById('docs_respuesta').innerHTML = alertaDocumentos('danger', err.message);
    })
    .finally(() => { boton.disabled = false; });
}

// =====================================
// CARTA DE PERMISO PARA EL COLEGIO
// =====================================
// El texto es el de la carta oficial de la agrupación (solo cambian los datos);
// la vista previa imita el PDF que emite el servidor al aprobarla.
const MESES_CARTA = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

let formularioCartaPermisoListo = false;

function abrirFormularioCartaPermiso() {
  if (!datosDocumentos) return;
  document.getElementById('docs_respuesta').innerHTML = '';
  document.getElementById('cp_respuesta').innerHTML = datosDocumentos.carta_permiso?.activo === false
    ? alertaDocumentos('warning', 'La carta de permiso es solo para integrantes activos.')
    : '';
  mostrarVistaDocumentos('docs_form_carta_permiso');
  actualizarPreviewCartaPermiso();
}

function prepararFormularioCartaPermiso() {
  document.getElementById('cp_alumno').textContent = nombreCompletoSocio();
  document.getElementById('cp_desde').min = hoyIso();
  document.getElementById('cp_hasta').min = hoyIso();

  if (formularioCartaPermisoListo) return;
  formularioCartaPermisoListo = true;

  const form = document.getElementById('form_carta_permiso');
  form.addEventListener('input', actualizarPreviewCartaPermiso);
  form.addEventListener('change', actualizarPreviewCartaPermiso);
}

function leerFormularioCartaPermiso() {
  return {
    colegio: document.getElementById('cp_colegio').value.trim(),
    director: document.getElementById('cp_director').value.trim(),
    curso: document.getElementById('cp_curso').value.trim(),
    desde: document.getElementById('cp_desde').value,
    hasta: document.getElementById('cp_hasta').value
  };
}

// "02 al 10 de septiembre del 2027" (mismo formato que el PDF)
function rangoFechasCarta(desde, hasta) {
  const [a1, m1, d1] = desde.split('-').map(Number);
  const [a2, m2, d2] = hasta.split('-').map(Number);
  const dd = n => String(n).padStart(2, '0');
  if (a1 !== a2) return `${dd(d1)} de ${MESES_CARTA[m1 - 1]} del ${a1} al ${dd(d2)} de ${MESES_CARTA[m2 - 1]} del ${a2}`;
  if (m1 !== m2) return `${dd(d1)} de ${MESES_CARTA[m1 - 1]} al ${dd(d2)} de ${MESES_CARTA[m2 - 1]} del ${a2}`;
  return `${dd(d1)} al ${dd(d2)} de ${MESES_CARTA[m2 - 1]} del ${a2}`;
}

function rutConPuntosCarta(rut) {
  const limpio = String(rut || '').replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 2) return String(rut || '');
  return `${limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${limpio.slice(-1)}`;
}

function actualizarPreviewCartaPermiso() {
  if (!datosDocumentos) return;
  const f = leerFormularioCartaPermiso();
  const p = datosDocumentos.persona;
  const cp = datosDocumentos.carta_permiso || {};
  const hoy = new Date();
  const fechas = f.desde && f.hasta && f.hasta >= f.desde
    ? escaparHtml(rangoFechasCarta(f.desde, f.hasta))
    : '<span class="carta-vacio">(fechas del permiso)</span>';

  document.getElementById('preview_carta_permiso').innerHTML = `
    <div class="cp-membrete">
      <img src="../img/logo-calamena.jpeg" alt="GDC">
      <div><b>BAILE RELIGIOSO<br>GRAN DIABLADA CALAMEÑA</b><small>www.grandiabladacalameña.cl</small></div>
    </div>
    <p class="carta-derecha mb-0"><strong>Folio N°</strong> <span class="text-muted">(se asigna al enviar)</span></p>
    <p class="carta-derecha">Calama, ${MESES_CARTA[hoy.getMonth()]} del ${hoy.getFullYear()}</p>
    <p><strong>Señor(a):<br>${textoOVacio(f.director, '(nombre del director/a)')}<br>${textoOVacio(f.colegio, '(colegio)')}<br>Presente.</strong></p>
    <p class="cp-referencia">Referencia: Solicita autorización a persona que Indica.</p>
    <p>De nuestra consideración:</p>
    <p class="cp-cuerpo">El baile religioso Gran Diablada Calameña, es devoto de la Virgen Guadalupe de Ayquina desde hace más de ${cp.anios ?? '…'} años y está integrado actualmente por ${cp.integrantes ?? '…'} personas; quienes participan todos los años en la celebración que se hace en este poblado en el mes de septiembre.</p>
    <p class="cp-cuerpo">Es por esta razón, que solicitamos respetuosamente, autorizar un permiso entre los días ${fechas}, a <strong>${escaparHtml(nombreCompletoSocio())}</strong>, Rut: <strong>${escaparHtml(rutConPuntosCarta(p.rut))}</strong> del <strong>${textoOVacio(f.curso, '(curso)')}</strong>, integrante activo de nuestra Institución para que exprese su fe en la Fiesta de nuestra Señora Virgen de Guadalupe en el Santuario de Ayquina.</p>
    <p>Esperando una buena acogida a la presente, nos despedimos cordialmente,</p>
    <p class="cp-firma"><em class="text-muted fw-normal d-block">(timbre y firma al aprobarla)</em>Jorge Luis Montalbán Cofre<br>Presidente</p>
  `;
}

function validarCartaPermiso(f) {
  if (f.colegio.length < 3) return 'Indica el nombre del colegio';
  if (f.director.length < 3) return 'Indica el nombre del director o directora';
  if (!f.curso) return 'Indica el curso';
  if (!f.desde || !f.hasta) return 'Indica las fechas del permiso';
  if (f.hasta < f.desde) return 'La fecha "hasta" no puede ser anterior a "desde"';
  return null;
}

function enviarCartaPermiso() {
  const respuesta = document.getElementById('cp_respuesta');
  const f = leerFormularioCartaPermiso();
  const error = validarCartaPermiso(f);

  if (error) {
    respuesta.innerHTML = alertaDocumentos('warning', error);
    return;
  }

  const boton = document.getElementById('btn_enviar_carta_permiso');
  boton.disabled = true;
  respuesta.innerHTML = '';

  fetch(`${API_URL}/socio-auth/documentos/cartas-permiso`, {
    method: 'POST',
    headers: getAuthHeadersSocio(),
    body: JSON.stringify({
      colegio: f.colegio,
      director: f.director,
      curso: f.curso,
      fecha_desde: f.desde,
      fecha_hasta: f.hasta
    })
  })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.mensaje || 'No se pudo enviar la solicitud');
      return data;
    })
    .then(data => {
      document.getElementById('form_carta_permiso').reset();
      volverMenuDocumentos();
      document.getElementById('docs_respuesta').innerHTML = alertaDocumentos('success', data.mensaje);
      cargarDocumentos();
    })
    .catch(err => {
      respuesta.innerHTML = alertaDocumentos('danger', err.message);
    })
    .finally(() => { boton.disabled = false; });
}

// Igual que los Estatutos: el PDF exige el token, se descarga con fetch y se abre
// como blob (la pestaña se abre antes para que no la bloquee el navegador).
function descargarCartaPermiso(id, boton) {
  const pestana = window.open('', '_blank');
  if (boton) boton.disabled = true;

  fetch(`${API_URL}/socio-auth/documentos/cartas-permiso/${id}/pdf`, {
    headers: { Authorization: `Bearer ${getSocioToken()}` }
  })
    .then(async res => {
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.mensaje || 'No se pudo descargar la carta');
      }
      return res.blob();
    })
    .then(blob => {
      const url = URL.createObjectURL(blob);
      if (pestana) {
        pestana.location.href = url;
      } else {
        const enlace = document.createElement('a');
        enlace.href = url;
        enlace.download = `Carta_permiso_${folioTexto(id)}.pdf`;
        enlace.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    })
    .catch(err => {
      if (pestana) pestana.close();
      document.getElementById('docs_respuesta').innerHTML = alertaDocumentos('danger', err.message);
    })
    .finally(() => { if (boton) boton.disabled = false; });
}

// =====================================
// ARCHIVOS ADJUNTOS: COPIA EN MEMORIA Y ERRORES DE RED
// =====================================
// En Chrome de Android, una imagen elegida desde WhatsApp o la galería es un
// permiso temporal: si se revoca antes de enviar (la app pasó a segundo plano,
// WhatsApp limpió su caché...), el envío falla con "Failed to fetch" sin llegar
// al servidor. Por eso el archivo se copia a memoria en cuanto se elige y se
// envía esa copia.
const archivosEnMemoria = {};

function copiarArchivo(original) {
  return original.arrayBuffer().then(buffer =>
    new File([buffer], original.name, { type: original.type, lastModified: original.lastModified }));
}

['comp_archivo', 'just_adjunto'].forEach(id => {
  const input = document.getElementById(id);
  if (!input) return;
  input.addEventListener('change', () => {
    delete archivosEnMemoria[id];
    const original = input.files[0];
    if (!original) return;
    const copia = copiarArchivo(original);
    copia.catch(() => {}); // el error se informa al enviar
    archivosEnMemoria[id] = copia;
  });
});

// Archivo listo para el FormData (null si no se eligió ninguno).
function archivoParaEnviar(id) {
  const input = document.getElementById(id);
  const original = input && input.files[0];
  if (!original) return Promise.resolve(null);
  return (archivosEnMemoria[id] || copiarArchivo(original)).catch(() => {
    throw new Error('No se pudo leer el archivo. Vuelve a seleccionarlo; si viene de WhatsApp, guárdalo primero en la galería y elígelo desde ahí.');
  });
}

// fetch rechaza con TypeError ("Failed to fetch") cuando no hubo respuesta.
function mensajeErrorEnvio(err, porDefecto) {
  if (err instanceof TypeError) {
    return 'Se cortó la conexión mientras se enviaba. Revisa tu señal o Wi-Fi y vuelve a presionar "Enviar". '
      + 'Si al reintentar te dice que ya lo registraste, quedó bien enviado.';
  }
  return (err && err.message) || porDefecto;
}
