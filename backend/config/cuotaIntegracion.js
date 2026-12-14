// Cuota de integración: pago único que hace todo nuevo integrante, adicional a
// las cuotas de la temporada. El monto es igual para todos. Desde dic-2026 se
// genera como cargo propio (tabla cuotas_integracion) al crear un integrante en el
// panel o al aceptar su solicitud "Súmate a la promesa", sin importar por dónde
// entró; no se genera al reintegrar ni a honorarios. Se paga con un pago tipo
// 'integracion' (Formularios → Pago). Al cambiar el monto, editar aquí (solo
// afecta a los cargos que se generen después).
module.exports = Object.freeze({
  monto: 40000,
  // Carga retroactiva (una sola vez): integrantes con fecha de ingreso desde el
  // inicio de la temporada 2026-2027 (decisión de la directiva, 14-12-2026).
  fechaInicioRetroactivo: '2026-09-25'
});
