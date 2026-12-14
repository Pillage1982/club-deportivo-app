// Controlador HTTP de integrantes: normaliza y valida RUT/datos antes de usar personaModel.
const personaModel = require('../models/personaModel');
const cuotaModel = require('../models/cuotaModel');
const saldoFavorService = require('../services/saldoFavorService');
const cuotaIntegracionModel = require('../models/cuotaIntegracionModel');
const { periodosCuotasTemporadaVigente } = require('../utils/estatutoGdcRules');

const {
  limpiarTexto,
  limpiarRut,
  validarRut,
  validarEmail,
  validarNombre,
  normalizarCelular
} = require('../utils/validacionesPersona');

// Celulares en formato único +569XXXXXXXX (pedido del cliente GDC, sep-2026),
// igual que en "Actualizar datos" del Portal del Integrante. Si no es un celular
// válido se deja el texto tal cual para que validarPersona lo rechace.
function normalizarTelefono(telefono) {
  return normalizarCelular(telefono) || limpiarTexto(telefono);
}

function esCelularNormalizado(telefono) {
  return /^\+569[0-9]{8}$/.test(telefono);
}

function validarFechaNacimiento(fecha) {
  if (!fecha) return false;

  const nacimiento = new Date(fecha);
  const hoy = new Date();

  if (Number.isNaN(nacimiento.getTime())) {
    return false;
  }

  return nacimiento <= hoy;
}

function normalizarPersona(data) {
  return {
    rut: limpiarTexto(data.rut),
    nombres: limpiarTexto(data.nombres),
    apellido_paterno: limpiarTexto(data.apellido_paterno),
    apellido_materno: limpiarTexto(data.apellido_materno),
    // Estos 6 campos se agregaron a personaModel.js/frontend en jun-2026
    // (commits 894cb62/befde70/d77e494) pero nunca se agregaron aqui: se
    // guardaban siempre como NULL, y cada edicion de un integrante existente
    // borraba el valor que ya tenia (actualizarPersona hace SET completo,
    // no un patch parcial). Bug de perdida de datos activo desde entonces.
    bloque: limpiarTexto(data.bloque),
    sexo: data.sexo || null,
    direccion: limpiarTexto(data.direccion),
    email: limpiarTexto(data.email).toLowerCase(),
    telefono: normalizarTelefono(data.telefono),
    fecha_nacimiento: data.fecha_nacimiento,
    fecha_ingreso: data.fecha_ingreso || null,
    nombre_apoderado: limpiarTexto(data.nombre_apoderado),
    telefono_apoderado: normalizarTelefono(data.telefono_apoderado),
    rut_apoderado: limpiarTexto(data.rut_apoderado).toUpperCase(),
    observacion: limpiarTexto(data.observacion),
    bautizo: data.bautizo ? 1 : 0,
    comunion: data.comunion ? 1 : 0,
    confirmacion: data.confirmacion ? 1 : 0,
    estado: limpiarTexto(data.estado || 'activo').toLowerCase(),
    es_honorario: data.es_honorario ? 1 : 0
  };
}

// En edición se pasa `original` (la fila guardada): solo se validan los campos
// que realmente cambiaron, para que un dato antiguo faltante o mal formateado
// (telefono/fecha de integrantes migrados) no impida corregir, p. ej., el nombre.
// En alta `original` es null y se valida todo. La comparación se hace contra el
// original normalizado igual que `data`, para no marcar como "cambiado" un valor
// que solo difiere en formato.
function validarPersona(data, original) {
  const o = original ? normalizarPersona(original) : null;
  const norm = v => String(v == null ? '' : v);
  const cambio = campo => !o || norm(data[campo]) !== norm(o[campo]);

  if (!['activo', 'receso'].includes(data.estado)) {
    return 'Seleccione un estado de integrante valido';
  }

  if (cambio('rut') && !validarRut(data.rut)) {
    return 'Ingrese un RUT chileno válido';
  }

  if (cambio('nombres') && !validarNombre(data.nombres)) {
    return 'Ingrese nombres válidos';
  }

  if (cambio('apellido_paterno') && !validarNombre(data.apellido_paterno)) {
    return 'Ingrese un apellido paterno válido';
  }

  if (cambio('apellido_materno') && data.apellido_materno && !validarNombre(data.apellido_materno)) {
    return 'Ingrese un apellido materno válido';
  }

  if (cambio('email') && !validarEmail(data.email)) {
    return 'Ingrese un email válido';
  }

  if (cambio('telefono') && !esCelularNormalizado(data.telefono)) {
    return 'Ingrese un celular válido (ej. +56912345678)';
  }

  if (cambio('telefono_apoderado') && data.telefono_apoderado && !esCelularNormalizado(data.telefono_apoderado)) {
    return 'Ingrese un celular de apoderado válido (ej. +56912345678)';
  }

  if (cambio('fecha_nacimiento') && !validarFechaNacimiento(data.fecha_nacimiento)) {
    return 'Ingrese una fecha de nacimiento válida';
  }

  if (cambio('rut_apoderado') && data.rut_apoderado && !validarRut(data.rut_apoderado)) {
    return 'Ingrese un RUT de apoderado válido';
  }

  return null;
}

exports.listar = (req, res) => {
  personaModel.obtenerPersonas((err, results) => {
    if (err) {
      return res.status(500).send(err);
    }

    res.json(results);
  });
};

exports.listarRetirados = (req, res) => {
  personaModel.obtenerRetirados((err, results) => {
    if (err) {
      console.error('Error listando integrantes retirados:', err);
      return res.status(500).json({ mensaje: 'Error al cargar los integrantes retirados' });
    }

    res.json(results);
  });
};

exports.crear = (req, res) => {

 const data = normalizarPersona(req.body);
const errorValidacion = validarPersona(data);

if (errorValidacion) {
  return res.status(400).json({
    mensaje: errorValidacion
  });
}

responderCreacionPersona(res, data);

};

function responderCreacionPersona(res, data) {
  personaModel.obtenerPersonaPorRutIncluyendoInactivos(
    limpiarRut(data.rut),
    (errBusqueda, resultados) => {
      if (errBusqueda) {
        console.error('Error buscando persona por RUT:', errBusqueda);
        return res.status(500).json({
          mensaje: 'Error al crear integrante'
        });
      }

      const personaExistente =
        Array.isArray(resultados) ? resultados[0] : null;

      if (personaExistente && Number(personaExistente.activo) === 1) {
        return res.status(409).json({
          mensaje: 'Ya existe un integrante activo con ese RUT'
        });
      }

      if (personaExistente) {
        return personaModel.reactivarPersona(
          personaExistente.id,
          data,
          (errReactivar) => {
            if (errReactivar) {
              console.error('Error reactivando persona:', errReactivar);
              return res.status(500).json({
                mensaje: 'Error al reactivar integrante'
              });
            }

            return res.json({
              mensaje: 'Integrante reactivado correctamente'
            });
          }
        );
      }

      personaModel.crearPersona(
        data,
        (errCrear, resultado) => {
          if (errCrear) {
            if (errCrear.code === 'ER_DUP_ENTRY') {
              return res.status(409).json({
                mensaje: 'Ya existe un integrante registrado con ese RUT'
              });
            }

            console.error('Error creando persona:', errCrear);
            return res.status(500).json({
              mensaje: 'Error al crear integrante'
            });
          }

          // Integrante nuevo (no reactivado): se le genera la cuota de integración.
          // Si falla no se pierde el alta; tesorería puede generarla desde Finanzas.
          cuotaIntegracionModel.generar(resultado.insertId, 'panel')
            .catch(err => console.error('Error generando cuota de integración:', err));

          return res.json({
            mensaje: 'Integrante creado correctamente'
          });
        }
      );
    }
  );
}

exports.eliminar = (req, res) => {

  personaModel.eliminarPersona(

    req.params.id,

    (err, result) => {

      if (err) {

        return res.status(500).json(err);

      }

      res.json({
        mensaje: 'Integrante eliminado correctamente'
      });

    }

  );

};

// Reintegra a un retirado: vuelve a activo con su ficha e historial intactos
// (incluida la deuda que tenía al retirarse) y se le generan solo las cuotas de
// la temporada vigente que le falten. Luego se aplica su saldo a favor, si tiene.
exports.reintegrar = (req, res) => {
  const personaId = Number(req.params.id);

  personaModel.reintegrarPersona(personaId, (err, result) => {
    if (err) {
      console.error('Error reintegrando integrante:', err);
      return res.status(500).json({ mensaje: 'Error al reintegrar integrante' });
    }
    if (!result.affectedRows) {
      return res.status(404).json({ mensaje: 'El integrante no está en Retirados' });
    }

    cuotaModel.obtenerTipoMensualidad((errTipo, tipos) => {
      if (errTipo || !tipos.length) {
        if (errTipo) console.error('Error buscando tipo Mensualidad:', errTipo);
        return res.json({
          mensaje: 'Integrante reintegrado, pero no se pudieron generar sus cuotas de la temporada; genérelas desde Cuotas'
        });
      }

      const periodos = periodosCuotasTemporadaVigente().map(p => ({
        ...p,
        fecha_vencimiento: `${p.anio}-${String(p.mes).padStart(2, '0')}-10`
      }));

      cuotaModel.generarMensualidadesPersona(
        {
          persona_id: personaId,
          tipo_cuota_id: tipos[0].id,
          monto: tipos[0].monto_base,
          periodos
        },
        (errCuotas, resultCuotas) => {
          if (errCuotas) {
            console.error('Error generando cuotas del reintegro:', errCuotas);
            return res.json({
              mensaje: 'Integrante reintegrado, pero no se pudieron generar sus cuotas de la temporada; genérelas desde Cuotas'
            });
          }

          const creadas = resultCuotas.affectedRows || 0;
          const mensaje = `Integrante reintegrado. Cuotas de la temporada generadas: ${creadas}`;
          if (!creadas) return res.json({ mensaje, cuotas_creadas: 0 });

          saldoFavorService.aplicarSaldosAFavor({ personaId })
            .then(({ aplicaciones }) => {
              if (!aplicaciones.length) return mensaje;
              return `${mensaje}. Saldo a favor aplicado: $${saldoFavorService.resumir(aplicaciones).monto}`;
            })
            .catch(errSaldo => {
              console.error('Error aplicando saldo a favor del reintegro:', errSaldo);
              return `${mensaje}. No se pudo aplicar su saldo a favor; use "Aplicar saldos a favor" en Cuotas`;
            })
            .then(texto => res.json({ mensaje: texto, cuotas_creadas: creadas }));
        }
      );
    });
  });
};

exports.actualizar = (req, res) => {

  const data = normalizarPersona(req.body);

  personaModel.obtenerPersonaParaEdicion(req.params.id, (errOriginal, original) => {
    if (errOriginal) {
      console.error('Error obteniendo integrante para editar:', errOriginal);
      return res.status(500).json({ mensaje: 'Error al actualizar integrante' });
    }

    if (!original) {
      return res.status(404).json({ mensaje: 'Integrante no encontrado' });
    }

    const errorValidacion = validarPersona(data, original);

    if (errorValidacion) {
      return res.status(400).json({
        mensaje: errorValidacion
      });
    }

    personaModel.actualizarPersona(

    req.params.id,

    data,

    (err, result) => {

      if (err) {
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      mensaje: 'Ya existe un integrante registrado con ese RUT'
    });
  }

  console.error('Error actualizando persona:', err);
  return res.status(500).json({
    mensaje: 'Error al actualizar integrante'
  });
}

      // Si cambió el bloque (p. ej. se pasó a "Socios"), re-tarifa sus cuotas
      // pendientes de la temporada vigente para que tomen la tarifa correcta.
      const bloqueAntes = (original.bloque || '').trim().toLowerCase();
      const bloqueAhora = (data.bloque || '').trim().toLowerCase();
      if (bloqueAntes === bloqueAhora) {
        return res.json({ mensaje: 'Integrante actualizado correctamente' });
      }

      const anioInicio = periodosCuotasTemporadaVigente()[0].anio;
      cuotaModel.retarifarCuotasPendientesTemporada(req.params.id, anioInicio, (errRt, resultRt) => {
        if (errRt) {
          console.error('Error re-tarifando cuotas tras cambio de bloque:', errRt);
          return res.json({ mensaje: 'Integrante actualizado correctamente (no se pudieron reajustar sus cuotas pendientes; revíselas en Finanzas)' });
        }
        const n = resultRt && resultRt.changedRows ? resultRt.changedRows : 0;
        res.json({
          mensaje: n > 0
            ? `Integrante actualizado. Se reajustaron ${n} cuota(s) pendiente(s) de la temporada a la tarifa de su nuevo bloque.`
            : 'Integrante actualizado correctamente'
        });
      });

    }

    );

  });

};
