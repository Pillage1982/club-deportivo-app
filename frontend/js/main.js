// Orquestador frontend: inicia la aplicación, aplica permisos por rol, precarga datos y controla sesión/navegación.
// ==============================
// CARGAR DATOS AL INICIAR
// ==============================

window.onload = () => {

  const token = localStorage.getItem('token');

  if (!token) {

    window.location.href = 'login.html';

    return;

  }

  const rol = obtenerRolActual();

  const puedeVerOperacion = rol === 'admin' || rol === 'entrenador';

  // El tesorero también toma asistencia (scanner, actividades, asistencias, sin asignar)
  const puedeTomarAsistencia = puedeVerOperacion || rol === 'tesorero';

  const puedeVerFinanzas  = rol === 'admin' || rol === 'tesorero';

  verificarExpiracionToken();
  aplicarConfiguracionVisual();
  mostrarUsuario();
  aplicarRolesFrontend();
  aplicarRolesTabs();
  aplicarMultasDeshabilitadas();

  // Un solo fetch a /personas — luego ambas funciones usan el caché
  fetch(`${API_URL}/personas`, { headers: getAuthHeaders() })
    .then(res => res.json())
    .then(data => { if (Array.isArray(data)) guardarCacheApi('personas', data); })
    .catch(() => {})
    .finally(() => {
      cargarPersonas();
      cargarTablaPersonas();
    });

  configurarBuscadorPersonas();
  configurarTablaRetirados();
  configurarFiltrosEventos();
  configurarFiltrosPagos();
  configurarSelectorCuotaPago();
  configurarBuscadorPersonaPago();
  actualizarTipoPago(); // oculta la casilla de pago anual (admin todo el año; resto solo en octubre)
  configurarAdjuntarComprobantePago();
  configurarFiltrosDepositos();
  configurarFiltrosCuotas();
  configurarFiltrosFinanzas();
  configurarFiltrosMultas();
  configurarFiltrosAsistencias();
  configurarFiltrosDashboardAsistencia();
  configurarFiltrosGastos();
  configurarFiltrosIngresos();

  if (puedeTomarAsistencia) {
    // Un solo fetch a /eventos — luego ambas funciones usan el caché
    fetch(`${API_URL}/eventos`, { headers: getAuthHeaders() })
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) guardarCacheApi('eventos', data); })
      .catch(() => {})
      .finally(() => {
        cargarEventos();
        cargarTablaEventos();
      });
    cargarAsistencias();
  }

  if (puedeVerOperacion) {
    actualizarBadgeJustificaciones();
    // Solo el contador: la tabla se carga al abrir la pestaña
    fetch(`${API_URL}/justificaciones/postulaciones`, { headers: getAuthHeaders() })
      .then(res => (res.ok ? res.json() : []))
      .then(actualizarBadgePostulaciones)
      .catch(() => {});
  }

  if (puedeVerFinanzas) {
    cargarMultas();
    cargarFinanzas();
    cargarGraficos();
    cargarTablaPagos();
    cargarTablaDepositos();
    cargarCuotas();
    cargarTablaGastos();
    cargarTablaIngresos();
  }

  cargarDashboard();

  // Cargar panel "Sin asignar" cuando se activa ese subtab
  const tabSinEvento = document.querySelector('[href="#subtab_sin_evento"]');
  if (tabSinEvento) {
    tabSinEvento.addEventListener('shown.bs.tab', () => cargarPanelSinEvento());
  }

  // Cargar ranking puntaje cuando se activa ese subtab
  const tabPuntaje = document.querySelector('[href="#subtab_puntaje"]');
  if (tabPuntaje) {
    tabPuntaje.addEventListener('shown.bs.tab', () => {
      cargarTemporadasPuntaje().then(cargarRankingPuntaje);
      configurarBuscadorPuntaje();
      configurarFiltroTemporadaPuntaje();
    });
  }

  const tabFormaciones = document.querySelector('[href="#subtab_formaciones"]');
  if (tabFormaciones) {
    tabFormaciones.addEventListener('shown.bs.tab', () => inicializarFormaciones());
  }

  // Cartas de justificación del Portal del Integrante
  const tabJustificaciones = document.querySelector('[href="#subtab_justificaciones"]');
  if (tabJustificaciones) {
    tabJustificaciones.addEventListener('shown.bs.tab', () => inicializarJustificaciones());
  }

  // Postulaciones a bloques (pestaña propia)
  document.querySelector('[href="#subtab_postulaciones"]')
    ?.addEventListener('shown.bs.tab', () => inicializarPostulaciones());

  // Solicitudes "Súmate a la promesa" del sitio (solo admin)
  if (obtenerRolActual() === 'admin') {
    actualizarBadgeSolicitudes();
    document.querySelector('[href="#subtab_solicitudes"]')
      ?.addEventListener('shown.bs.tab', () => inicializarSolicitudesIngreso());
  }

  // Cargar seguimiento de acceso de socios cuando se activa ese subtab
  const tabAccesoSocios = document.querySelector('[href="#subtab_acceso_socios"]');
  if (tabAccesoSocios) {
    tabAccesoSocios.addEventListener('shown.bs.tab', () => inicializarAccesoSocios());
  }

};

function aplicarRolesTabs() {
  aplicarPermisoEliminar();
  const rol = obtenerRolActual();
  const puedeVerOperacion = rol === 'admin' || rol === 'entrenador';
  const puedeVerFinanzas  = rol === 'admin' || rol === 'tesorero';

  // Acceso Socios administra credenciales (PIN) de todos los integrantes:
  // solo admin, sin importar si además puede ver operación o finanzas.
  if (rol !== 'admin') {
    document.getElementById('nav_subtab_acceso_socios')?.classList.add('d-none');
    document.getElementById('nav_subtab_solicitudes')?.classList.add('d-none');
  }

  if (!puedeVerOperacion && rol !== 'tesorero') {
    document.getElementById('nav_tab_asistencia')?.classList.add('d-none');
    document.getElementById('nav_subtab_eventos')?.classList.add('d-none');
    document.getElementById('nav_subtab_asistencias')?.classList.add('d-none');
    document.getElementById('nav_subtab_sin_evento')?.classList.add('d-none');
  }

  if (!puedeVerOperacion) {
    document.getElementById('nav_subtab_form_evento')?.classList.add('d-none');
    document.getElementById('nav_subtab_justificaciones')?.classList.add('d-none');
    document.getElementById('nav_subtab_postulaciones')?.classList.add('d-none');
    document.getElementById('nav_subtab_puntaje')?.classList.add('d-none');
  }

  if (!puedeVerFinanzas) {
    document.getElementById('nav_subtab_pagos')?.classList.add('d-none');
    document.getElementById('nav_subtab_depositos')?.classList.add('d-none');
    document.getElementById('nav_subtab_multas')?.classList.add('d-none');
    document.getElementById('nav_subtab_finanzas')?.classList.add('d-none');
    document.getElementById('nav_subtab_gastos')?.classList.add('d-none');
    document.getElementById('nav_subtab_ingresos')?.classList.add('d-none');
    document.getElementById('nav_subtab_form_pago')?.classList.add('d-none');
    document.getElementById('nav_subtab_form_gasto')?.classList.add('d-none');
    document.getElementById('nav_subtab_form_ingreso')?.classList.add('d-none');
  }
}
