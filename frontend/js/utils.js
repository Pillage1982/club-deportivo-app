// Utilidades compartidas del frontend: API/JWT, formato, alertas, modales, caché y componentes reutilizables.
// =====================================
// CONFIGURACION GLOBAL API BACKEND
// =====================================

const API_URL = window.API_URL || window.location.origin;

// Escapa texto antes de insertarlo en innerHTML (evita XSS con datos que
// vienen de la API, ej. descripciones o categorías escritas por otro usuario).
function escaparHtml(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, caracter => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[caracter]);
}

// =====================================
// NUEVOS POR ASIGNAR (bloque doble, p. ej. "Diablos/Osos")
// =====================================
// Un integrante nuevo que aún no tiene bloque definitivo se guarda con sus dos
// opciones separadas por "/". Mientras tanto cuenta en "Nuevos por asignar"
// (Integrantes, Dashboard, reportes) y no entra a Formaciones. "Figurines / X"
// es un bloque real (subtipo de Figurines), no un doble.
// Misma regla en backend/utils/formacionRules.js (esBloquePorAsignar).
const GRUPO_NUEVOS_POR_ASIGNAR = 'Nuevos por asignar';

function esBloquePorAsignar(bloque) {
  const texto = String(bloque || '').trim();
  return texto.includes('/') && !/^figurines?\b/i.test(texto);
}

// =====================================
// NAVEGACION A FORMULARIOS (botón Editar de las tablas)
// =====================================

// Antes "Editar" solo llenaba el formulario, pero este vive en la pestaña
// "Formularios" — el usuario quedaba con los datos cargados pero sin ver el
// formulario hasta que cambiara de pestaña a mano. Esto muestra la pestaña
// "Formularios" y su subtab correspondiente, y hace scroll hasta el formulario.
function irAFormulario(hrefSubtab) {
  const triggerFormularios = document.querySelector('[data-bs-toggle="tab"][href="#tab_formularios"]');
  if (triggerFormularios) new bootstrap.Tab(triggerFormularios).show();

  const triggerSubtab = document.querySelector(`[data-bs-toggle="tab"][href="${hrefSubtab}"]`);
  if (triggerSubtab) new bootstrap.Tab(triggerSubtab).show();

  document.querySelector(hrefSubtab)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}


/// =====================================
// ALERTAS VISUALES BOOTSTRAP
// =====================================

function mostrarAlerta(mensaje,tipo = 'success') {

  const container =
  document.getElementById(
    'alert_container'
  );

if (!container) return;

const alerta =
  document.createElement('div');

  alerta.className =

    `alert alert-${tipo} alert-dismissible fade show shadow`;

  alerta.role = 'alert';

  alerta.innerHTML = `

    ${mensaje}

    <button
      type="button"
      class="btn-close"
      data-bs-dismiss="alert">
    </button>

  `;

  // Inserta alerta visual en pantalla
  container.appendChild(alerta);

  // Elimina automáticamente la alerta
  setTimeout(() => {

    alerta.remove();

  }, 4000);

}

function obtenerMensajeError(error, mensajeDefecto) {
  if (error && error.message) {
    return error.message;
  }

  return mensajeDefecto || 'No se pudo completar la operación';
}

async function leerRespuestaJson(res) {
  return res.json().catch(() => ({}));
}

// =====================================
// CONFIRMACION VISUAL BOOTSTRAP
// =====================================

function mostrarConfirmacion(mensaje, onConfirmar) {

  const idModal = 'modal_confirmacion_app';

  const modalAnterior =
    document.getElementById(idModal);

  if (modalAnterior) {
    modalAnterior.remove();
  }

  const modal =
    document.createElement('div');

  modal.className = 'modal fade';
  modal.id = idModal;
  modal.tabIndex = -1;

  modal.innerHTML = `

    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">

        <div class="modal-header">
          <h5 class="modal-title">
            Confirmar acción
          </h5>

          <button
            type="button"
            class="btn-close"
            data-bs-dismiss="modal">
          </button>
        </div>

        <div class="modal-body">
          <p class="mb-0">
            ${String(mensaje).replace(/\n/g, '<br>')}
          </p>
        </div>

        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-secondary"
            data-bs-dismiss="modal">
            Cancelar
          </button>

          <button
            type="button"
            class="btn btn-success"
            id="btn_confirmar_accion">
            Confirmar
          </button>
        </div>

      </div>
    </div>

  `;

  document.body.appendChild(modal);

  const modalBootstrap =
    new bootstrap.Modal(modal);

  modal.querySelector('#btn_confirmar_accion')
    .addEventListener('click', () => {

      modalBootstrap.hide();

      if (typeof onConfirmar === 'function') {
        onConfirmar();
      }

    });

  modal.addEventListener('hidden.bs.modal', () => {
    modal.remove();
  });

  // Si se abre desde otro modal (ej. Usuarios del panel), queda por encima de él
  // y de su fondo oscuro.
  if (document.querySelector('.modal.show')) {
    modal.style.zIndex = '1065';
    modal.addEventListener('shown.bs.modal', () => {
      const fondos = document.querySelectorAll('.modal-backdrop');
      const ultimo = fondos[fondos.length - 1];
      if (ultimo) ultimo.style.zIndex = '1060';
    }, { once: true });
  }

  modalBootstrap.show();

}

// Igual que mostrarConfirmacion, pero devuelve una promesa: true si confirma,
// false si cancela o cierra. Reemplaza al confirm() nativo del navegador:
//   if (!(await confirmarAccion('¿Eliminar?'))) return;
function confirmarAccion(mensaje) {
  return new Promise(resolve => {
    let confirmado = false;
    mostrarConfirmacion(mensaje, () => { confirmado = true; });
    const modal = document.getElementById('modal_confirmacion_app');
    modal.addEventListener('hidden.bs.modal', () => resolve(confirmado), { once: true });
  });
}

// =====================================
// HEADERS AUTENTICADOS JWT
// =====================================

function getAuthHeaders() {

  // Envia token JWT para autenticar peticiones
  return {

    'Content-Type': 'application/json',

    Authorization:
      `Bearer ${localStorage.getItem('token')}`

  };

}

// Para peticiones con FormData (subida de archivos): sin Content-Type,
// el navegador debe fijarlo con el boundary del multipart automáticamente.
function getAuthHeadersMultipart() {
  return {
    Authorization: `Bearer ${localStorage.getItem('token')}`
  };
}

// ==============================
// LOGOUT -- CERRAR SESION
// ==============================

function logout() {

  localStorage.removeItem('token');

  localStorage.removeItem('usuario');

  window.location.href = 'login.html';

}

function cerrarSesion() {
  logout();
}

// =====================================
// CARGA DIFERIDA DE MÓDULOS JS
// =====================================

const _modulosCargados = new Set();

function cargarModulo(src) {
  return new Promise((resolve, reject) => {
    if (_modulosCargados.has(src)) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => { _modulosCargados.add(src); resolve(); };
    s.onerror = () => reject(new Error(`No se pudo cargar: ${src}`));
    document.body.appendChild(s);
  });
}

// =====================================
// CACHÉ DE RESPUESTAS API (localStorage)
// =====================================

const API_CACHE_TTL = 5 * 60 * 1000;

function obtenerCacheApi(clave) {
  try {
    const item = localStorage.getItem(`apicache_${clave}`);
    if (!item) return null;
    const { ts, data } = JSON.parse(item);
    if (Date.now() - ts > API_CACHE_TTL) { localStorage.removeItem(`apicache_${clave}`); return null; }
    return data;
  } catch { return null; }
}

function guardarCacheApi(clave, data) {
  try { localStorage.setItem(`apicache_${clave}`, JSON.stringify({ ts: Date.now(), data })); } catch {}
}

function invalidarCacheApi(clave) {
  localStorage.removeItem(`apicache_${clave}`);
}

// =====================================
// AUTO-CIERRE POR EXPIRACIÓN DE TOKEN
// =====================================

let _sesionCerrandose = false;

function decodificarJwt(token) {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch { return null; }
}

function cerrarSesionPorExpiracion() {
  if (_sesionCerrandose) return;

  // Sin conexión no se fuerza el cierre: el servidor igual valida el token
  // en cada request real (authMiddleware), así que no hay riesgo de seguridad
  // en esperar. Cerrar sesión localmente sin señal dejaría a quien está
  // escaneando sin forma de volver a entrar hasta recuperar cobertura
  // (ej. viaje anual con zonas de mala señal por varios días).
  if (navigator.onLine === false) return;

  _sesionCerrandose = true;
  localStorage.removeItem('token');
  localStorage.removeItem('usuario');
  sessionStorage.setItem('sesion_expirada', '1');
  window.location.href = 'login.html';
}

function verificarExpiracionToken() {
  const token = localStorage.getItem('token');
  if (!token) return;
  const payload = decodificarJwt(token);
  if (!payload?.exp) return;
  const msRestantes = payload.exp * 1000 - Date.now();
  if (msRestantes <= 0) { cerrarSesionPorExpiracion(); return; }
  setTimeout(cerrarSesionPorExpiracion, msRestantes);
}

// Si el token venció mientras no había señal, se revisa de nuevo apenas vuelve la conexión
window.addEventListener('online', verificarExpiracionToken);

// Interceptor global: cierra sesión automáticamente si el servidor devuelve 401
(function interceptarFetch() {
  const fetchOriginal = window.fetch;
  window.fetch = async function(...args) {
    const response = await fetchOriginal.apply(this, args);
    if (response.status === 401) cerrarSesionPorExpiracion();
    return response;
  };
})();

// =====================================
// MOSTRAR USUARIO AUTENTICADO
// =====================================

function mostrarUsuario() {

  const usuario =
    JSON.parse(
      localStorage.getItem('usuario')
    );

  if (!usuario) {
    return;
  }

  const config =
    window.APP_CONFIG || {};

  const rolesVisuales =
    config.rolesVisuales || {
      admin: 'Administrador',
      tesorero: 'Tesorero',
      entrenador: 'Encargado'
    };

  const rolVisual =
    usuario.rol_nombre || rolesVisuales[usuario.rol] || usuario.rol;

  const usuarioLogeado =
    document.getElementById('usuario_logeado');

  if (usuarioLogeado) {

    usuarioLogeado.innerText =
      `${usuario.usuario} (${rolVisual})`;

  }

  document.getElementById('btn_soporte_usuarios')
    ?.classList.toggle('d-none', !usuario.es_soporte);

  // Registro de actividad: solo los roles admin y secretaria (exactos) y la cuenta de soporte.
  document.getElementById('btn_auditoria')
    ?.classList.toggle('d-none', !(['admin', 'secretaria'].includes(usuario.rol) || usuario.es_soporte));

}

/// =====================================
// CONTROL VISUAL DE MODULOS POR ROL
// =====================================

function ocultarPorTitulo(texto) {
  document.querySelectorAll('h2').forEach(titulo => {
    if (titulo.textContent.trim() === texto) {
      const contenedor = titulo.closest('.module-section') || titulo.parentElement;

      if (contenedor) {
        contenedor.style.display = 'none';
      }
    }
  });
}

function ocultarSelector(selector) {
  document
    .querySelectorAll(selector)
    .forEach(elemento => {
      elemento.style.display = 'none';
    });
}

function ocultarElemento(id) {
  const elemento = document.getElementById(id);

  if (elemento) {
    elemento.style.display = 'none';
  }
}

function multasHabilitadas() {
  return window.APP_CONFIG?.multas?.habilitadas !== false;
}

// Con las multas deshabilitadas (APP_CONFIG.multas) desaparecen de todo el
// panel: subpestaña, tarjeta del dashboard y columna de Estado Financiero.
function aplicarMultasDeshabilitadas() {
  if (multasHabilitadas()) return;

  document.getElementById('nav_subtab_multas')?.classList.add('d-none');
  ['subtab_multas', 'card_dashboard_multas', 'th_finanzas_multas'].forEach(ocultarElemento);

  const tituloGrafico = document.querySelector('#grafico_multas_wrapper h5');
  if (tituloGrafico) tituloGrafico.textContent = 'Cuotas por Bloque';
}

function aplicarRolesFrontend() {
  const usuario = JSON.parse(
    localStorage.getItem('usuario')
  );

  if (!usuario) return;

  const rol = obtenerRolActual();

  if (rol === 'admin') {
    return;
  }

  if (rol === 'tesorero') {
  // El tesorero toma asistencia: no se ocultan scanner, actividades ni asistencias
  ocultarElemento('modulo_personas');

  document
    .querySelectorAll('#tabla_personas button')
    .forEach(btn => {
      btn.style.display = 'none';
    });
}

  if (rol === 'entrenador') {
    ocultarSelector('.nav-multas');
    ocultarSelector('.nav-finanzas');

    ['modulo_personas',
      'modulo_multas',
      'modulo_finanzas',
      'modulo_pagos',
      'tabla_pagos_wrapper',
      'card_dashboard_multas',
      'card_dashboard_pagado',
      'card_dashboard_deuda',
      'grafico_multas_wrapper',
      'grafico_deuda_wrapper',
      'titulo_multas',
      'titulo_finanzas',
      'titulo_pagos'
    ].forEach(ocultarElemento);

    document
      .querySelectorAll('#tabla_personas button')
      .forEach(btn => {
      btn.style.display = 'none';
    });
  }

  const btnGenerarCuotas =
    document.getElementById('btn_generar_cuotas');

  if (
    btnGenerarCuotas &&
    rol !== 'admin' &&
    rol !== 'tesorero'
  ) {
    btnGenerarCuotas.style.display = 'none';
  }

  if (rol === 'tesorero' || rol === 'entrenador') {
  document
    .querySelectorAll('#tabla_personas button')
    .forEach(btn => {
      btn.style.display = 'none';
    });
  }

}

// =====================================
// FORMATEAR FECHAS
// =====================================

function formatearFecha(fecha) {

  if (!fecha) {

    return '';

  }

  // Acepta 'YYYY-MM-DD', 'YYYY-MM-DDTHH:MM:SS' y 'YYYY-MM-DD HH:MM:SS' (DATETIME de MySQL)
  const fechaLimpia =
    String(fecha).split(/[T ]/)[0];

  const partes =
    fechaLimpia.split('-');

  if (partes.length !== 3) {

    return fechaLimpia;

  }

  const anio =
    partes[0];

  const mes =
    partes[1];

  const dia =
    partes[2];

  return `${dia}-${mes}-${anio}`;

}

// =====================================
// APLICAR CONFIGURACION VISUAL
// =====================================

function aplicarConfiguracionVisual() {

  const config =
    window.APP_CONFIG || {};

  const producto =
    config.producto || {};

  const cliente =
    config.cliente || {};

  const nombreSistema =
    producto.nombre || 'NexoComunidad';

  const nombreCliente =
    cliente.nombre || nombreSistema;

  document.querySelectorAll('[data-config="producto.nombre"]')
    .forEach(elemento => {
      elemento.innerText = nombreSistema;
    });

  document.querySelectorAll('[data-config="cliente.nombre"]')
    .forEach(elemento => {
      elemento.innerText = nombreCliente;
    });

      document.querySelectorAll('[data-config-img="cliente.logo"]')
    .forEach(elemento => {
      if (cliente.logo) {
        elemento.src = cliente.logo;
        elemento.alt = nombreCliente;
      }
    });

      document.title =
    `${nombreCliente} | ${nombreSistema}`;

      const obtenerValorConfig = ruta => {

    return ruta
      .split('.')
      .reduce(
        (actual, clave) => actual && actual[clave],
        config
      );

  };

  document.querySelectorAll('[data-config-text]')
    .forEach(elemento => {

      const texto =
        obtenerValorConfig(
          elemento.dataset.configText
        );

      if (texto) {
        elemento.innerText = texto;
      }

    });

  document.querySelectorAll('[data-config-placeholder]')
    .forEach(elemento => {

      const texto =
        obtenerValorConfig(
          elemento.dataset.configPlaceholder
        );

      if (texto) {
        elemento.placeholder = texto;
      }

    });

}

function formatearMonto(valor) {
  const monto =
    Number(valor || 0);

  return new Intl.NumberFormat(
    'es-CL',
    {
      style: 'currency',
      currency: 'CLP',
      maximumFractionDigits: 0
    }
  ).format(monto);
}

function crearBadge(texto, clase) {
  return `<span class="badge ${clase}">${texto}</span>`;
}

function obtenerBadgeAsistencia(estado) {
  const badges = {
    presente: crearBadge('Presente', 'bg-success'),
    atrasado: crearBadge('Atrasado', 'bg-warning text-dark'),
    ausente: crearBadge('Ausente', 'bg-danger'),
    justificado: crearBadge('Justificado', 'bg-info text-dark'),
    licencia_medica: crearBadge('Licencia médica', 'bg-info text-dark'),
    vestimenta_distinta: crearBadge('Vestimenta distinta', 'badge-vestimenta'),
    retiro_sin_aviso: crearBadge('Retiro sin aviso', 'bg-dark')
  };

  return badges[estado] || crearBadge('Sin estado', 'bg-secondary');
}

function obtenerBadgeCuota(estado) {
  const badges = {
    pagado: crearBadge('Pagado', 'bg-success'),
    vencido: crearBadge('Vencido', 'bg-danger'),
    pendiente: crearBadge('Pendiente', 'bg-warning text-dark')
  };

  return badges[estado] || crearBadge('Sin estado', 'bg-secondary');
}

function obtenerBadgeFinanciero(deudaActual) {
  const deuda =
    Number(deudaActual || 0);

  if (deuda === 0) {
    return crearBadge('AL DIA', 'bg-success');
  }

  if (deuda < 0) {
    return crearBadge(
      `${formatearMonto(Math.abs(deuda))} (A FAVOR)`,
      'bg-primary'
    );
  }

  return crearBadge(
    `Deuda: ${formatearMonto(deuda)}`,
    'bg-danger'
  );
}

function bloquearBoton(id, textoCarga = 'Guardando...') {
  const boton =
    document.getElementById(id);

  if (!boton || boton.disabled) {
    return null;
  }

  const textoOriginal =
    boton.innerText;

  boton.disabled = true;
  boton.innerText = textoCarga;

  return {
    boton,
    textoOriginal
  };
}

function restaurarBoton(estadoBoton, textoFinal) {
  if (!estadoBoton) {
    return;
  }

  estadoBoton.boton.disabled = false;
  estadoBoton.boton.innerText =
    textoFinal || estadoBoton.textoOriginal;
}

// Rol para decidir permisos en pantalla: el rol base (admin/tesorero/entrenador)
// que hereda el rol del usuario (secretaria, director1-3...). Sesiones anteriores
// a los roles nuevos no traen rol_base: se usa el rol tal cual. Sin rol no se
// asume ninguno (antes se asumía 'admin' y mostraba pestañas sin permiso).
function obtenerRolActual() {
  const usuario = JSON.parse(
    localStorage.getItem('usuario')
  );

  return usuario?.rol_base || usuario?.rol || '';
}

// Roles sin permiso de eliminar (director1-3): se ocultan los botones de borrar
// (el servidor igual rechaza cualquier eliminación).
function aplicarPermisoEliminar() {
  const usuario = JSON.parse(localStorage.getItem('usuario') || 'null');
  const puede = usuario?.puede_eliminar !== false;
  document.body.classList.toggle('sin-eliminar', !puede);
}

function formatearFechaHora(fecha) {

  if (!fecha) {
    return '';
  }

  const fechaObjeto =
    new Date(String(fecha).replace(' ', 'T'));

  if (Number.isNaN(fechaObjeto.getTime())) {
    return formatearFecha(fecha);
  }

  const dia =
    String(fechaObjeto.getDate()).padStart(2, '0');

  const mes =
    String(fechaObjeto.getMonth() + 1).padStart(2, '0');

  const anio =
    fechaObjeto.getFullYear();

  const hora =
    String(fechaObjeto.getHours()).padStart(2, '0');

  const minutos =
    String(fechaObjeto.getMinutes()).padStart(2, '0');

  return `${dia}-${mes}-${anio} ${hora}:${minutos}`;

}
