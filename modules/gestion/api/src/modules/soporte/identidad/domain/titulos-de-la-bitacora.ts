/**
 * LO QUE PASÓ, EN PALABRAS, por la clave fina que guarda la bitácora (`que`).
 *
 * Es el título de cada fila y la columna "Qué pasó" del Excel de la bitácora.
 * Vivía solo en el front (`QUE` de `historial-de-cambios.ts`), y una clave
 * nueva del servidor quedaba sin frase sin que nada avisara: `venta.envio-revisado`
 * y `caja.deposito-anulado` salían en el Excel como "Trámite con el SII" y
 * "Se anuló" (revisión del 24-10-2026). Ahora el servidor manda el título con
 * cada fila, y `traduccion-de-eventos.spec.ts` exige que toda clave que el
 * código escribe tenga el suyo.
 *
 * Habla como el comerciante: tuteo chileno, sin guiones de separador.
 */
export const TITULOS_DE_LA_BITACORA: Readonly<Record<string, string>> = {
  'venta.anulada': 'Anuló una venta',
  'venta.sin-costo': 'Emitió una venta sin costo',
  'venta.descartada': 'Descartó un borrador',
  'venta.no-salio': 'Una venta no salió',
  'venta.cobro-no-entro': 'Un cobro no entró a la caja',
  'nota-credito.emitida': 'Emitió una nota de crédito',
  'nota-credito.anulada': 'Anuló una nota de crédito',
  'nota-debito.emitida': 'Emitió una nota de débito',
  'nota-debito.anulada': 'Anuló una nota de débito',
  'sii.rechazado': 'El SII no aceptó un documento',
  'sii.reemitido': 'Un documento salió de nuevo al SII',
  'venta.reenviada': 'Volvió a mandar una venta al SII',
  'venta.con-el-total-de-la-caja': 'Subió una venta de la caja con lo que se cobró',
  'caja.venta-descartada': 'Descartó una venta de la caja que no subió',
  // Hallazgo R2.4 del ciclo fiscal (02-12-2026): la boleta ya impresa por la caja, bajo la lista.
  // Quien figura es quien la SUBIÓ, que no siempre es quien la cobró (hallazgo R3.3).
  'venta.bajo-la-lista': 'Subió una boleta de la caja cobrada bajo el precio de lista',
  // Hallazgo H4 de la revisión del hallazgo D (03-12-2026): la caja instalada vendió sin boleta en
  // un negocio que emite con el SII, sin la autorización de un administrador. Quien figura la SUBIÓ.
  'venta.sin-boleta-de-la-caja': 'Subió una venta sin boleta de la caja',
  'sii.enviado-al-cliente': 'Se le mandó una factura al cliente',
  'sii.enviado-al-cliente.intento': 'No se le pudo mandar una factura al cliente',
  'venta.boletas-emitidas': 'Emitió ventas que habían quedado sin boleta',
  'venta.fiada-sin-permiso': 'Subió una venta fiada de la caja sin el permiso de Fiado',
  'caja.abierta': 'Abrió la caja',
  'caja.reabierta': 'Reabrió un cierre',
  'caja.retiro': 'Sacó plata',
  'caja.retiro-anulado': 'Anuló un retiro',
  'caja.garantia-devuelta': 'Devolvió la garantía de unos cascos',
  'caja.a-otra-cuenta': 'Sacó plata a otra cuenta',
  'caja.cerrada': 'Cerró la caja',
  'caja.cerrada-con-ventas-sin-cobro': 'Cerró la caja con ventas sin cobro',
  'caja.ajuste': 'Puso o sacó plata de una cuenta',
  'caja.ajuste-anulado': 'Anuló un poner o sacar plata',
  'caja.movimiento': 'Movió plata de una cuenta',
  'caja.transferencia': 'Pasó plata a otra cuenta',
  'caja.entre-locales': 'Llevó plata de un local a otro',
  'caja.cuenta-desactivada': 'Desactivó una cuenta',
  // Auditoría del 12-11: lo que decide adónde va el dinero, ahora del administrador.
  'caja.destino-por-medio': 'Cambió a qué cuenta entra cada medio de pago',
  'caja.cuenta-creada': 'Creó una cuenta',
  'caja.topes': 'Cambió el fondo fijo o el tope de efectivo',
  'caja.cuenta-activada': 'Reactivó una cuenta',
  'fiado.rebaja': 'Rebajó una deuda sin plata',
  'fiado.deuda-anterior': 'Anotó una deuda de antes',
  'fiado.pago-anulado': 'Anuló un pago de fiado',
  // 12-11-2026, S18: el pago por transferencia, cheque o a una cuenta elegida a mano.
  'fiado.pago-con-clave': 'Anotó un pago de fiado con clave de administrador',
  'fiado.tope': 'Cambió el tope de fiado',
  'stock.ajuste': 'Ajustó el stock',
  'stock.conteo': 'Contó el inventario',
  'stock.merma': 'Anotó merma',
  'producto.precio': 'Cambió un precio',
  'producto.costo': 'Cambió un costo',
  'producto.juntado': 'Juntó un producto como presentación de otro',
  'producto.locales': 'Cambió en qué locales se vende un producto',
  'precio-cliente.fijado': 'Le puso un precio especial a un cliente',
  'precio-cliente.quitado': 'Le quitó un precio especial a un cliente',
  'promocion.con-clave': 'Cargó una promoción de más de la mitad de rebaja',
  'promocion.prendida-con-clave': 'Prendió una promoción de más de la mitad de rebaja',
  'gasto.registrado': 'Anotó un gasto',
  'gasto.anulado': 'Anuló un gasto',
  'compra.anulada': 'Anuló una compra',
  'compra.abono': 'Abonó a una factura del proveedor',
  'compra.nota-credito': 'Cargó una nota de crédito del proveedor',
  'cobro.anulado': 'Anuló un cobro',
  'venta-sin-cobro.cobrada': 'Cobró una venta que había quedado sin cobro',
  'venta-sin-cobro.se-anula': 'Dejó para anular una venta que no se cobró',
  'venta-sin-cobro.cobrada-en-su-dia': 'Dejó como cobrada en su día una venta sin cobro',
  'guia.anulada': 'Anuló una guía de despacho',
  'usuario.creado': 'Creó una persona',
  'usuario.activado': 'Activó a una persona',
  'usuario.desactivado': 'Desactivó a una persona',
  'usuario.editado': 'Corrigió los datos de una persona',
  'usuario.clave': 'Le puso una clave nueva a una persona',
  'usuario.promovido': 'Hizo administrador a una persona',
  'usuario.degradado': 'Le quitó el rol de administrador a una persona',
  'usuario.permisos': 'Cambió los permisos de una persona',
  'plataforma.clave-del-dueno': 'HiGestio le puso una clave nueva al dueño',
  'plataforma.adicionales': 'HiGestio dejó los adicionales del plan',
  'local.abierto': 'Abrió un local',
  // Re-auditoría del 19-10: lo que no quedaba en la bitácora.
  'local.corregido': 'Corrigió los datos de un local',
  'local.cerrado': 'Cerró un local',
  'local.reabierto': 'Reabrió un local',
  'sii.folios-pedidos': 'Pidió folios al SII',
  'sii.folios-cargados': 'Cargó un archivo de folios a mano',
  'sii.certificado': 'Cambió el certificado digital',
  'sii.folios-de-la-caja-anulados': 'Anuló los folios sin usar de una caja instalada',
  'traspaso.enviado': 'Envió un traspaso a otro local',
  'traspaso.recibido': 'Recibió un traspaso de otro local',
  'traspaso.anulado': 'Anuló un traspaso',
  'encargo.abono': 'Dejó otro abono de un encargo',
  'encargo.anulado': 'Anuló un encargo',
  'encargo.corregido': 'Corrigió un encargo',
  'encargo.tomado': 'Tomó un encargo',
  'encargo.retirado': 'Entregó un encargo',
  'mostrador.cuenta-vaciada': 'Vació una cuenta sin cobrarla',
  'mostrador.renglon-quitado': 'Quitó un producto de la cuenta',
  'mostrador.descuento-autorizado': 'Autorizó un descuento sobre el tope',
  'mostrador.interno-autorizado': 'Autorizó vender sin boleta',
  'venta.interno-del-administrador': 'Vendió sin boleta siendo administrador',
  'config.tope-descuento': 'Cambió el tope del descuento a mano',
  'config.fin-del-dia': 'Cambió la hora en que termina el día',
  'servicios.operacion-anulada': 'Anuló una recarga o un pago de cuenta',
  'servicios.pago-a-compania': 'Le pagó a una compañía de recargas',
  'servicios.comision': 'Cambió la comisión de un servicio',
  'config.negocio': 'Cambió los datos del negocio',
  'config.modulos': 'Cambió los módulos',
  // Salió del sistema el 24-10-2026; se deja para leer la bitácora de antes.
  'config.alcohol': 'Cambió el horario de alcohol',
  'config.caja': 'Cambió la caja entre la simple y la con banco y tarjetas',
  'plan.cancelado': 'Canceló el plan',
  'plan.adicionales': 'Cambió los adicionales del plan',
  // Revisión del 24-10-2026: las dos que faltaban.
  'venta.envio-revisado': 'Revisó con el SII un envío sin respuesta',
  'caja.deposito-anulado': 'Anuló un depósito de la máquina de tarjetas',
  // F5.6 del ciclo fiscal (03-12-2026): la factura que llega ya no se acepta sola.
  'fiscal.recibido-aceptado': 'Aceptó una factura que le llegó',
  'fiscal.recibido-reclamado': 'Reclamó una factura que le llegó',
};

/** El título de una clave, o `null` si no tiene (filas viejas sin clave). */
export function tituloDeLaBitacora(que: string | null): string | null {
  return que === null ? null : (TITULOS_DE_LA_BITACORA[que] ?? null);
}
