// Interfaz de integrantes: formulario, validaciones, filtros, estados y tabla de personas.
// =====================================
// VARIABLES GLOBALES PERSONAS
// =====================================

let personaEditando = null;
// Registro original cargado al editar: permite validar SOLO los campos que
// realmente se cambiaron, para que un dato viejo faltante (telefono/fecha) no
// bloquee corregir, por ejemplo, el nombre de un integrante migrado.
let personaOriginal = null;
let personasTabla = [];

// =====================================
// CARGAR PERSONAS EN SELECTORES
// =====================================

function cargarPersonas() {

  const cached = obtenerCacheApi('personas');
  const promesa = cached
    ? Promise.resolve(cached)
    : fetch(`${API_URL}/personas`, { headers: getAuthHeaders() })
        .then(res => res.json())
        .then(data => { if (Array.isArray(data)) guardarCacheApi('personas', data); return data; });

  promesa.then(data => {

      // Selectores asistencia y pagos
      const select = document.getElementById('persona_id');

      select.innerHTML =
        '<option value="">Seleccione un integrante</option>';


      if (!Array.isArray(data)) {
        mostrarAlerta(
        data.mensaje || 'No se pudieron cargar los integrantes',
        'warning'
        );
        return;
      }

      data.forEach(persona => {

        const option = document.createElement('option');

        option.value = persona.id;
        option.textContent = `${persona.nombres} ${persona.apellido_paterno} ${persona.apellido_materno || ''}`;

        if ((persona.estado || 'activo') === 'activo') {
          select.appendChild(option);
        }

      });

      // Pagos: incluye honorarios (exentos de cuotas, pero pueden pagar trajes y otros extras)
      cargarOpcionesPersonaPago(data);

    })
    .catch(err => console.error(err));

}

// =====================================
// CREAR / ACTUALIZAR PERSONAS
// =====================================

  function crearPersona() {

  const data = {

    rut:
      document.getElementById('rut').value,

    nombres:
      document.getElementById('nombres').value,

    apellido_paterno:
      document.getElementById(
        'apellido_paterno'
      ).value,

    apellido_materno:
      document.getElementById(
        'apellido_materno'
      ).value,

    email:
      document.getElementById('email').value,

    telefono:
      document.getElementById(
      'telefono'
    ).value,

    fecha_nacimiento:
      document.getElementById(
      'fecha_nacimiento'
    ).value,

    fecha_ingreso:
      document.getElementById('fecha_ingreso').value || null,

    bloque:
      document.getElementById('bloque').value,

    sexo:
      document.getElementById('sexo').value || null,

    direccion:
      document.getElementById('direccion').value,

    nombre_apoderado:
      document.getElementById('nombre_apoderado').value,

    telefono_apoderado:
      document.getElementById('telefono_apoderado').value,

    rut_apoderado:
      document.getElementById('rut_apoderado').value,

    observacion:
      document.getElementById('observacion').value,

    bautizo: document.getElementById('bautizo').checked,
    comunion: document.getElementById('comunion').checked,
    confirmacion: document.getElementById('confirmacion').checked,

    estado:
      document.getElementById(
        'persona_estado'
      ).value,

    es_honorario:
      document.getElementById('es_honorario').checked,

  };

  // =====================================
  // VALIDACIONES FRONTEND PERSONAS
  // =====================================

const errorValidacion = validarPersonaFrontend(
  data,
  personaEditando ? personaOriginal : null
);

if (errorValidacion) {
  mostrarAlerta(errorValidacion, 'warning');
  return;
}

  let url = `${API_URL}/personas`;

  let method = 'POST';

  // Si existe personaEditando,
  // se actualiza registro existente
  if (personaEditando) {

    url =
      `${API_URL}/personas/${personaEditando}`;

    method = 'PUT';

  }

  fetch(url, {

    method: method,

    headers: getAuthHeaders(),

    body: JSON.stringify(data)

  })

  .then(async res => {
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(
      data.mensaje || 'No se pudo guardar el integrante'
    );
  }

  return data;
})
.then(data => {

    const mensaje =
  data.mensaje || 'Integrante guardado correctamente';

mostrarAlerta(
  mensaje,
  'success'
);

const respuestaPersona =
  document.getElementById('respuesta_persona');

if (respuestaPersona) {
  respuestaPersona.innerText = mensaje;
}

    personaEditando = null;
    personaOriginal = null;

    document.getElementById(
      'btn_guardar_persona'
    ).innerText = 'Guardar Integrante';

    // Limpia formulario después guardar
    document.getElementById('rut').value = '';

document.getElementById(
  'nombres'
).value = '';

document.getElementById(
  'apellido_paterno'
).value = '';

document.getElementById(
  'apellido_materno'
).value = '';

document.getElementById(
  'email'
).value = '';

document.getElementById(
  'telefono'
).value = '';

document.getElementById(
  'fecha_nacimiento'
).value = '';

document.getElementById('fecha_ingreso').value = '';
document.getElementById('bloque').value = '';
document.getElementById('sexo').value = '';
document.getElementById('direccion').value = '';
document.getElementById('nombre_apoderado').value = '';
document.getElementById('telefono_apoderado').value = '';
document.getElementById('rut_apoderado').value = '';
document.getElementById('observacion').value = '';
document.getElementById('bautizo').checked = false;
document.getElementById('comunion').checked = false;
document.getElementById('confirmacion').checked = false;

document.getElementById(
  'persona_estado'
).value = 'activo';

document.getElementById('es_honorario').checked = false;

// Refresca selectores y tabla personas
    invalidarCacheApi('personas');
    cargarPersonas();

    cargarTablaPersonas();

  })

  .catch(err => {
  console.error(err);
  mostrarAlerta(
    err.message || 'No se pudo guardar el integrante',
    'danger'
  );
});

}

  // =====================================
  // CARGAR TABLA PERSONAS
  // =====================================

  function cargarTablaPersonas() {

  const cached = obtenerCacheApi('personas');
  const promesa = cached
    ? Promise.resolve(cached)
    : fetch(`${API_URL}/personas`, { headers: getAuthHeaders() })
        .then(res => res.json())
        .then(data => { if (Array.isArray(data)) guardarCacheApi('personas', data); return data; });

  promesa.then(data => {

    if (!Array.isArray(data)) {
      mostrarAlerta(
      data.mensaje || 'No se pudo cargar la tabla de integrantes',
      'warning'
      );
      return;
    }

    personasTabla = data;

    renderizarTablaPersonas(
      filtrarPersonas(obtenerTerminoBusquedaPersonas())
    );

    // Asistencia por bloque del dashboard compara contra los integrantes activos:
    // si las asistencias llegaron antes, se recalcula con los integrantes ya cargados.
    // Lo mismo con el indicador de asistentes del lector QR.
    if (typeof asistenciasTabla !== 'undefined' && asistenciasTabla.length) {
      actualizarVistaAsistenciaDashboard(asistenciasTabla);
      cargarUltimosRegistros();
    }

  })

  .catch(err => console.error(err));

}

function obtenerTerminoBusquedaPersonas() {
  const input =
    document.getElementById('buscar_personas');

  return input ? input.value : '';
}

function normalizarTextoBusqueda(valor) {
  return String(valor || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
}

function coincideBusquedaPersona(persona, busqueda) {
  const textoBusqueda = [
    persona.nombres,
    persona.apellido_paterno,
    persona.apellido_materno,
    persona.rut,
    persona.email,
    persona.telefono,
    persona.bloque
  ].map(normalizarTextoBusqueda).join(' ');

  return textoBusqueda.includes(busqueda);
}

function filtrarPersonas(termino) {
  const busqueda =
    normalizarTextoBusqueda(termino);
  const estado =
    document.getElementById('filtro_estado_personas')?.value || '';
  const soloNuevos =
    document.getElementById('filtro_antiguedad_personas')?.value === 'nuevo';

  return personasTabla.filter(persona =>
    (!estado || (persona.estado || 'activo') === estado) &&
    (!soloNuevos || esIntegranteNuevo(persona.fecha_ingreso)) &&
    (!busqueda || coincideBusquedaPersona(persona, busqueda))
  );
}

function nombreCompletoPersona(persona) {
  return [persona.nombres, persona.apellido_paterno, persona.apellido_materno]
    .filter(Boolean).join(' ');
}

// Los bloques mantienen el orden de siempre (comparación del texto en minúsculas),
// con "Sin bloque" al final; dentro de cada bloque, los integrantes van en orden
// alfabético por el nombre tal como se muestra en la tabla (nombres y apellidos).
// Los "Nuevos por asignar" (bloque doble) van juntos en su propio grupo.
function grupoBloquePersona(persona) {
  return esBloquePorAsignar(persona.bloque) ? GRUPO_NUEVOS_POR_ASIGNAR : (persona.bloque || '');
}

function celdaBloquePersona(persona) {
  if (!esBloquePorAsignar(persona.bloque)) return escaparHtml(persona.bloque || '');
  return `<span class="badge bg-warning text-dark me-1" title="Elegir el bloque definitivo en Editar">Por asignar</span>${escaparHtml(persona.bloque)}`;
}

function ordenarPorBloqueYNombre(personas) {
  return [...personas].sort((a, b) => {
    const bloqueA = grupoBloquePersona(a).toLowerCase();
    const bloqueB = grupoBloquePersona(b).toLowerCase();
    if (!bloqueA !== !bloqueB) return bloqueA ? -1 : 1;
    if (bloqueA !== bloqueB) return bloqueA.localeCompare(bloqueB, 'es');
    return nombreCompletoPersona(a).localeCompare(nombreCompletoPersona(b), 'es', { sensitivity: 'base' });
  });
}

// Fila separadora de bloque. El texto va en un span fijo a la izquierda para que
// no se pierda al desplazar la tabla horizontalmente.
function filaSeparadorBloque(bloque, columnas) {
  return `
    <tr class="tabla-bloque-header">
      <td colspan="${columnas}"><span class="bloque-header-texto"><i class="bi bi-people-fill me-2"></i>${escaparHtml(bloque || 'Sin bloque')}</span></td>
    </tr>`;
}

function renderizarTablaPersonas(personas) {
  const tabla =
    document.getElementById('tabla_personas');

  tabla.innerHTML = '';

  if (personas.length === 0) {
    tabla.innerHTML = `
      <tr>
        <td colspan="13" class="text-center text-muted">
          No se encontraron integrantes
        </td>
      </tr>
    `;
    return;
  }

  let bloqueActual = null;
  const filas = [];

  ordenarPorBloqueYNombre(personas).forEach(persona => {
    const bloquePersona = grupoBloquePersona(persona);
    if (bloquePersona !== bloqueActual) {
      bloqueActual = bloquePersona;
      filas.push(filaSeparadorBloque(bloquePersona, 13));
    }
    const dir = persona.direccion || '';
    filas.push(`
      <tr>
        <td class="td-nombre col-fija" data-label="Nombre Completo">${persona.nombres} ${persona.apellido_paterno} ${persona.apellido_materno || ''}
          ${esIntegranteNuevo(persona.fecha_ingreso) ? '<span class="badge bg-success ms-1">Nuevo</span>' : ''}</td>
        <td class="col-fija-2" data-label="RUT">${persona.rut || ''}</td>
        <td data-label="Bloque">${celdaBloquePersona(persona)}</td>
        <td data-label="Sexo">${persona.sexo || ''}</td>
        <td data-label="Email">${escaparHtml(persona.email || '')}</td>
        <td data-label="Teléfono">${persona.telefono || ''}</td>
        <td data-label="Dirección" title="${dir}">${dir ? dir.substring(0, 25) + (dir.length > 25 ? '…' : '') : ''}</td>
        <td data-label="F. Nacimiento">${persona.fecha_nacimiento ? formatearFecha(persona.fecha_nacimiento) : ''}</td>
        <td data-label="F. Ingreso">${persona.fecha_ingreso ? formatearFecha(persona.fecha_ingreso) : ''}</td>
        <td data-label="Apoderado">${persona.nombre_apoderado || ''}</td>
        <td data-label="Tel. Apoderado">${persona.telefono_apoderado || ''}</td>
        <td class="td-estado" data-label="Estado">
          ${obtenerBadgeEstadoPersona(persona.estado)}
          ${persona.es_honorario ? '<span class="badge bg-info text-dark ms-1">Honorario</span>' : ''}
        </td>
        <td class="td-acciones text-nowrap" data-label="Acciones">
          <div class="btn-group btn-group-sm" role="group" aria-label="Acciones">
            <button type="button" class="btn btn-outline-warning" title="Editar" aria-label="Editar"
              onclick="editarPersona(${persona.id})">&#9998;</button>
            <button type="button" class="btn btn-outline-danger" title="Eliminar" aria-label="Eliminar"
              onclick='eliminarPersona(${persona.id})'>&times;</button>
          </div>
        </td>
      </tr>`);
  });

  tabla.innerHTML = filas.join('');

}

function configurarBuscadorPersonas() {
  const input =
    document.getElementById('buscar_personas');

  if (!input) {
    return;
  }

  const aplicarFiltros = () =>
    renderizarTablaPersonas(
      filtrarPersonas(input.value)
    );

  input.addEventListener('input', aplicarFiltros);
  document.getElementById('filtro_estado_personas')
    ?.addEventListener('change', aplicarFiltros);
  document.getElementById('filtro_antiguedad_personas')
    ?.addEventListener('change', aplicarFiltros);
}

// =====================================
// INTEGRANTES RETIRADOS (HISTÓRICO)
// =====================================

let retiradosTabla = [];

function cargarTablaRetirados() {
  const tabla = document.getElementById('tabla_retirados');
  if (!tabla) return;

  tabla.innerHTML = '<tr><td colspan="11" class="text-center text-muted">Cargando...</td></tr>';

  fetch(`${API_URL}/personas/retirados`, { headers: getAuthHeaders() })
    .then(async res => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data)) {
        throw new Error(data.mensaje || 'No se pudo cargar el histórico de retirados');
      }
      return data;
    })
    .then(data => {
      retiradosTabla = data;
      renderizarTablaRetirados();
    })
    .catch(err => {
      console.error(err);
      tabla.innerHTML = `<tr><td colspan="11" class="text-center text-danger">${escaparHtml(err.message)}</td></tr>`;
    });
}

function renderizarTablaRetirados() {
  const tabla = document.getElementById('tabla_retirados');
  const busqueda = normalizarTextoBusqueda(document.getElementById('buscar_retirados')?.value);
  const retirados = busqueda
    ? retiradosTabla.filter(persona => coincideBusquedaPersona(persona, busqueda))
    : retiradosTabla;

  // La ficha de historial financiero solo la ven admin y tesorero.
  const verHistorial = ['admin', 'tesorero'].includes(obtenerRolActual());
  document.getElementById('th_retirados_historial')?.classList.toggle('d-none', !verHistorial);
  // Reintegrar: mismos roles que crean integrantes (rol base admin).
  const puedeReintegrar = obtenerRolActual() === 'admin';
  document.getElementById('th_retirados_reintegrar')?.classList.toggle('d-none', !puedeReintegrar);
  const columnas = 10 + (verHistorial ? 1 : 0) + (puedeReintegrar ? 1 : 0);

  const total = document.getElementById('total_retirados');
  if (total) {
    total.textContent = `${retirados.length} integrante(s) retirado(s)`;
  }

  if (retirados.length === 0) {
    tabla.innerHTML = `<tr><td colspan="${columnas}" class="text-center text-muted">No hay integrantes retirados</td></tr>`;
    return;
  }

  let bloqueActual = null;
  const filas = [];

  ordenarPorBloqueYNombre(retirados).forEach(persona => {
    const bloquePersona = grupoBloquePersona(persona);
    if (bloquePersona !== bloqueActual) {
      bloqueActual = bloquePersona;
      filas.push(filaSeparadorBloque(bloquePersona, columnas));
    }
    filas.push(`
      <tr>
        <td class="col-fija">${escaparHtml(nombreCompletoPersona(persona))}
          ${persona.es_honorario ? '<span class="badge bg-info text-dark ms-1">Honorario</span>' : ''}</td>
        <td class="col-fija-2">${escaparHtml(persona.rut || '')}</td>
        <td>${escaparHtml(persona.bloque || '')}</td>
        <td>${escaparHtml(persona.sexo || '')}</td>
        <td>${escaparHtml(persona.email || '')}</td>
        <td>${escaparHtml(persona.telefono || '')}</td>
        <td>${persona.fecha_nacimiento ? formatearFecha(persona.fecha_nacimiento) : ''}</td>
        <td>${persona.fecha_ingreso ? formatearFecha(persona.fecha_ingreso) : ''}</td>
        <td>${persona.fecha_retiro ? formatearFechaHora(persona.fecha_retiro) : '<span class="text-muted">—</span>'}</td>
        <td>${escaparHtml(persona.observacion || '')}</td>
        ${verHistorial ? `
        <td class="text-center">
          <button type="button" class="btn btn-sm btn-outline-primary" title="Ver historial" aria-label="Ver historial"
            onclick="verHistorialFinanciero(${Number(persona.id)})"><i class="bi bi-journal-text"></i></button>
        </td>` : ''}
        ${puedeReintegrar ? `
        <td class="text-center">
          <button type="button" class="btn btn-sm btn-outline-success" title="Reintegrar" aria-label="Reintegrar"
            onclick="reintegrarPersona(${Number(persona.id)})"><i class="bi bi-person-check"></i></button>
        </td>` : ''}
      </tr>`);
  });

  tabla.innerHTML = filas.join('');
}

// Vuelve a activo con su ficha e historial (incluida la deuda que tenía); el
// servidor le genera las cuotas de la temporada vigente que le falten.
function reintegrarPersona(id) {
  const persona = retiradosTabla.find(p => Number(p.id) === Number(id));
  const nombre = persona ? nombreCompletoPersona(persona) : 'el integrante';

  mostrarConfirmacion(
    `¿Reintegrar a ${nombre}? Vuelve como activo con su historial completo y se le generan las cuotas de la temporada vigente.`,
    () => {
      fetch(`${API_URL}/personas/${Number(id)}/reintegrar`, {
        method: 'PATCH',
        headers: getAuthHeaders()
      })
        .then(async res => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.mensaje || 'No se pudo reintegrar al integrante');
          return data;
        })
        .then(data => {
          mostrarAlerta(data.mensaje, 'success');
          invalidarCacheApi('personas');
          cargarTablaRetirados();
          cargarTablaPersonas();
          cargarPersonas();
        })
        .catch(err => mostrarAlerta(err.message, 'danger'));
    }
  );
}

function configurarTablaRetirados() {
  document.querySelector('[href="#subtab_retirados"]')
    ?.addEventListener('shown.bs.tab', cargarTablaRetirados);
  document.getElementById('buscar_retirados')
    ?.addEventListener('input', renderizarTablaRetirados);
}

// =====================================
// EDITAR PERSONAS
// =====================================

function editarPersona(id) {

  // Se busca la persona en la lista ya cargada (antes se pasaba el objeto
  // completo serializado dentro del onclick, lo que rompía el botón de editar
  // cuando algún dato tenía una comilla simple, p. ej. una dirección con
  // "O'Higgins"). Ahora el HTML solo lleva el id.
  const persona = personasTabla.find(p => String(p.id) === String(id));
  if (!persona) {
    mostrarAlerta('No se encontró el integrante a editar', 'warning');
    return;
  }

  // Activa modo edición persona
  personaEditando = persona.id;
  personaOriginal = persona;

  document.getElementById('rut').value =
    persona.rut || '';

  document.getElementById('nombres').value =
    persona.nombres || '';

  document.getElementById(
    'apellido_paterno'
  ).value =
    persona.apellido_paterno || '';

  document.getElementById(
    'apellido_materno'
  ).value =
    persona.apellido_materno || '';

  document.getElementById('email').value =
    persona.email || '';

  document.getElementById('telefono').value =
  persona.telefono || '';

  document.getElementById(
    'fecha_nacimiento'
    ).value =
    persona.fecha_nacimiento
    ? persona.fecha_nacimiento.split('T')[0]
  : '';

  document.getElementById('fecha_ingreso').value =
    persona.fecha_ingreso
      ? persona.fecha_ingreso.split('T')[0]
      : '';

  document.getElementById('bloque').value =
    persona.bloque || '';

  document.getElementById('sexo').value =
    persona.sexo || '';

  document.getElementById('direccion').value =
    persona.direccion || '';

  document.getElementById('nombre_apoderado').value =
    persona.nombre_apoderado || '';

  document.getElementById('telefono_apoderado').value =
    persona.telefono_apoderado || '';

  document.getElementById('rut_apoderado').value =
    persona.rut_apoderado || '';

  document.getElementById('observacion').value =
    persona.observacion || '';

  document.getElementById('bautizo').checked = !!persona.bautizo;
  document.getElementById('comunion').checked = !!persona.comunion;
  document.getElementById('confirmacion').checked = !!persona.confirmacion;

  document.getElementById(
    'persona_estado'
  ).value = persona.estado || 'activo';

  document.getElementById('es_honorario').checked = !!persona.es_honorario;

  document.getElementById(
    'btn_guardar_persona'
  ).innerText = 'Actualizar Integrante';

  actualizarVisibilidadApoderado();

  irAFormulario('#subtab_form_persona');
}

function actualizarVisibilidadApoderado() {
  const fechaInput = document.getElementById('fecha_nacimiento');
  const bloque = document.getElementById('bloque_apoderado');
  if (!fechaInput || !bloque) return;
  const edad = calcularEdad(fechaInput.value);
  // calcularEdad devuelve '' si no hay fecha — usar typeof para evitar falso positivo
  if (typeof edad === 'number' && edad < 18) {
    bloque.classList.remove('d-none');
  } else {
    bloque.classList.add('d-none');
  }
}

// =====================================
// ELIMINAR PERSONAS
// =====================================

function eliminarPersona(id) {

  mostrarConfirmacion(
    'Esta acción eliminará el integrante seleccionado. ¿Deseas continuar?',
    () => ejecutarEliminarPersona(id)
  );

}

function ejecutarEliminarPersona(id) {

  fetch(
    `${API_URL}/personas/${id}`,
    {
      method: 'DELETE',
      headers: getAuthHeaders()
    }
  )

  .then(res => res.json())

  .then(data => {

    mostrarAlerta(data.mensaje, 'warning');

    invalidarCacheApi('personas');
    cargarTablaPersonas();
    cargarPersonas();

  })

  .catch(err => console.error(err));

}

// =====================================
// CALCULAR EDAD
// =====================================

function calcularEdad(fechaNacimiento) {

  if (!fechaNacimiento) {

    return '';

  }

  const hoy =
    new Date();

  const nacimiento =
    new Date(fechaNacimiento);

  let edad =
    hoy.getFullYear() -
    nacimiento.getFullYear();

  const mes =
    hoy.getMonth() -
    nacimiento.getMonth();

  if (
    mes < 0 ||
    (
      mes === 0 &&
      hoy.getDate() < nacimiento.getDate()
    )
  ) {

    edad--;

  }

  return edad;

}

// =====================================
// CALCULAR CATEGORÍA
// =====================================

function calcularCategoria(fechaNacimiento) {

  const edad =
    calcularEdad(fechaNacimiento);

  if (edad === '') {

    return 'Fecha requerida';

  }

  if (edad <= 8) return 'Sub-8';

  if (edad <= 10) return 'Sub-10';

  if (edad <= 12) return 'Sub-12';

  if (edad <= 15) return 'Sub-15';

  if (edad <= 18) return 'Sub-18';

  if (edad <= 39) return 'Adulto';

  return 'Senior';

}

// "Nuevo": ingresó entre septiembre y diciembre del último septiembre; sigue
// siéndolo hasta fines de agosto (misma regla que /dashboard).
function esIntegranteNuevo(fechaIngreso) {
  if (!fechaIngreso) return false;

  const [anio, mes] =
    String(fechaIngreso).split('T')[0].split('-').map(Number);
  if (!anio || !mes) return false;

  const hoy = new Date();
  const anioIngresos =
    hoy.getMonth() >= 8 ? hoy.getFullYear() : hoy.getFullYear() - 1;
  return anio === anioIngresos && mes >= 9;
}

function obtenerBadgeEstadoPersona(estado) {
  const valor =
    estado || 'activo';

  if (valor === 'receso') {
    return '<span class="badge bg-info text-dark">Receso</span>';
  }

  if (valor === 'inactivo') {
    return '<span class="badge bg-warning text-dark">Inactivo</span>';
  }

  return '<span class="badge bg-success">Activo</span>';
}

function limpiarRutFrontend(rut) {
  return String(rut || '').replace(/\./g, '').replace(/-/g, '').trim().toUpperCase();
}

function validarRutFrontend(rut) {
  const limpio = limpiarRutFrontend(rut);

  if (!/^[0-9]{7,8}[0-9K]$/.test(limpio)) {
    return false;
  }

  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  let suma = 0;
  let multiplicador = 2;

  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * multiplicador;
    multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
  }

  const resto = 11 - (suma % 11);
  const dvEsperado = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);

  return dv === dvEsperado;
}

function validarNombreFrontend(valor) {
  const texto = String(valor || '').trim().replace(/\s+/g, ' ');
  return texto.length >= 2 && /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s'-]+$/.test(texto);
}

function validarEmailFrontend(email) {
  if (!email) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Celular chileno: 9XXXXXXXX o 569XXXXXXXX, con o sin '+', espacios o guiones.
// El backend lo guarda siempre como +569XXXXXXXX (normalizarCelular).
function validarTelefonoFrontend(telefono) {
  const digitos = String(telefono || '').replace(/\D/g, '');
  return /^(9|569)[0-9]{8}$/.test(digitos);
}

function validarFechaNacimientoFrontend(fecha) {
  if (!fecha) return false;

  const nacimiento = new Date(fecha);
  const hoy = new Date();

  if (Number.isNaN(nacimiento.getTime())) {
    return false;
  }

  return nacimiento <= hoy;
}

// En edición (original presente) solo se valida un campo si realmente cambió
// respecto al registro cargado. Así un dato antiguo faltante o mal formateado
// (telefono/fecha de integrantes migrados) no impide corregir otros campos.
// En alta (original null) se valida todo.
function validarPersonaFrontend(data, original) {
  const sinCambio = campo => {
    if (!original) return false;
    let a = data[campo];
    let b = original[campo];
    if (campo === 'fecha_nacimiento') {
      a = String(a == null ? '' : a).substring(0, 10);
      b = String(b == null ? '' : b).substring(0, 10);
    }
    return String(a == null ? '' : a).trim() === String(b == null ? '' : b).trim();
  };

  if (!sinCambio('rut') && !validarRutFrontend(data.rut)) {
    return 'Ingrese un RUT chileno válido';
  }

  if (!sinCambio('nombres') && !validarNombreFrontend(data.nombres)) {
    return 'Ingrese nombres válidos';
  }

  if (!sinCambio('apellido_paterno') && !validarNombreFrontend(data.apellido_paterno)) {
    return 'Ingrese un apellido paterno válido';
  }

  if (
    !sinCambio('apellido_materno') &&
    data.apellido_materno &&
    !validarNombreFrontend(data.apellido_materno)
  ) {
    return 'Ingrese un apellido materno válido';
  }

  if (!sinCambio('email') && !validarEmailFrontend(data.email)) {
    return 'Ingrese un email válido';
  }

  if (!sinCambio('telefono') && !validarTelefonoFrontend(data.telefono)) {
    return 'Ingrese un celular válido (ej. +56912345678)';
  }

  if (
    !sinCambio('telefono_apoderado') &&
    data.telefono_apoderado &&
    !validarTelefonoFrontend(data.telefono_apoderado)
  ) {
    return 'Ingrese un celular de apoderado válido (ej. +56912345678)';
  }

  if (!sinCambio('fecha_nacimiento') && !validarFechaNacimientoFrontend(data.fecha_nacimiento)) {
    return 'Ingrese una fecha de nacimiento válida';
  }

  if (!['activo', 'receso'].includes(data.estado || 'activo')) {
    return 'Seleccione un estado de integrante valido';
  }

  return null;
}

document.addEventListener('DOMContentLoaded', () => {
  const fechaInput = document.getElementById('fecha_nacimiento');
  if (fechaInput) {
    fechaInput.addEventListener('change', actualizarVisibilidadApoderado);
  }
});
