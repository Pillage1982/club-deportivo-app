'use strict';

const CATEGORIAS_EXCLUIDAS = Object.freeze([
  'socios', 'socio', 'socios honorario', 'socios honorarios',
  'socio honorario', 'socio honorarios'
]);

// Subconjunto de CATEGORIAS_EXCLUIDAS libre de pago de cuota (igual que es_honorario=1).
const CATEGORIAS_HONORARIAS = Object.freeze([
  'socios honorario', 'socios honorarios', 'socio honorario', 'socio honorarios'
]);

// Socios (no honorarios): quedan fuera de Formaciones igual que los honorarios,
// pero a diferencia de ellos sí pagan cuota, al 50% (igual que menores de 12 años).
const CATEGORIAS_SOCIO_REDUCIDO = Object.freeze(
  CATEGORIAS_EXCLUIDAS.filter(categoria => !CATEGORIAS_HONORARIAS.includes(categoria))
);

function normalizarCategoria(valor) {
  return String(valor || '').trim().toLocaleLowerCase('es');
}

// "Nuevos por asignar": integrante nuevo guardado con dos opciones de bloque
// ("Diablos/Osos") hasta que se le asigne uno. No entra a Formaciones.
// "Figurines / X" es un bloque real, no un doble. Misma regla en
// frontend/js/utils.js (esBloquePorAsignar).
function esBloquePorAsignar(bloque) {
  const texto = String(bloque || '').trim();
  return texto.includes('/') && !/^figurines?\b/i.test(texto);
}

// Condición SQL equivalente (columna sin alias o con alias, p. ej. "p.bloque").
function sqlNoPorAsignar(columna) {
  return `NOT (${columna} LIKE '%/%' AND LOWER(TRIM(${columna})) NOT LIKE 'figurin%')`;
}

function esCategoriaExcluida(valor, esHonorario = false) {
  return Boolean(esHonorario) || CATEGORIAS_EXCLUIDAS.includes(normalizarCategoria(valor));
}

module.exports = {
  CATEGORIAS_EXCLUIDAS,
  CATEGORIAS_HONORARIAS,
  CATEGORIAS_SOCIO_REDUCIDO,
  esCategoriaExcluida,
  esBloquePorAsignar,
  sqlNoPorAsignar
};
