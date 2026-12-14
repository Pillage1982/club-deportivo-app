// Interfaz de pagos: CRUD, filtros, selección de cuotas y actualización de módulos financieros relacionados.
let pagoEditando = null;
let pagosCargados = [];

// cargarFinanzas -> movida a finanzas.js

function normalizarTextoPago(valor) {
  return String(valor || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

// Tipos de pago: solo 'cuota' rebaja la deuda; el resto son pagos extra
// (integración, trajes, chaquetas, otros) que entran a caja sin abonar cuotas.
const TIPOS_PAGO = {
  cuota: 'Cuota mensual',
  integracion: 'Cuota integrante nuevo',
  traje: 'Traje',
  chaqueta: 'Chaqueta institucional',
  otro: 'Otro'
};

function etiquetaTipoPago(pago) {
  const tipo = TIPOS_PAGO[pago.tipo_pago] || TIPOS_PAGO.cuota;
  return pago.detalle ? `${tipo} — ${pago.detalle}` : tipo;
}

// El rol admin exacto (y la cuenta de soporte) usa el pago anual todo el año.
function esAdminPagoAnual() {
  try {
    const usuario = JSON.parse(localStorage.getItem('usuario')) || {};
    return usuario.rol === 'admin' || Boolean(usuario.es_soporte);
  } catch {
    return false;
  }
}

// Ventana para los roles que no son admin: hasta el mes de inicio del ciclo de cuotas
// de la temporada vigente (octubre). Espeja ventanaPagoAnualAbierta() de
// backend/utils/estatutoGdcRules.js (hora de Chile).
function ventanaPagoAnualAbierta(fecha = new Date()) {
  const [anio, mes] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit'
  }).format(fecha).split('-').map(Number);
  const anioInicio = mes >= 10 ? anio : anio - 1; // primer periodo = octubre de anioInicio
  return anio < anioInicio || (anio === anioInicio && mes <= 10);
}

// Pago anual: admin todo el año; los demás roles solo dentro de la ventana (octubre).
function puedeUsarPagoAnual() {
  return esAdminPagoAnual() || ventanaPagoAnualAbierta();
}

// Hoy en hora de Chile como 'YYYY-MM-DD' (para el valor por defecto del campo de fecha).
function fechaHoyChileISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

// El campo "Fecha del pago" parte en hoy; el tesorero lo cambia a la fecha del
// comprobante cuando corresponde (afecta el puntaje, no la caja).
function inicializarFechaPago(forzar = false) {
  const campo = document.getElementById('pago_fecha');
  if (campo && (forzar || !campo.value)) campo.value = fechaHoyChileISO();
}

// Con un pago extra no aplica vincular cuota ni pago anual: se ocultan. El pago
// anual además solo lo ve el admin (todo el año) o el resto dentro de la ventana.
function actualizarTipoPago() {
  const tipo = document.getElementById('pago_tipo')?.value || 'cuota';
  const esCuota = tipo === 'cuota';
  const anualDisponible = esCuota && puedeUsarPagoAnual();

  document.getElementById('pago_cuota_grupo')?.classList.toggle('d-none', !esCuota);
  document.getElementById('pago_anual_grupo')?.classList.toggle('d-none', !anualDisponible);

  if (!esCuota) marcarCuotasPago(false);

  // Sin permiso (o con pago extra) la casilla no debe quedar activa.
  if (!anualDisponible) {
    const check = document.getElementById('pago_anual_check');
    if (check?.checked) {
      check.checked = false;
      actualizarModoPagoAnual();
    }
  }

  const ayuda = document.getElementById('pago_detalle_ayuda');
  if (ayuda) ayuda.textContent = tipo === 'otro' ? '(obligatorio)' : '(opcional)';

  inicializarFechaPago();
}

function editarPago(pago) {
  pagoEditando = pago.id;

  document.getElementById('pago_tipo').value = pago.tipo_pago || 'cuota';
  document.getElementById('pago_detalle').value = pago.detalle || '';
  actualizarTipoPago();

  seleccionarPersonaPago(pago.persona_id);

  document.getElementById('pago_monto').value =
    pago.monto_total || '';

  document.getElementById('pago_metodo').value =
    pago.metodo || '';

  cargarDepositosPago(pago.persona_id);

  // Editar no cambia los meses vinculados: solo pagos sin cuotas se pueden editar
  document.getElementById('pago_cuota_grupo')?.classList.add('d-none');
  document.getElementById('pago_anual_grupo')?.classList.add('d-none');

  document.getElementById('btn_guardar_pago').innerText =
    'Actualizar Pago';

  irAFormulario('#subtab_form_pago');
}

const MESES = ['','Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];

// Lista de casillas con TODAS las cuotas pendientes del integrante (cualquier
// temporada): tesorería marca a mano los meses que cubre el pago.
function cargarCuotasPendientesPago(persona_id) {
  const lista = document.getElementById('pago_cuotas_lista');
  if (!lista) return;
  lista.innerHTML = '<span class="text-muted small">Seleccione un integrante</span>';
  actualizarSeleccionCuotasPago();
  if (!persona_id) return;

  lista.innerHTML = '<span class="text-muted small">Cargando cuotas...</span>';
  fetch(`${API_URL}/cuotas/pendientes/${persona_id}`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(cuotas => {
      if (!Array.isArray(cuotas) || cuotas.length === 0) {
        lista.innerHTML = '<span class="text-muted small">Este integrante no tiene cuotas pendientes</span>';
        return;
      }
      lista.innerHTML = cuotas.map(c => `
        <div class="form-check">
          <input class="form-check-input pago-cuota-check" type="checkbox" id="pago_cuota_${Number(c.id)}"
            value="${Number(c.id)}" data-saldo="${Number(c.saldo)}" data-mes="${Number(c.mes)}" data-anio="${Number(c.anio)}"
            onchange="actualizarSeleccionCuotasPago()">
          <label class="form-check-label" for="pago_cuota_${Number(c.id)}">
            ${MESES[c.mes]} ${Number(c.anio)} — saldo ${formatearMonto(c.saldo)}
            <span class="badge ${c.estado === 'vencido' ? 'bg-danger' : 'bg-secondary'} ms-1">${escaparHtml(c.estado)}</span>
            ${Number(c.monto_pagado) > 0 ? `<span class="badge bg-info text-dark ms-1">Abono ${formatearMonto(c.monto_pagado)}</span>` : ''}
          </label>
        </div>
      `).join('');
      if (document.getElementById('pago_anual_check')?.checked) marcarCuotasPago(false, true);
    })
    .catch(() => {
      lista.innerHTML = '<span class="text-danger small">No se pudieron cargar las cuotas</span>';
    });
}

function cuotasMarcadasPago() {
  return [...document.querySelectorAll('.pago-cuota-check:checked')];
}

function marcarCuotasPago(marcar, deshabilitar = null) {
  document.querySelectorAll('.pago-cuota-check').forEach(check => {
    check.checked = marcar;
    if (deshabilitar !== null) check.disabled = deshabilitar;
  });
  actualizarSeleccionCuotasPago();
}

// Monto = suma de saldos marcados, editable: si se escribe uno menor, se pagan
// primero los meses más antiguos y el último queda con abono parcial.
function actualizarSeleccionCuotasPago() {
  if (document.getElementById('pago_anual_check')?.checked) return;

  const marcadas = cuotasMarcadasPago();
  const monto = document.getElementById('pago_monto');
  const resumen = document.getElementById('pago_cuotas_resumen');
  const total = marcadas.reduce((suma, c) => suma + Number(c.dataset.saldo), 0);

  if (monto) {
    if (marcadas.length) monto.value = total;
    monto.readOnly = false;
  }

  if (resumen) {
    resumen.textContent = !marcadas.length
      ? ''
      : `${marcadas.length} mes(es): ${marcadas.map(c => `${MESES[c.dataset.mes]} ${c.dataset.anio}`).join(', ')} — total ${formatearMonto(total)}`
        + (marcadas.length === 1
          ? ' (puede ingresar un monto menor para un abono parcial)'
          : ' (si el monto es menor, se pagan primero los más antiguos y el último queda con abono parcial)');
  }
}

// =====================================
// BUSCADOR DE INTEGRANTE EN EL FORMULARIO DE PAGO
// =====================================
// Filtra el selector por nombre, apellidos o RUT (palabras en cualquier orden,
// sin importar tildes). Si queda un solo integrante, se selecciona solo.

let personasPago = [];

function cargarOpcionesPersonaPago(personas) {
  personasPago = (Array.isArray(personas) ? personas : [])
    .filter(p => (p.estado || 'activo') !== 'inactivo')
    .map(p => {
      const nombre = `${p.nombres} ${p.apellido_paterno} ${p.apellido_materno || ''}`.trim();
      return {
        id: String(p.id),
        etiqueta: p.es_honorario ? `${nombre} (honorario)` : nombre,
        busqueda: normalizarTextoPago(`${nombre} ${p.rut || ''} ${String(p.rut || '').replace(/[.\-]/g, '')}`)
      };
    });
  renderizarOpcionesPersonaPago();
}

function renderizarOpcionesPersonaPago() {
  const select = document.getElementById('pago_persona_id');
  if (!select) return;

  const seleccionado = select.value;
  const palabras = normalizarTextoPago(document.getElementById('pago_persona_buscar')?.value)
    .split(/\s+/).filter(Boolean);
  const visibles = personasPago.filter(p => palabras.every(palabra => p.busqueda.includes(palabra)));

  select.innerHTML = `<option value="">${palabras.length
    ? `${visibles.length} integrante(s) encontrado(s)`
    : 'Seleccione un integrante'}</option>`;
  visibles.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.etiqueta;
    select.appendChild(opt);
  });

  const nuevoValor = palabras.length && visibles.length === 1
    ? visibles[0].id
    : (visibles.some(p => p.id === seleccionado) ? seleccionado : '');
  select.value = nuevoValor;
  if (nuevoValor !== seleccionado) select.dispatchEvent(new Event('change'));
}

// Selecciona un integrante desde código (editar pago, registrar depósito): limpia
// el buscador para que la opción exista en la lista.
function seleccionarPersonaPago(personaId) {
  const buscar = document.getElementById('pago_persona_buscar');
  if (buscar) buscar.value = '';
  renderizarOpcionesPersonaPago();
  const select = document.getElementById('pago_persona_id');
  if (select) select.value = personaId ? String(personaId) : '';
}

function configurarBuscadorPersonaPago() {
  document.getElementById('pago_persona_buscar')?.addEventListener('input', renderizarOpcionesPersonaPago);
}

function configurarSelectorCuotaPago() {
  const sel = document.getElementById('pago_persona_id');
  if (!sel) return;
  sel.addEventListener('change', () => {
    cargarCuotasPendientesPago(sel.value);
    cargarDepositosPago(sel.value);
    if (document.getElementById('pago_anual_check')?.checked) cargarPagoAnual();
  });
}

// =====================================
// PAGO ANUAL (varias cuotas en un solo pago — art. 9.3)
// =====================================

let cuotasPendientesParaAnual = [];

function actualizarModoPagoAnual() {
  const activo       = Boolean(document.getElementById('pago_anual_check')?.checked);
  const inputMonto   = document.getElementById('pago_monto');

  if (activo) {
    marcarCuotasPago(false, true);
    if (inputMonto) inputMonto.readOnly = true;
    cargarPagoAnual();
  } else {
    cuotasPendientesParaAnual = [];
    if (inputMonto) {
      inputMonto.value = '';
      inputMonto.readOnly = false;
    }
    const aviso = document.getElementById('pago_anual_aviso');
    if (aviso) aviso.textContent = '';
    marcarCuotasPago(false, false);
  }
}

function cargarPagoAnual() {
  const personaId = document.getElementById('pago_persona_id')?.value;
  const inputMonto = document.getElementById('pago_monto');
  const aviso = document.getElementById('pago_anual_aviso');

  cuotasPendientesParaAnual = [];
  if (inputMonto) inputMonto.value = '';
  if (aviso) aviso.textContent = '';
  if (!personaId) return;

  // Solo cuotas de la temporada vigente: las atrasadas de temporadas anteriores
  // se pagan aparte, vinculando el pago a esa cuota.
  fetch(`${API_URL}/cuotas/pendientes/${personaId}?temporada=vigente`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(cuotas => {
      if (!Array.isArray(cuotas)) return;
      cuotasPendientesParaAnual = cuotas;
      const total = cuotas.reduce((suma, c) => suma + Number(c.saldo), 0);
      if (inputMonto) inputMonto.value = total;
      if (aviso) {
        const meses = cuotas.map(c => `${MESES[c.mes]} ${c.anio}`).join(', ');
        aviso.textContent = cuotas.length >= 2
          ? `${cuotas.length} cuota(s) de la temporada vigente por ${formatearMonto(total)}: ${meses}`
          : 'Este integrante no tiene al menos dos cuotas pendientes de la temporada vigente (¿se generaron las cuotas de la temporada?).';
      }
    })
    .catch(() => {});
}

function crearPago() {
  const esAnual    = Boolean(document.getElementById('pago_anual_check')?.checked);
  const personaId  = document.getElementById('pago_persona_id').value;
  const montoTotal = Number(document.getElementById('pago_monto').value);
  const metodo     = document.getElementById('pago_metodo').value;
  const tipoPago   = document.getElementById('pago_tipo')?.value || 'cuota';
  const detalle    = (document.getElementById('pago_detalle')?.value || '').trim();

  const metodosPermitidos = [
    'efectivo',
    'transferencia',
    'debito'
  ];

  if (!personaId) {
    mostrarAlerta('Seleccione un integrante', 'warning');
    return;
  }

  if (!Number.isFinite(montoTotal) || montoTotal <= 0) {
    mostrarAlerta('El monto debe ser mayor a 0', 'warning');
    return;
  }

  if (!metodosPermitidos.includes(metodo)) {
    mostrarAlerta('Seleccione un metodo de pago valido', 'warning');
    return;
  }

  if (tipoPago === 'otro' && !detalle) {
    mostrarAlerta('Indique en el detalle qué se está pagando', 'warning');
    return;
  }

  if (!esAnual && tipoPago === 'cuota') {
    const marcadas = cuotasMarcadasPago();
    const totalMarcado = marcadas.reduce((suma, c) => suma + Number(c.dataset.saldo), 0);
    if (marcadas.length && montoTotal > totalMarcado) {
      mostrarAlerta(`El monto supera la suma de los meses marcados (${formatearMonto(totalMarcado)}). Marque más meses.`, 'warning');
      return;
    }
  }

  if (esAnual && tipoPago === 'cuota') {
    if (cuotasPendientesParaAnual.length < 2) {
      mostrarAlerta('Se necesitan al menos dos cuotas pendientes para un pago anual.', 'warning');
      return;
    }
    guardarPagoAnual(personaId, montoTotal, metodo);
    return;
  }

  // FormData para poder adjuntar el comprobante (opcional)
  const data = new FormData();
  data.append('persona_id', personaId);
  data.append('monto_total', montoTotal);
  data.append('metodo', metodo);
  data.append('tipo_pago', tipoPago);
  if (detalle) data.append('detalle', detalle);
  const cuotaIds = tipoPago === 'cuota' ? cuotasMarcadasPago().map(c => Number(c.value)) : [];
  if (cuotaIds.length) data.append('cuota_ids', JSON.stringify(cuotaIds));
  const fechaPago = document.getElementById('pago_fecha')?.value;
  if (fechaPago) data.append('fecha_pago', fechaPago);
  const archivo = document.getElementById('pago_comprobante')?.files[0];
  if (archivo) data.append('comprobante', archivo);
  const depositoId = document.getElementById('pago_deposito_id')?.value;
  if (!archivo && depositoId) data.append('comprobante_deposito_id', depositoId);

  let url = `${API_URL}/pagos`;
  let method = 'POST';

  if (pagoEditando) {
    url = `${API_URL}/pagos/${pagoEditando}`;
    method = 'PUT';
  }

  const estadoBoton =
    bloquearBoton(
      'btn_guardar_pago',
      'Guardando...'
    );

  if (!estadoBoton) return;

  fetch(url, {
    method: method,
    headers: getAuthHeadersMultipart(),
    body: data
  })
    .then(async res => {
      const respuesta = await leerRespuestaJson(res);

      if (!res.ok) {
        throw new Error(
          respuesta.mensaje || 'No se pudo guardar el pago'
        );
      }

      return respuesta;
    })
    .then(data => {
      mostrarAlerta(data.mensaje, 'success');

      pagoEditando = null;

      document.getElementById('btn_guardar_pago').innerText = 'Guardar Pago';
      document.getElementById('pago_monto').value   = '';
      document.getElementById('pago_metodo').value  = 'efectivo';
      document.getElementById('pago_tipo').value    = 'cuota';
      document.getElementById('pago_detalle').value = '';
      document.getElementById('pago_comprobante').value = '';
      inicializarFechaPago(true);
      limpiarDepositosPago();
      actualizarTipoPago();
      document.getElementById('pago_monto').readOnly = false;
      cargarCuotasPendientesPago(document.getElementById('pago_persona_id').value);

      cargarTablaPagos();
      cargarTablaDepositos();
      cargarMultas();
      cargarFinanzas();
      cargarCuotas();
      cargarDashboard();
      cargarGraficos();
    })
    .catch(err => {
      mostrarAlerta(
        obtenerMensajeError(err, 'No se pudo guardar el pago'),
        'danger'
      );
    })
    .finally(() => {
      restaurarBoton(
        estadoBoton,
        pagoEditando ? 'Actualizar Pago' : 'Guardar Pago'
      );
    });
}

function guardarPagoAnual(personaId, montoTotal, metodo) {
  const data = new FormData();
  data.append('persona_id', personaId);
  data.append('monto_total', montoTotal);
  data.append('metodo', metodo);
  data.append('cuota_ids', JSON.stringify(cuotasPendientesParaAnual.map(c => c.id)));
  const fechaPago = document.getElementById('pago_fecha')?.value;
  if (fechaPago) data.append('fecha_pago', fechaPago);
  const archivo = document.getElementById('pago_comprobante')?.files[0];
  if (archivo) data.append('comprobante', archivo);
  const depositoId = document.getElementById('pago_deposito_id')?.value;
  if (!archivo && depositoId) data.append('comprobante_deposito_id', depositoId);

  const estadoBoton = bloquearBoton('btn_guardar_pago', 'Guardando...');
  if (!estadoBoton) return;

  fetch(`${API_URL}/pagos/anual`, {
    method: 'POST',
    headers: getAuthHeadersMultipart(),
    body: data
  })
    .then(async res => {
      const respuesta = await leerRespuestaJson(res);
      if (!res.ok) {
        throw new Error(respuesta.mensaje || 'No se pudo guardar el pago anual');
      }
      return respuesta;
    })
    .then(data => {
      mostrarAlerta(data.mensaje, 'success');

      document.getElementById('pago_monto').value  = '';
      document.getElementById('pago_metodo').value = 'efectivo';
      document.getElementById('pago_detalle').value = '';
      document.getElementById('pago_comprobante').value = '';
      inicializarFechaPago(true);
      limpiarDepositosPago();
      const check = document.getElementById('pago_anual_check');
      if (check) {
        check.checked = false;
        actualizarModoPagoAnual();
      }
      cuotasPendientesParaAnual = [];

      cargarTablaPagos();
      cargarTablaDepositos();
      cargarMultas();
      cargarFinanzas();
      cargarCuotas();
      cargarDashboard();
      cargarGraficos();
    })
    .catch(err => {
      mostrarAlerta(
        obtenerMensajeError(err, 'No se pudo guardar el pago anual'),
        'danger'
      );
    })
    .finally(() => {
      restaurarBoton(estadoBoton, 'Guardar Pago');
    });
}

function cargarTablaPagos() {
  fetch(`${API_URL}/pagos`, {
    headers: getAuthHeaders()
  })
    .then(res => res.json())
    .then(data => {
      if (!Array.isArray(data)) {
        console.error('No llego un arreglo', data);
        return;
      }

      pagosCargados = data;
      renderizarTablaPagos(filtrarPagos(data));
    })
    .catch(err => console.error(err));
}

function filtrarPagos(pagos) {
  const busqueda =
    normalizarTextoPago(
      document.getElementById('buscar_pagos')?.value
    );

  const metodo =
    document.getElementById('filtro_pago_metodo')?.value || '';

  const tipo =
    document.getElementById('filtro_pago_tipo')?.value || '';

  return pagos.filter(pago => {
    const nombreCompleto = normalizarTextoPago([
      pago.nombres,
      pago.apellido_paterno,
      pago.apellido_materno
    ].join(' '));

    const coincideBusqueda =
      !busqueda || nombreCompleto.includes(busqueda);

    const coincideMetodo =
      !metodo || pago.metodo === metodo;

    const coincideTipo =
      !tipo || (pago.tipo_pago || 'cuota') === tipo;

    return coincideBusqueda && coincideMetodo && coincideTipo;
  });
}

function renderizarTablaPagos(pagos) {
  const tabla = document.getElementById('tabla_pagos');

  tabla.innerHTML = '';

  if (!pagos.length) {
    tabla.innerHTML = `
      <tr>
        <td colspan="6" class="text-center text-muted">
          No hay pagos para los filtros seleccionados
        </td>
      </tr>
    `;
    return;
  }

  tabla.innerHTML = pagos.map(pago => `
    <tr>
      <td>${pago.nombres} ${pago.apellido_paterno} ${pago.apellido_materno || ''}</td>
      <td>${escaparHtml(etiquetaTipoPago(pago))}</td>
      <td>${formatearMonto(pago.monto_total)}</td>
      <td>${pago.metodo}</td>
      <td>${pago.fecha_precision === 'mensual'
        ? new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${String(pago.fecha).substring(0, 10)}T00:00:00Z`))
        : formatearFecha(pago.fecha)}</td>
      <td class="text-nowrap">
        ${pago.comprobante_path
          ? `<button type="button" class="btn btn-sm btn-outline-primary me-1" title="Ver comprobante" aria-label="Ver comprobante"
               onclick="verComprobantePago(${Number(pago.id)})"><i class="bi bi-file-earmark-text"></i></button><button type="button" class="btn btn-sm btn-outline-secondary me-1" title="Reemplazar comprobante" aria-label="Reemplazar comprobante"
               onclick="reemplazarComprobantePago(${Number(pago.id)})"><i class="bi bi-arrow-repeat"></i></button>`
          : `<button type="button" class="btn btn-sm btn-outline-secondary me-1" title="Adjuntar comprobante" aria-label="Adjuntar comprobante"
               onclick="elegirComprobantePago(${Number(pago.id)})"><i class="bi bi-paperclip"></i></button>`}
        ${pago.referencia_externa || Number(pago.tiene_detalle) ? `
        <span class="d-inline-flex align-items-center gap-1">
          ${Number(pago.tiene_detalle) && pago.tipo_pago === 'cuota' && !pago.referencia_externa
            ? `<button type="button" class="btn btn-sm btn-outline-info" title="Corregir fecha del pago (recalcula el puntaje)" aria-label="Corregir fecha del pago"
                 onclick='corregirFechaPagoPrompt(${Number(pago.id)}, ${JSON.stringify(String(pago.fecha_pago_real || pago.fecha || '').slice(0, 10))})'><i class="bi bi-calendar-check"></i></button>`
            : ''}
          <span class="badge bg-secondary">Histórico vinculado</span>
        </span>` : `
        <div class="btn-group btn-group-sm" role="group" aria-label="Acciones">
          <button type="button" class="btn btn-outline-warning" title="Editar" aria-label="Editar"
            onclick='editarPago(pagosCargados.find(p => p.id === ${Number(pago.id)}))'>&#9998;</button>
          <button type="button" class="btn btn-outline-danger" title="Eliminar" aria-label="Eliminar"
            onclick='eliminarPago(${pago.id})'>&times;</button>
        </div>`}
      </td>
    </tr>
  `).join('');
}

// Abre el modal para corregir la fecha real de un pago de cuota (recalcula el puntaje).
function corregirFechaPagoPrompt(id, fechaActual) {
  document.getElementById('corregir_fecha_pago_id').value = id;
  const input = document.getElementById('corregir_fecha_pago_input');
  input.value = /^\d{4}-\d{2}-\d{2}$/.test(fechaActual) ? fechaActual : fechaHoyChileISO();
  bootstrap.Modal.getOrCreateInstance(document.getElementById('modalCorregirFechaPago')).show();
}

function guardarCorreccionFechaPago() {
  const id = document.getElementById('corregir_fecha_pago_id').value;
  const fecha = document.getElementById('corregir_fecha_pago_input').value;
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    mostrarAlerta('Ingrese una fecha válida', 'warning');
    return;
  }
  const estado = bloquearBoton('btn_corregir_fecha_pago', 'Guardando...');
  if (!estado) return;

  fetch(`${API_URL}/pagos/${id}/fecha-pago`, {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify({ fecha_pago: fecha })
  })
    .then(async res => {
      const r = await leerRespuestaJson(res);
      if (!res.ok) throw new Error(r.mensaje || 'No se pudo corregir la fecha del pago');
      return r;
    })
    .then(r => {
      mostrarAlerta(r.mensaje, 'success');
      bootstrap.Modal.getOrCreateInstance(document.getElementById('modalCorregirFechaPago')).hide();
      cargarTablaPagos();
      cargarDashboard();
      cargarGraficos();
    })
    .catch(err => mostrarAlerta(obtenerMensajeError(err, 'No se pudo corregir la fecha del pago'), 'danger'))
    .finally(() => restaurarBoton(estado, 'Guardar y recalcular'));
}

function verComprobantePago(id) {
  abrirArchivoProtegido(`${API_URL}/pagos/${id}/comprobante`);
}

function verComprobanteDeposito(id) {
  abrirArchivoProtegido(`${API_URL}/pagos/depositos/${id}/archivo`);
}

// Descarga con el token y abre el archivo en otra pestaña (mismo patrón que Ingresos).
function abrirArchivoProtegido(url) {
  fetch(url, { headers: getAuthHeaders(), cache: 'no-store' })
    .then(async res => {
      if (!res.ok) {
        const data = await leerRespuestaJson(res);
        throw new Error(data.mensaje || 'No se pudo obtener el comprobante');
      }
      return res.blob();
    })
    .then(blob => {
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    })
    .catch(err => {
      mostrarAlerta(obtenerMensajeError(err, 'No se pudo obtener el comprobante'), 'danger');
    });
}

// Adjuntar o reemplazar el comprobante de un pago ya registrado (sirve también
// para los vinculados a cuotas, que no se pueden editar). Al reemplazar, el
// servidor borra el archivo anterior solo si se subió directo al pago (nunca el de
// un depósito del Portal) y, si venía de un depósito, ese depósito vuelve a
// "Por confirmar".
let pagoComprobantePendiente = null;

async function reemplazarComprobantePago(id) {
  const confirmado = await confirmarAccion(
    '¿Reemplazar el comprobante de este pago? El archivo actual se cambia por el que elijas. Si venía de un depósito enviado desde el Portal, ese depósito queda libre para usarse de nuevo.'
  );
  if (confirmado) elegirComprobantePago(id);
}

// Si el socio envió comprobantes desde el Portal que aún no se usan, se ofrecen en
// un modal; si no hay ninguno, se abre directo el selector de archivo.
function elegirComprobantePago(id) {
  const pago = pagosCargados.find(p => p.id === id);
  pagoComprobantePendiente = id;
  if (!pago) return subirArchivoComprobantePago();

  fetch(`${API_URL}/pagos/depositos/persona/${pago.persona_id}`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(depositos => {
      if (!Array.isArray(depositos) || !depositos.length) return subirArchivoComprobantePago();

      document.getElementById('lista_depositos_adjuntar').innerHTML = depositos.map(d => `
        <div class="list-group-item d-flex justify-content-between align-items-center gap-2">
          <div>
            <div><strong>${formatearMonto(d.monto)}</strong> · depositado ${formatearFecha(d.fecha_deposito)}</div>
            <small class="text-muted">Folio ${Number(d.id)}${d.concepto ? ` · ${escaparHtml(d.concepto)}` : ''}</small>
          </div>
          <div class="btn-group btn-group-sm">
            <button type="button" class="btn btn-outline-primary" title="Ver" onclick="verComprobanteDeposito(${Number(d.id)})"><i class="bi bi-eye"></i></button>
            <button type="button" class="btn btn-success" onclick="usarDepositoEnPago(${Number(d.id)})">Usar</button>
          </div>
        </div>
      `).join('');
      bootstrap.Modal.getOrCreateInstance(document.getElementById('modal_adjuntar_comprobante_pago')).show();
    })
    .catch(() => subirArchivoComprobantePago());
}

function subirArchivoComprobantePago() {
  const modal = bootstrap.Modal.getInstance(document.getElementById('modal_adjuntar_comprobante_pago'));
  if (modal) modal.hide();
  const input = document.getElementById('pago_comprobante_adjuntar');
  if (!input) return;
  input.value = '';
  input.click();
}

function usarDepositoEnPago(depositoId) {
  const id = pagoComprobantePendiente;
  pagoComprobantePendiente = null;
  bootstrap.Modal.getInstance(document.getElementById('modal_adjuntar_comprobante_pago'))?.hide();
  if (!id) return;

  const data = new FormData();
  data.append('comprobante_deposito_id', depositoId);
  enviarComprobantePago(id, data);
}

function enviarComprobantePago(id, data) {
  fetch(`${API_URL}/pagos/${id}/comprobante`, {
    method: 'POST',
    headers: getAuthHeadersMultipart(),
    body: data
  })
    .then(async res => {
      const respuesta = await leerRespuestaJson(res);
      if (!res.ok) throw new Error(respuesta.mensaje || 'No se pudo guardar el comprobante');
      return respuesta;
    })
    .then(respuesta => {
      mostrarAlerta(respuesta.mensaje || 'Comprobante guardado', 'success');
      cargarTablaPagos();
      cargarTablaDepositos();
    })
    .catch(err => {
      mostrarAlerta(obtenerMensajeError(err, 'No se pudo guardar el comprobante'), 'danger');
    });
}

function configurarAdjuntarComprobantePago() {
  const input = document.getElementById('pago_comprobante_adjuntar');
  if (!input) return;
  input.addEventListener('change', () => {
    const archivo = input.files[0];
    const id = pagoComprobantePendiente;
    pagoComprobantePendiente = null;
    if (!archivo || !id) return;

    const data = new FormData();
    data.append('comprobante', archivo);
    enviarComprobantePago(id, data);
  });
}

// =====================================
// DEPÓSITOS: comprobantes que los socios envían desde el Portal
// =====================================

let depositosCargados = [];

// Selector del formulario de pago: comprobantes pendientes del integrante elegido.
function cargarDepositosPago(personaId, seleccionarId = null) {
  const grupo = document.getElementById('pago_deposito_grupo');
  const select = document.getElementById('pago_deposito_id');
  if (!grupo || !select) return Promise.resolve();

  limpiarDepositosPago();
  if (!personaId) return Promise.resolve();

  return fetch(`${API_URL}/pagos/depositos/persona/${personaId}`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(depositos => {
      if (!Array.isArray(depositos) || !depositos.length) return;
      depositos.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.dataset.monto = d.monto;
        opt.dataset.fecha = String(d.fecha_deposito || '').slice(0, 10);
        opt.textContent = `Folio ${d.id} — ${formatearMonto(d.monto)}, depositado ${formatearFecha(d.fecha_deposito)}${d.concepto ? ` (${d.concepto})` : ''}`;
        select.appendChild(opt);
      });
      grupo.classList.remove('d-none');
      if (seleccionarId) {
        select.value = String(seleccionarId);
        actualizarDepositoPago();
      }
    })
    .catch(() => {});
}

function limpiarDepositosPago() {
  const select = document.getElementById('pago_deposito_id');
  if (select) select.innerHTML = '<option value="">No usar</option>';
  document.getElementById('pago_deposito_grupo')?.classList.add('d-none');
  const archivo = document.getElementById('pago_comprobante');
  if (archivo) archivo.disabled = false;
}

// Elegir un depósito reemplaza a subir archivo; si el monto está vacío, lo propone.
function actualizarDepositoPago() {
  const select = document.getElementById('pago_deposito_id');
  const archivo = document.getElementById('pago_comprobante');
  const opcion = select?.selectedOptions[0];
  const usaDeposito = Boolean(select?.value);

  if (archivo) {
    archivo.disabled = usaDeposito;
    if (usaDeposito) archivo.value = '';
  }

  const monto = document.getElementById('pago_monto');
  if (usaDeposito && monto && !monto.value && !monto.readOnly && opcion?.dataset.monto) {
    monto.value = opcion.dataset.monto;
  }

  // La fecha del depósito que declaró el integrante es la fecha real del pago.
  const fecha = document.getElementById('pago_fecha');
  if (fecha) {
    if (usaDeposito && /^\d{4}-\d{2}-\d{2}$/.test(opcion?.dataset.fecha || '')) {
      fecha.value = opcion.dataset.fecha;
    } else if (!usaDeposito) {
      inicializarFechaPago(true);
    }
  }
}

function verDepositoSeleccionadoPago() {
  const id = document.getElementById('pago_deposito_id')?.value;
  if (!id) {
    mostrarAlerta('Elija primero un comprobante de la lista', 'warning');
    return;
  }
  verComprobanteDeposito(id);
}

// Desde Tablas → Depósitos: abre el formulario con el integrante, monto y comprobante.
function registrarPagoDesdeDeposito(id) {
  const deposito = depositosCargados.find(d => d.id === id);
  if (!deposito) return;

  pagoEditando = null;
  document.getElementById('btn_guardar_pago').innerText = 'Guardar Pago';
  seleccionarPersonaPago(deposito.persona_id);
  document.getElementById('pago_monto').value = deposito.monto;
  document.getElementById('pago_detalle').value = '';
  cargarCuotasPendientesPago(deposito.persona_id);
  cargarDepositosPago(deposito.persona_id, deposito.id);

  irAFormulario('#subtab_form_pago');
}

// Un depósito necesita acción de tesorería si tiene reparto con asignaciones por
// confirmar o en revisión; o (sin reparto, caso legado) aún no tiene pago vinculado.
function depositoPendiente(d) {
  const total = Number(d.total_asignaciones || 0);
  if (total > 0) return Number(d.por_confirmar || 0) > 0 || Number(d.en_revision || 0) > 0;
  return !d.pago_id;
}

// Descartado = todas sus asignaciones rechazadas y ninguna con pago (duplicado).
function depositoDescartado(d) {
  const total = Number(d.total_asignaciones || 0);
  return total > 0 && Number(d.rechazadas || 0) === total;
}

function avisoDuplicadoDeposito(d) {
  if (!d.posible_duplicado_de) return '';
  return `<div><span class="badge bg-danger mt-1" title="Mismo integrante, monto y fecha de depósito">
    ¿Duplicado de #${Number(d.posible_duplicado_de)}?</span></div>`;
}

function estadoBadgeDeposito(d) {
  if (depositoDescartado(d)) return '<span class="badge bg-secondary">Descartado</span>';
  if (!depositoPendiente(d)) return '<span class="badge bg-success">Registrado</span>';
  if (Number(d.en_revision || 0) > 0) return '<span class="badge bg-warning text-dark">En revisión</span>';
  if (Number(d.por_confirmar || 0) > 0) return '<span class="badge bg-warning text-dark">Por confirmar</span>';
  return '<span class="badge bg-warning text-dark">Pendiente</span>';
}

function cargarTablaDepositos() {
  fetch(`${API_URL}/pagos/depositos`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(data => {
      if (!Array.isArray(data)) return;
      depositosCargados = data;

      const pendientes = data.filter(depositoPendiente).length;
      const badge = document.getElementById('badge_depositos');
      if (badge) {
        badge.textContent = pendientes;
        badge.classList.toggle('d-none', pendientes === 0);
      }

      renderizarTablaDepositos(filtrarDepositos(data));
    })
    .catch(err => console.error(err));
}

function filtrarDepositos(depositos) {
  const busqueda = normalizarTextoPago(document.getElementById('buscar_depositos')?.value);
  const estado = document.getElementById('filtro_deposito_estado')?.value || '';

  return depositos.filter(d => {
    const nombre = normalizarTextoPago([d.nombres, d.apellido_paterno, d.apellido_materno].join(' '));
    const coincideEstado = !estado || (estado === 'pendiente' ? depositoPendiente(d) : !depositoPendiente(d));
    return (!busqueda || nombre.includes(busqueda)) && coincideEstado;
  });
}

function renderizarTablaDepositos(depositos) {
  const tabla = document.getElementById('tabla_depositos');
  if (!tabla) return;

  if (!depositos.length) {
    tabla.innerHTML = '<tr><td colspan="7" class="text-center text-muted">No hay comprobantes para los filtros seleccionados</td></tr>';
    return;
  }

  tabla.innerHTML = depositos.map(d => `
    <tr>
      <td>${Number(d.id)}</td>
      <td>${escaparHtml(`${d.nombres} ${d.apellido_paterno} ${d.apellido_materno || ''}`)}</td>
      <td>${formatearMonto(d.monto)}</td>
      <td>${formatearFecha(d.fecha_deposito)}</td>
      <td>${d.concepto ? escaparHtml(d.concepto) : '—'}</td>
      <td>${estadoBadgeDeposito(d)}${avisoDuplicadoDeposito(d)}</td>
      <td class="text-nowrap">
        <button type="button" class="btn btn-sm btn-outline-primary" title="Ver comprobante" aria-label="Ver comprobante"
          onclick="verComprobanteDeposito(${Number(d.id)})"><i class="bi bi-file-earmark-text"></i></button>
        <button type="button" class="btn btn-sm btn-outline-secondary ms-1" title="Reemplazar comprobante" aria-label="Reemplazar comprobante"
          onclick="reemplazarArchivoDeposito(${Number(d.id)})"><i class="bi bi-arrow-repeat"></i></button>
        ${Number(d.total_asignaciones || 0) > 0
          ? `<button type="button" class="btn btn-sm btn-outline-secondary ms-1" title="Reparto" aria-label="Reparto"
               onclick="verRepartoDeposito(${Number(d.id)})"><i class="bi bi-people"></i></button>`
          : (d.pago_id ? '' : `<button type="button" class="btn btn-sm btn-success ms-1" onclick="registrarPagoDesdeDeposito(${Number(d.id)})">
               Registrar pago</button>`)}
      </td>
    </tr>
  `).join('');
}

// Reemplazar el archivo que el socio envió desde el Portal. Los pagos que ya usan
// ese comprobante pasan al archivo nuevo; montos, reparto y estado no cambian.
let depositoArchivoPendiente = null;

async function reemplazarArchivoDeposito(id) {
  const confirmado = await confirmarAccion(
    `¿Reemplazar el archivo del comprobante folio ${Number(id)}? Si ya se registró un pago con él, ese pago también mostrará el archivo nuevo. El monto, el reparto y el estado no cambian.`
  );
  if (!confirmado) return;
  depositoArchivoPendiente = id;
  const input = document.getElementById('deposito_archivo_reemplazar');
  if (!input) return;
  input.value = '';
  input.click();
}

function configurarReemplazoArchivoDeposito() {
  const input = document.getElementById('deposito_archivo_reemplazar');
  if (!input || input.dataset.configurado) return;
  input.dataset.configurado = '1';
  input.addEventListener('change', () => {
    const archivo = input.files[0];
    const id = depositoArchivoPendiente;
    depositoArchivoPendiente = null;
    if (!archivo || !id) return;
    if (archivo.size > 5 * 1024 * 1024) {
      mostrarAlerta('El archivo supera los 5 MB', 'warning');
      return;
    }

    const data = new FormData();
    data.append('comprobante', archivo);
    fetch(`${API_URL}/pagos/depositos/${id}/archivo`, {
      method: 'POST',
      headers: getAuthHeadersMultipart(),
      body: data
    })
      .then(async res => {
        const respuesta = await leerRespuestaJson(res);
        if (!res.ok) throw new Error(respuesta.mensaje || 'No se pudo reemplazar el comprobante');
        return respuesta;
      })
      .then(respuesta => {
        mostrarAlerta(escaparHtml(respuesta.mensaje || 'Comprobante reemplazado'), 'success');
        cargarTablaDepositos();
        cargarTablaPagos();
      })
      .catch(err => mostrarAlerta(escaparHtml(obtenerMensajeError(err, 'No se pudo reemplazar el comprobante')), 'danger'));
  });
}

function configurarFiltrosDepositos() {
  configurarReemplazoArchivoDeposito();
  ['buscar_depositos', 'filtro_deposito_estado'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change',
      () => renderizarTablaDepositos(filtrarDepositos(depositosCargados)));
  });
}

// =====================================
// REPARTO DE UN COMPROBANTE (Etapa 7)
// =====================================
let repartoDepositoActualId = null;

function verRepartoDeposito(id) {
  repartoDepositoActualId = id;
  document.getElementById('reparto_deposito_cuerpo').innerHTML = '<p class="text-muted small mb-0">Cargando…</p>';
  document.getElementById('btn_confirmar_reparto').disabled = true;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('modal_reparto_deposito')).show();
  cargarRepartoDeposito(id);
}

function cargarRepartoDeposito(id) {
  fetch(`${API_URL}/pagos/depositos/${id}/asignaciones`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(filas => renderRepartoDeposito(Array.isArray(filas) ? filas : []))
    .catch(() => {
      document.getElementById('reparto_deposito_cuerpo').innerHTML =
        '<p class="text-danger small mb-0">No se pudo cargar el reparto.</p>';
    });
}

function etiquetaEstadoAsignacion(estado, pagoId) {
  if (pagoId) return '<span class="badge bg-success">Pagada</span>';
  return ({
    automatica: '<span class="badge bg-info text-dark">Automática</span>',
    aprobada: '<span class="badge bg-primary">Aprobada</span>',
    pendiente_revision: '<span class="badge bg-warning text-dark">En revisión</span>',
    rechazada: '<span class="badge bg-secondary">Rechazada</span>'
  })[estado] || escaparHtml(estado);
}

function renderRepartoDeposito(filas) {
  const cuerpo = document.getElementById('reparto_deposito_cuerpo');
  const btnConfirmar = document.getElementById('btn_confirmar_reparto');

  if (!filas.length) {
    cuerpo.innerHTML = '<p class="text-muted small mb-0">Este comprobante no tiene reparto.</p>';
    btnConfirmar.disabled = true;
    return;
  }

  repartoFilasActuales = filas;
  const hayConfirmables = filas.some(f => !f.pago_id && (f.estado === 'automatica' || f.estado === 'aprobada'));
  btnConfirmar.disabled = !hayConfirmables;

  // Sin ningún pago aún: tesorería puede rehacer el reparto o descartar el comprobante
  // (los enviados antes del reparto quedaron 100% a quien los subió).
  const editable = !filas.some(f => f.pago_id);
  const descartable = editable && filas.some(f => f.estado !== 'rechazada');
  const herramientas = editable ? `
    <div class="d-flex flex-wrap gap-2 mt-3">
      <button type="button" class="btn btn-sm btn-outline-primary" onclick="editarRepartoDeposito()">
        <i class="bi bi-pencil-square me-1"></i>Editar reparto</button>
      ${descartable ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="descartarDeposito()">
        <i class="bi bi-x-circle me-1"></i>Descartar (duplicado)</button>` : ''}
    </div>` : '';

  cuerpo.innerHTML = filas.map(f => {
    const nombre = escaparHtml(`${f.nombres} ${f.apellido_paterno} ${f.apellido_materno || ''}`.trim());
    const enRevision = !f.pago_id && f.estado === 'pendiente_revision';
    const acciones = enRevision ? `
      <div class="mt-2 d-flex flex-wrap gap-2 align-items-center">
        <div class="form-check me-2">
          <input class="form-check-input" type="checkbox" id="autfut_${Number(f.id)}">
          <label class="form-check-label small" for="autfut_${Number(f.id)}">Autorizar pagos futuros</label>
        </div>
        <button type="button" class="btn btn-sm btn-primary" onclick="aprobarAsignacionReparto(${Number(f.id)})">Aprobar</button>
        <button type="button" class="btn btn-sm btn-outline-danger" onclick="rechazarAsignacionReparto(${Number(f.id)})">Rechazar</button>
      </div>` : '';
    return `
      <div class="border rounded p-2 mb-2">
        <div class="d-flex justify-content-between align-items-center gap-2">
          <strong>${nombre}</strong>
          <span class="text-nowrap">${formatearMonto(f.monto_asignado)} ${etiquetaEstadoAsignacion(f.estado, f.pago_id)}</span>
        </div>
        ${acciones}
      </div>`;
  }).join('') + herramientas;

  const deposito = depositosCargados.find(x => x.id === repartoDepositoActualId);
  if (deposito && deposito.posible_duplicado_de && hayConfirmables) {
    cuerpo.insertAdjacentHTML('afterbegin', `
      <div class="alert alert-danger small py-2">
        <i class="bi bi-exclamation-triangle me-1"></i>
        El folio #${Number(deposito.posible_duplicado_de)} es del mismo integrante, con el mismo monto y fecha de depósito.
        Compare ambos comprobantes antes de confirmar; si es el mismo depósito use <strong>Descartar (duplicado)</strong>.
      </div>`);
  }
}

// ---- Editor del reparto (tesorería) ----
let repartoFilasActuales = [];

function opcionesIntegranteReparto(seleccionado) {
  return '<option value="">Seleccione un integrante</option>' + personasPago.map(p =>
    `<option value="${escaparHtml(p.id)}"${String(seleccionado) === p.id ? ' selected' : ''}>${escaparHtml(p.etiqueta)}</option>`
  ).join('');
}

function filaEditorReparto(integranteId, monto) {
  return `
    <div class="border rounded p-2 mb-2 fila-reparto-editor">
      <input type="search" class="form-control form-control-sm mb-1" placeholder="Buscar por nombre o RUT"
        oninput="filtrarIntegranteReparto(this)">
      <div class="d-flex gap-2">
        <select class="form-select form-select-sm reparto-integrante">${opcionesIntegranteReparto(integranteId)}</select>
        <input type="number" min="1" step="1" class="form-control form-control-sm reparto-monto" style="max-width:8rem"
          placeholder="Monto" value="${monto ? Number(monto) : ''}" oninput="actualizarTotalRepartoEditor()">
        <button type="button" class="btn btn-sm btn-outline-danger" title="Quitar" aria-label="Quitar"
          onclick="this.closest('.fila-reparto-editor').remove(); actualizarTotalRepartoEditor()"><i class="bi bi-trash"></i></button>
      </div>
    </div>`;
}

function filtrarIntegranteReparto(input) {
  const select = input.parentElement.querySelector('.reparto-integrante');
  const actual = select.value;
  const palabras = normalizarTextoPago(input.value).split(/\s+/).filter(Boolean);
  const visibles = personasPago.filter(p => palabras.every(w => p.busqueda.includes(w)));
  select.innerHTML = '<option value="">' + (palabras.length ? `${visibles.length} encontrado(s)` : 'Seleccione un integrante') + '</option>' +
    visibles.map(p => `<option value="${escaparHtml(p.id)}">${escaparHtml(p.etiqueta)}</option>`).join('');
  if (visibles.length === 1) select.value = visibles[0].id;
  else if (visibles.some(p => p.id === actual)) select.value = actual;
}

function totalDepositoActual() {
  const d = depositosCargados.find(x => x.id === repartoDepositoActualId);
  return d ? Number(d.monto) : 0;
}

function actualizarTotalRepartoEditor() {
  const suma = [...document.querySelectorAll('#reparto_deposito_cuerpo .reparto-monto')]
    .reduce((t, el) => t + (Number(el.value) || 0), 0);
  const total = totalDepositoActual();
  const el = document.getElementById('reparto_editor_total');
  if (!el) return;
  el.className = 'small fw-semibold ' + (suma === total ? 'text-success' : 'text-danger');
  el.textContent = `Repartido ${formatearMonto(suma)} de ${formatearMonto(total)}` +
    (suma === total ? '' : ` (faltan ${formatearMonto(total - suma)})`);
}

function editarRepartoDeposito() {
  const deposito = depositosCargados.find(x => x.id === repartoDepositoActualId);
  const iniciales = repartoFilasActuales.filter(f => f.estado !== 'rechazada');
  const filas = iniciales.length ? iniciales.map(f => filaEditorReparto(f.integrante_id, f.monto_asignado)).join('')
    : filaEditorReparto(deposito ? deposito.persona_id : '', deposito ? deposito.monto : '');
  document.getElementById('btn_confirmar_reparto').disabled = true;
  document.getElementById('reparto_deposito_cuerpo').innerHTML = `
    ${deposito && deposito.concepto ? `<p class="small mb-2"><strong>Concepto:</strong> ${escaparHtml(deposito.concepto)}</p>` : ''}
    <div id="reparto_editor_filas">${filas}</div>
    <button type="button" class="btn btn-sm btn-outline-secondary mb-2" onclick="agregarFilaRepartoEditor()">
      <i class="bi bi-plus-lg me-1"></i>Agregar beneficiario</button>
    <div id="reparto_editor_total" class="small"></div>
    <div class="d-flex gap-2 mt-3">
      <button type="button" class="btn btn-sm btn-primary" onclick="guardarRepartoEditor()">Guardar reparto</button>
      <button type="button" class="btn btn-sm btn-outline-secondary" onclick="cargarRepartoDeposito(repartoDepositoActualId)">Cancelar</button>
    </div>`;
  actualizarTotalRepartoEditor();
}

function agregarFilaRepartoEditor() {
  document.getElementById('reparto_editor_filas').insertAdjacentHTML('beforeend', filaEditorReparto('', ''));
  actualizarTotalRepartoEditor();
}

function guardarRepartoEditor() {
  const asignaciones = [...document.querySelectorAll('#reparto_editor_filas .fila-reparto-editor')].map(fila => ({
    integrante_id: Number(fila.querySelector('.reparto-integrante').value),
    monto_asignado: Number(fila.querySelector('.reparto-monto').value)
  }));
  fetch(`${API_URL}/pagos/depositos/${repartoDepositoActualId}/asignaciones`, {
    method: 'PUT',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ asignaciones })
  })
    .then(async res => { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.mensaje || 'No se pudo guardar el reparto'); return d; })
    .then(d => {
      mostrarAlerta(d.mensaje || 'Reparto actualizado', 'success');
      cargarRepartoDeposito(repartoDepositoActualId);
      cargarTablaDepositos();
    })
    .catch(err => mostrarAlerta(err.message, 'danger'));
}

async function descartarDeposito() {
  if (!(await confirmarAccion(`¿Descartar el comprobante folio ${repartoDepositoActualId}? No se registrará ningún pago con él (úselo para depósitos enviados dos veces).`))) return;
  fetch(`${API_URL}/pagos/depositos/${repartoDepositoActualId}/descartar`, { method: 'POST', headers: getAuthHeaders() })
    .then(async res => { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.mensaje || 'No se pudo descartar'); return d; })
    .then(d => {
      bootstrap.Modal.getInstance(document.getElementById('modal_reparto_deposito'))?.hide();
      mostrarAlerta(d.mensaje || 'Comprobante descartado', 'success');
      cargarTablaDepositos();
    })
    .catch(err => mostrarAlerta(err.message, 'danger'));
}

function aprobarAsignacionReparto(id) {
  const chk = document.getElementById(`autfut_${id}`);
  fetch(`${API_URL}/pagos/depositos/asignaciones/${id}/aprobar`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ autorizar_futuro: chk ? chk.checked : false })
  })
    .then(async res => { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.mensaje || 'No se pudo aprobar'); return d; })
    .then(d => { mostrarAlerta(d.mensaje || 'Asignación aprobada', 'success'); cargarRepartoDeposito(repartoDepositoActualId); })
    .catch(err => mostrarAlerta(err.message, 'danger'));
}

function rechazarAsignacionReparto(id) {
  fetch(`${API_URL}/pagos/depositos/asignaciones/${id}/rechazar`, { method: 'POST', headers: getAuthHeaders() })
    .then(async res => { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.mensaje || 'No se pudo rechazar'); return d; })
    .then(d => { mostrarAlerta(d.mensaje || 'Asignación rechazada', 'success'); cargarRepartoDeposito(repartoDepositoActualId); })
    .catch(err => mostrarAlerta(err.message, 'danger'));
}

function confirmarRepartoDeposito() {
  if (!repartoDepositoActualId) return;
  const btn = document.getElementById('btn_confirmar_reparto');
  btn.disabled = true;
  fetch(`${API_URL}/pagos/depositos/${repartoDepositoActualId}/confirmar`, { method: 'POST', headers: getAuthHeaders() })
    .then(async res => { const d = await res.json().catch(() => ({})); if (!res.ok) throw new Error(d.mensaje || 'No se pudo confirmar'); return d; })
    .then(d => {
      bootstrap.Modal.getInstance(document.getElementById('modal_reparto_deposito'))?.hide();
      mostrarAlerta(d.mensaje || 'Reparto confirmado', 'success');
      cargarTablaDepositos();
      if (typeof cargarTablaPagos === 'function') cargarTablaPagos();
    })
    .catch(err => { mostrarAlerta(err.message, 'danger'); btn.disabled = false; });
}

function aplicarFiltrosPagos() {
  renderizarTablaPagos(filtrarPagos(pagosCargados));
}

function limpiarFiltrosPagos() {
  const buscar =
    document.getElementById('buscar_pagos');

  const metodo =
    document.getElementById('filtro_pago_metodo');

  const tipo =
    document.getElementById('filtro_pago_tipo');

  if (buscar) buscar.value = '';
  if (metodo) metodo.value = '';
  if (tipo) tipo.value = '';

  aplicarFiltrosPagos();
}

function configurarFiltrosPagos() {
  [
    'buscar_pagos',
    'filtro_pago_metodo',
    'filtro_pago_tipo'
  ].forEach(id => {
    const elemento =
      document.getElementById(id);

    if (!elemento) {
      return;
    }

    const evento =
      elemento.tagName === 'INPUT'
        ? 'input'
        : 'change';

    elemento.addEventListener(
      evento,
      aplicarFiltrosPagos
    );
  });
}

function eliminarPago(id) {

  mostrarConfirmacion(
    'Esta acción eliminará el pago seleccionado. ¿Deseas continuar?',
    () => ejecutarEliminarPago(id)
  );

}

function ejecutarEliminarPago(id) {

  fetch(`${API_URL}/pagos/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders()
  })

  .then(async res => {
    const data = await leerRespuestaJson(res);

    if (!res.ok) {
      throw new Error(
        data.mensaje || 'No se pudo eliminar el pago'
      );
    }

    return data;
  })

  .then(data => {
    mostrarAlerta(
      data.mensaje || 'Pago eliminado correctamente',
      'warning'
    );

    cargarTablaPagos();
    cargarDashboard();
    cargarFinanzas();
  })

  .catch(err => {
    console.error(err);
    mostrarAlerta(
      obtenerMensajeError(err, 'No se pudo eliminar el pago'),
      'danger'
    );
  });

}
