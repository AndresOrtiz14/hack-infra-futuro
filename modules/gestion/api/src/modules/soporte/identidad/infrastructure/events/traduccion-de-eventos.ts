import type { ClaveAccionAuditoria } from '../../domain/value-objects/accion-auditoria.vo';

/**
 * Un evento como llega: por el camino rápido es la clase viva, por el buzón es
 * el JSON guardado (fechas en texto, `Money` como `{ pesos }`). Se lee suelto,
 * campo por campo, y SIN importar las clases de los otros módulos: identidad no
 * puede depender de ventas ni de fiscal, solo escucha nombres.
 */
export type EventoLeido = {
  eventName: string;
  aggregateId: string;
  occurredOn: Date | string;
  /** Quién lo hizo, cuando el evento llegó por el buzón (lo pone `encolarEnOutbox`). */
  actorId?: string | null;
} & Record<string, unknown>;

export interface Traduccion {
  /** Fija, o calculada del evento (anular un borrador es descartarlo). */
  que: string | ((e: EventoLeido) => string);
  accion: ClaveAccionAuditoria;
  /** Un texto fijo, o calculado del evento (el rechazo del SII va a la ficha que corresponda). */
  entidad: string | ((e: EventoLeido) => string);
  /** Por defecto, el `aggregateId` del evento. */
  objetoId?: (e: EventoLeido) => string;
  detalle: (e: EventoLeido) => string;
  datos?: (e: EventoLeido) => Record<string, unknown> | null;
  /** Para anotar solo algunos (el costo, solo cuando lo cambió una persona). */
  si?: (e: EventoLeido) => boolean;
  /** Quién figura cuando no fue una persona del negocio ("SII"). */
  actor?: string;
}

/** Un monto que llega como número, como `Money` vivo o como `{ pesos }` del buzón. */
function pesosDe(valor: unknown): number | null {
  if (typeof valor === 'number') return valor;
  if (valor && typeof valor === 'object' && typeof (valor as { pesos?: unknown }).pesos === 'number') {
    return (valor as { pesos: number }).pesos;
  }
  return null;
}

function plata(valor: unknown): string {
  const n = pesosDe(valor);
  return n === null ? '' : `$${n.toLocaleString('es-CL')}`;
}

const numero = (valor: unknown): string => (typeof valor === 'number' && valor > 0 ? ` N° ${valor}` : '');
const texto = (valor: unknown): string => (typeof valor === 'string' ? valor.trim() : '');

/** " el 02-12-2026 a las 11:00", en hora de Chile; vacío si la fecha no se lee. */
function cuandoEnChile(valor: unknown): string {
  const fecha = valor instanceof Date ? valor : typeof valor === 'string' ? new Date(valor) : null;
  if (fecha === null || Number.isNaN(fecha.getTime())) return '';
  const zona = 'America/Santiago';
  const dia = fecha.toLocaleDateString('es-CL', { timeZone: zona, day: '2-digit', month: '2-digit', year: 'numeric' });
  const hora = fecha.toLocaleTimeString('es-CL', { timeZone: zona, hour: '2-digit', minute: '2-digit', hour12: false });
  return ` el ${dia} a las ${hora}`;
}

/** ", y devolvió $12.000 en efectivo": solo la venta rechazada que se anula lo trae. */
function comoDevolvio(forma: unknown, total: unknown): string {
  const monto = plata(total);
  const cuanto = monto ? ` ${monto}` : '';
  switch (forma) {
    case 'efectivo':
      return ` y devolvió${cuanto} en efectivo`;
    case 'tarjeta':
      return ` y devolvió${cuanto} a la tarjeta`;
    case 'a_favor':
      return ` y le dejó${cuanto} como saldo a favor`;
    default:
      return '';
  }
}

/** " de Centro a Norte", con los nombres que trae el evento del traspaso. */
function deAa(e: EventoLeido): string {
  const origen = texto(e.origenNombre);
  const destino = texto(e.destinoNombre);
  if (origen && destino) return ` de ${origen} a ${destino}`;
  if (destino) return ` a ${destino}`;
  return '';
}

/** ": 24 unidades". Lo que llega sin número no se dice. */
function cuantasUnidades(valor: unknown): string {
  if (typeof valor !== 'number' || valor <= 0) return '';
  return `: ${valor.toLocaleString('es-CL')} ${valor === 1 ? 'unidad' : 'unidades'}`;
}

/** La forma de pago de la venta emitida: viaja en su snapshot fiscal (`{ valor }`). */
function formaPagoDe(e: EventoLeido): string | null {
  const snapshot = e.snapshot as { formaPago?: { valor?: unknown } } | undefined;
  return typeof snapshot?.formaPago?.valor === 'string' ? snapshot.formaPago.valor : null;
}

/** De qué ficha es un documento del SII, por su tipo. */
function entidadDelDte(tipo: unknown): string {
  switch (tipo) {
    case 61:
      return 'nota-credito';
    case 56:
      return 'nota-debito';
    case 52:
      return 'guia';
    default:
      return 'venta';
  }
}

/**
 * QUÉ EVENTO SE ANOTA Y CÓMO SE DICE. La clave es el nombre del evento.
 *
 * Decisiones del 18-10: no se anota cada venta emitida (sería la mitad de la
 * tabla y no responde "quién lo tocó"); sí lo que deshace, cambia plata o
 * cambia permisos. Lo que se anota desde el endpoint con `@Auditar` NO va acá:
 * cada acción usa una sola forma.
 */
export const TRADUCCION_DE_EVENTOS: Readonly<Record<string, Traduccion>> = {
  'comprobante.emitido': {
    // Solo la venta SIN COSTO (29-11-2026): regala la mercadería, así que la
    // abre un administrador o quien trae su clave, y queda anotada. Las demás
    // ventas emitidas no se anotan (decisión del 18-10).
    si: (e) => formaPagoDe(e) === 'sin_costo',
    que: 'venta.sin-costo',
    accion: 'crear',
    entidad: 'venta',
    detalle: (e) => `Emitió sin costo la venta${numero(e.folio)}${plata(e.total) ? ` por ${plata(e.total)}` : ''}: la mercadería sale sin cobrarse`,
    datos: (e) => ({ folio: e.folio ?? null, total: pesosDe(e.total) }),
  },
  'comprobante.anulado': {
    // Anular solo se puede con un borrador o una rechazada. Sin número es un
    // borrador que se descartó; con número, una venta que se anuló.
    que: (e) => (numero(e.folio) ? 'venta.anulada' : 'venta.descartada'),
    accion: 'anular',
    entidad: 'venta',
    detalle: (e) =>
      numero(e.folio) ? `Anuló la venta${numero(e.folio)}${comoDevolvio(e.formaDevolucion, e.total)}` : 'Descartó el borrador',
    datos: (e) => ({ folio: e.folio ?? null, formaDevolucion: e.formaDevolucion ?? null, total: pesosDe(e.total) }),
  },
  'comprobante.con-el-total-de-la-caja': {
    // La caja instalada cobró con otras promos que las de ahora y la venta
    // quedó con lo que se cobró (28-11-2026): es dinero que el dueño revisa.
    que: 'venta.con-el-total-de-la-caja',
    accion: 'cobro',
    entidad: 'venta',
    detalle: (e) =>
      `La caja instalada subió una venta cobrada en ${plata(e.cobrado)}; con las promociones de ahora eran ${plata(e.delServidor)}`,
    datos: (e) => ({ cobrado: pesosDe(e.cobrado), delServidor: pesosDe(e.delServidor) }),
  },
  'comprobante.reenviado': {
    // La venta que el SII rechazó, mandada de nuevo desde Mis ventas. El folio
    // nuevo y el anulado los dice `dte.reemitido`, justo al lado.
    que: 'venta.reenviada',
    accion: 'fiscal',
    entidad: 'venta',
    detalle: (e) =>
      `Volvió a mandar al SII la venta${numero(e.folio)}` +
      (e.conCambios === true ? ' con los datos del cliente corregidos' : ' sin cambios'),
    datos: (e) => ({ folio: e.folio ?? null, conCambios: e.conCambios ?? null }),
  },
  'venta.caja-bajo-la-lista': {
    // Hallazgo R2.4 del ciclo fiscal (02-12-2026): la boleta que la caja ya
    // imprimió con su folio se acepta aunque quede bajo la lista, pero queda
    // aquí con el folio y el descuento. Quien figura es la persona de la
    // sesión que la SUBIÓ, que no siempre es quien la cobró (hallazgo R3.3):
    // por eso dice "subió" y a qué hora la vendió la caja.
    que: 'venta.bajo-la-lista',
    accion: 'cobro',
    entidad: 'venta',
    detalle: (e) => {
      const renglones = Array.isArray(e.renglones) ? (e.renglones as Array<Record<string, unknown>>) : [];
      const cuales = renglones
        .slice(0, 3)
        .map((r) => `${texto(r.descripcion)} ${typeof r.porcentaje === 'number' ? r.porcentaje.toLocaleString('es-CL') : '?'}% bajo la lista`)
        .join(', ');
      const mas = renglones.length > 3 ? ` y ${renglones.length - 3} más` : '';
      const tope = typeof e.tope === 'number' ? ` (el tope es ${e.tope.toLocaleString('es-CL')}%)` : '';
      return `Subió la boleta${numero(e.folio)}, que la caja vendió sin internet${cuandoEnChile(e.occurredOn)}, con ${cuales}${mas}${tope}. Quien la sube no siempre es quien la cobró`;
    },
    datos: (e) => ({
      folio: e.folio ?? null,
      dispositivoId: e.dispositivoId ?? null,
      tope: e.tope ?? null,
      renglones: e.renglones ?? [],
    }),
  },
  'venta.caja-sin-boleta': {
    // Hallazgo H4 de la revisión del hallazgo D (03-12-2026): en un negocio que
    // emite con el SII, la caja instalada vendió con comprobante interno sin la
    // autorización de un administrador. Se acepta, porque ya se vendió, pero
    // queda aquí con la caja, el monto y la hora en que la caja la vendió.
    // Quien figura es quien la SUBIÓ, que no siempre es quien la cobró.
    que: 'venta.sin-boleta-de-la-caja',
    accion: 'cobro',
    entidad: 'venta',
    detalle: (e) => {
      const caja = texto(e.dispositivoId);
      const deLaCaja = caja !== '' ? ` desde la caja instalada ${caja.slice(0, 8)}` : ' desde una caja instalada';
      const monto = plata(e.total);
      return (
        `Subió${deLaCaja} la venta sin boleta${numero(e.correlativo)}${monto ? ` por ${monto}` : ''}, ` +
        `vendida${cuandoEnChile(e.occurredOn)}. El negocio emite con el SII y nadie la autorizó. ` +
        'Quien la sube no siempre es quien la cobró'
      );
    },
    datos: (e) => ({
      correlativo: e.correlativo ?? null,
      dispositivoId: e.dispositivoId ?? null,
      total: pesosDe(e.total),
      vendidaEn: e.occurredOn ?? null,
    }),
  },
  'nota-credito.emitida': {
    que: 'nota-credito.emitida',
    accion: 'crear',
    entidad: 'nota-credito',
    detalle: (e) => `Emitió la nota de crédito${numero(e.folio)}${texto(e.motivo) ? `: ${texto(e.motivo)}` : ''}`,
    datos: (e) => ({ ventaId: e.comprobanteId ?? null, folio: e.folio ?? null, formaDevolucion: e.formaDevolucion ?? null }),
  },
  'nota-credito.anulada': {
    que: 'nota-credito.anulada',
    accion: 'anular',
    entidad: 'nota-credito',
    detalle: (e) => `Anuló la nota de crédito${numero(e.folio)}`,
    datos: (e) => ({ ventaId: e.comprobanteId ?? null, folio: e.folio ?? null }),
  },
  'nota-debito.emitida': {
    que: 'nota-debito.emitida',
    accion: 'crear',
    entidad: 'nota-debito',
    detalle: (e) => `Emitió la nota de débito${numero(e.folio)}${texto(e.motivo) ? `: ${texto(e.motivo)}` : ''}`,
    datos: (e) => ({ ventaId: e.comprobanteId ?? null, folio: e.folio ?? null }),
  },
  'nota-debito.anulada': {
    que: 'nota-debito.anulada',
    accion: 'anular',
    entidad: 'nota-debito',
    detalle: (e) => `Anuló la nota de débito${numero(e.folio)}`,
    datos: (e) => ({ ventaId: e.comprobanteId ?? null, folio: e.folio ?? null }),
  },
  'dte.rechazado': {
    // Lo dice el SII, no una persona del negocio. Va a la ficha del documento
    // de origen (la venta o la nota), que es donde alguien lo va a buscar.
    que: 'sii.rechazado',
    accion: 'fiscal',
    entidad: (e) => entidadDelDte(e.tipoDte),
    actor: 'SII',
    objetoId: (e) => (typeof e.documentoOrigenId === 'string' ? e.documentoOrigenId : e.aggregateId),
    detalle: (e) => `El SII no aceptó el documento${numero(e.folio)}${texto(e.glosa) ? `: ${texto(e.glosa)}` : ''}`,
    datos: (e) => ({ tipoDte: e.tipoDte ?? null, folio: e.folio ?? null, motivo: texto(e.glosa) || null }),
  },
  'dte.enviado-al-receptor': {
    // La factura o la nota que salió por correo al cliente, con su XML y su
    // PDF. Sola, al aceptarla el SII, o a mano desde la venta.
    que: 'sii.enviado-al-cliente',
    accion: 'fiscal',
    entidad: (e) => entidadDelDte(e.tipoDte),
    objetoId: (e) => (typeof e.documentoOrigenId === 'string' ? e.documentoOrigenId : e.aggregateId),
    detalle: (e) =>
      `${e.manual === true ? 'Volvió a mandar' : 'Salió'} al cliente el documento${numero(e.folio)}, a ${texto(e.correo)}` +
      (e.manual === true ? '' : ', apenas lo aceptó el SII'),
    datos: (e) => ({ tipoDte: e.tipoDte ?? null, folio: e.folio ?? null, correo: texto(e.correo) || null, manual: e.manual === true }),
  },
  'dte.reemitido': {
    // Lo hizo una persona: volver a mandar desde Mis ventas, o el reemitir de
    // fiscal. Va a la ficha del documento de origen, al lado del rechazo.
    que: 'sii.reemitido',
    accion: 'fiscal',
    entidad: (e) => entidadDelDte(e.tipoDte),
    objetoId: (e) => (typeof e.documentoOrigenId === 'string' ? e.documentoOrigenId : e.aggregateId),
    detalle: (e) =>
      `Salió de nuevo al SII con el folio${numero(e.folio)}; el${numero(e.folioAnulado)} quedó anulado` +
      (e.receptorCorregido === true ? ', con los datos del cliente corregidos' : ''),
    datos: (e) => ({
      tipoDte: e.tipoDte ?? null,
      folio: e.folio ?? null,
      folioAnulado: e.folioAnulado ?? null,
      receptorCorregido: e.receptorCorregido ?? null,
    }),
  },
  'producto.precio-actualizado': {
    que: 'producto.precio',
    accion: 'editar',
    entidad: 'producto',
    detalle: (e) => `Cambió el precio de ${plata(e.precioAnterior)} a ${plata(e.precioNuevo)}`,
    datos: (e) => ({ antes: pesosDe(e.precioAnterior), despues: pesosDe(e.precioNuevo) }),
  },
  'producto.precio-de-presentacion-actualizado': {
    // El six-pack o la caja: tan precio como el de la lata (revisión del 24-10).
    que: 'producto.precio',
    accion: 'editar',
    entidad: 'producto',
    detalle: (e) =>
      pesosDe(e.precioAnterior) === null
        ? `Puso el precio de "${texto(e.nombrePresentacion)}" en ${plata(e.precioNuevo)}`
        : `Cambió el precio de "${texto(e.nombrePresentacion)}" de ${plata(e.precioAnterior)} a ${plata(e.precioNuevo)}`,
    datos: (e) => ({
      presentacionId: e.presentacionId ?? null,
      antes: pesosDe(e.precioAnterior),
      despues: pesosDe(e.precioNuevo),
    }),
  },
  'producto.costo-actualizado': {
    // Solo el que cambió una persona: el que recalcula una compra o una
    // importación ya queda en su propio documento.
    que: 'producto.costo',
    accion: 'editar',
    entidad: 'producto',
    si: (e) => e.origen === 'manual',
    detalle: (e) =>
      pesosDe(e.costoAnterior) === null
        ? `Puso el costo en ${plata(e.costoNuevo)}`
        : `Cambió el costo de ${plata(e.costoAnterior)} a ${plata(e.costoNuevo)}`,
    datos: (e) => ({ antes: pesosDe(e.costoAnterior), despues: pesosDe(e.costoNuevo) }),
  },
  'producto.juntado': {
    // Mueve stock entre dos fichas y deja una inactiva: es de las cosas que
    // después alguien pregunta quién hizo.
    que: 'producto.juntado',
    accion: 'editar',
    entidad: 'producto',
    detalle: (e) =>
      `Juntó "${texto(e.nombreViejo)}" en "${texto(e.nombre)}" como "${texto(e.nombrePresentacion)}" ` +
      `(una trae ${typeof e.equivalencia === 'number' ? e.equivalencia.toLocaleString('es-CL') : '?'}); ` +
      `su stock pasó a "${texto(e.nombre)}" y la ficha vieja quedó desactivada`,
    datos: (e) => ({
      productoViejoId: e.productoViejoId ?? null,
      presentacionId: e.presentacionId ?? null,
      equivalencia: e.equivalencia ?? null,
    }),
  },
  'caja.cerrada': {
    que: 'caja.cerrada',
    accion: 'estado',
    entidad: 'cierre-caja',
    detalle: (e) => {
      const descuadre = pesosDe(e.descuadre) ?? 0;
      if (descuadre === 0) return 'Cerró la caja cuadrada';
      return `Cerró la caja con ${descuadre > 0 ? 'sobrante' : 'faltante'} de ${plata(Math.abs(descuadre))}`;
    },
    datos: (e) => ({
      cuentaId: e.cuentaId ?? null,
      saldoInicial: e.saldoInicial ?? null,
      saldoFinal: e.saldoFinal ?? null,
      descuadre: e.descuadre ?? null,
    }),
  },
  'venta.fiada-sin-permiso': {
    // La caja instalada subió una venta fiada de quien no tiene el permiso de
    // Fiado (02-12-2026). Ya se hizo y se aceptó; esto deja el rastro. Quien
    // figura es la persona de la sesión que la SUBIÓ.
    que: 'venta.fiada-sin-permiso',
    accion: 'crear',
    entidad: 'venta',
    detalle: (e) =>
      `Subió desde la caja instalada la venta${numero(e.folio)}, fiada por ${plata(e.total)}, sin el permiso de Fiado`,
    datos: (e) => ({ folio: e.folio ?? null, total: pesosDe(e.total), clienteId: e.clienteId ?? null }),
  },
  'gasto.registrado': {
    que: 'gasto.registrado',
    accion: 'crear',
    entidad: 'gasto',
    detalle: (e) => `Anotó un gasto de ${plata(e.monto)}`,
    datos: (e) => ({ monto: pesosDe(e.monto), cuentaId: e.cuentaId ?? null, medioPago: e.medioPago ?? null }),
  },
  'gasto.anulado': {
    que: 'gasto.anulado',
    accion: 'anular',
    entidad: 'gasto',
    detalle: (e) => `Anuló un gasto de ${plata(e.monto)}`,
    datos: (e) => ({ monto: pesosDe(e.monto), cuentaId: e.cuentaId ?? null }),
  },
  // Un pago parcial al proveedor: sale plata de la caja, queda quién lo hizo.
  'compra.abonada': {
    que: 'compra.abono',
    accion: 'otro',
    entidad: 'compra',
    detalle: (e) =>
      pesosDe(e.saldo) === 0
        ? `Abonó ${plata(e.monto)} a la factura del proveedor y quedó pagada`
        : `Abonó ${plata(e.monto)} a la factura del proveedor; quedan ${plata(e.saldo)}`,
    datos: (e) => ({ monto: pesosDe(e.monto), saldo: pesosDe(e.saldo), cuentaId: e.cuentaId ?? null, medioPago: e.medioPago ?? null }),
  },
  // La nota de crédito del proveedor: rebaja la deuda, el IVA crédito y,
  // si se devolvió, el stock.
  'compra.nota-credito': {
    que: 'compra.nota-credito',
    accion: 'crear',
    entidad: 'compra',
    detalle: (e) =>
      e.devuelveMercaderia === true
        ? `Cargó una nota de crédito del proveedor por ${plata(e.total)}, con devolución de mercadería`
        : `Cargó una nota de crédito del proveedor por ${plata(e.total)}`,
    datos: (e) => ({
      total: pesosDe(e.total),
      facturaReferenciaId: e.facturaReferenciaId ?? null,
      devuelveMercaderia: e.devuelveMercaderia === true,
    }),
  },
  'compra.anulada': {
    que: 'compra.anulada',
    accion: 'anular',
    entidad: 'compra',
    detalle: () => 'Anuló la compra',
  },
  'cobro.anulado': {
    que: 'cobro.anulado',
    accion: 'anular',
    entidad: 'cobro',
    detalle: (e) => `Anuló un cobro de ${plata(e.total)}`,
    datos: (e) => ({ total: pesosDe(e.total), clienteId: e.clienteId ?? null }),
  },
  'remito.anulado': {
    que: 'guia.anulada',
    accion: 'anular',
    entidad: 'guia',
    detalle: (e) => `Anuló la guía de despacho${numero(e.numero)}`,
  },
  // TRASPASO ENTRE LOCALES (punto 4b). Va a la ficha del traspaso. Lo que
  // faltó al recibir es plata perdida: se anota aparte, como merma.
  'traspaso.enviado': {
    que: 'traspaso.enviado',
    accion: 'otro',
    entidad: 'traspaso',
    detalle: (e) =>
      `Envió el traspaso${numero(e.numero)}${deAa(e)}${cuantasUnidades(e.unidades)}`,
    datos: (e) => ({
      numero: e.numero ?? null,
      origenId: e.origenId ?? null,
      destinoId: e.destinoId ?? null,
      lineas: e.lineas ?? null,
      unidades: e.unidades ?? null,
    }),
  },
  'traspaso.recibido': {
    que: 'traspaso.recibido',
    accion: 'otro',
    entidad: 'traspaso',
    detalle: (e) =>
      (e.deUna === true ? `Envió y recibió de una el traspaso${numero(e.numero)}` : `Recibió el traspaso${numero(e.numero)}`) +
      deAa(e) +
      (e.conDiferencias === true ? ', con diferencias' : ', completo'),
    datos: (e) => ({
      numero: e.numero ?? null,
      conDiferencias: e.conDiferencias ?? null,
      unidades: e.unidades ?? null,
      deUna: e.deUna ?? null,
    }),
  },
  'traspaso.con-faltante': {
    que: 'stock.merma',
    accion: 'otro',
    entidad: 'traspaso',
    detalle: (e) => {
      const faltantes = Array.isArray(e.faltantes) ? (e.faltantes as Array<{ descripcion?: unknown; cantidad?: unknown }>) : [];
      const lista = faltantes
        .slice(0, 3)
        .map((f) => `${typeof f.cantidad === 'number' ? f.cantidad.toLocaleString('es-CL') : ''} ${texto(f.descripcion)}`.trim())
        .join(', ');
      const mas = faltantes.length > 3 ? ` y ${faltantes.length - 3} más` : '';
      const costo = plata(e.costo);
      return `Faltó en el traspaso${numero(e.numero)}${lista ? `: ${lista}${mas}` : ''}${costo ? ` (${costo} al costo)` : ''}`;
    },
    datos: (e) => ({ numero: e.numero ?? null, faltantes: e.faltantes ?? null, costo: pesosDe(e.costo) }),
  },
  'traspaso.anulado': {
    que: 'traspaso.anulado',
    accion: 'anular',
    entidad: 'traspaso',
    detalle: (e) =>
      `Anuló el traspaso${numero(e.numero)}${deAa(e)}` +
      (e.yaHabiaSalido === true ? `; la mercadería volvió a ${texto(e.origenNombre) || 'su local'}` : ''),
    datos: (e) => ({ numero: e.numero ?? null, yaHabiaSalido: e.yaHabiaSalido ?? null }),
  },
  'usuario.creado': {
    que: 'usuario.creado',
    accion: 'crear',
    entidad: 'usuario',
    detalle: (e) => `Creó el usuario ${texto(e.username)}${e.esAdmin === true ? ' como administrador' : ''}`,
    datos: (e) => ({ username: e.username ?? null, esAdmin: e.esAdmin ?? null }),
  },
  'usuario.activado': {
    que: 'usuario.activado',
    accion: 'estado',
    entidad: 'usuario',
    detalle: (e) => `Volvió a activar el usuario ${texto(e.username)}`,
  },
  'usuario.desactivado': {
    que: 'usuario.desactivado',
    accion: 'estado',
    entidad: 'usuario',
    detalle: (e) => `Desactivó el usuario ${texto(e.username)}`,
  },
  'sucursal.abierta': {
    que: 'local.abierto',
    accion: 'crear',
    entidad: 'sucursal',
    detalle: (e) => `Abrió un local nuevo: ${texto(e.nombre)}`,
  },
};

/**
 * LOS QUE NO SE ANOTAN, cada uno con su porqué. Existe para que un evento
 * nuevo no quede afuera por olvido: el test de la tabla recorre todos los
 * eventos del código y falla si alguno no está ni acá ni arriba.
 */
export const EVENTOS_QUE_NO_SE_AUDITAN: Readonly<Record<string, string>> = {
  'cobro.registrado': 'El cobro de cada venta: mismo criterio que la venta emitida.',
  'caf.folio_asignado': 'Un folio por cada documento: es parte de emitir.',
  'sucursal.reabierta': 'Reabrir el local ya queda en la bitácora por la ruta que lo hace (local.reabierto).',
  'dte.aceptado': 'Lo normal; lo que importa es el rechazo.',
  'caf.por_vencer': 'Aviso del sistema, no lo hizo nadie.',
  'certificado.por_vencer': 'Aviso del sistema, no lo hizo nadie.',
  'certificado.vencido': 'Aviso del sistema, no lo hizo nadie.',
  'folios.por_acabarse': 'Aviso del sistema, no lo hizo nadie.',
  'folios.pedidos_solos': 'Lo hace el sistema solo; queda en Avisos.',
  'folios.pedido_automatico_fallo': 'Aviso del sistema, no lo hizo nadie.',
  'caja.turno-sin-cerrar': 'Aviso del sistema, no lo hizo nadie.',
  'caja.boleta-descartada': 'Lo anota la ruta que descarta (caja.venta-descartada); el evento es el aviso al dueño.',
  'ventas.encargos-de-manana': 'Aviso del sistema: los encargos que se retiran mañana. No lo hizo nadie.',
  'fiscal.envio-en-duda': 'Aviso del sistema: un envío al SII quedó sin respuesta. Lo que se anota es cuando alguien lo resuelve.',
  'fiscal.envio-al-sii-detenido': 'Aviso del sistema: el SII no está disponible o hay boletas que no salen. No lo hizo nadie.',
  'fiscal.envio-sin-veredicto': 'Aviso del sistema: el SII no dijo si aceptó un envío y se dejó de preguntar solo.',
  'cuenta.en_descubierto': 'Aviso del sistema, no lo hizo nadie.',
  'stock.bajo-detectado': 'Aviso del sistema, no lo hizo nadie.',
  'notificacion.creada': 'Es el aviso mismo, no una acción.',
  'outbox.evento-fracasado': 'Falla interna del buzón; tiene su propia bandeja.',
  'cuenta.movimiento_aplicado':
    'Cada movimiento de cada cuenta. Los que hace una persona a mano (sacar plata, a otra cuenta) los anota @Auditar.',
  'cuenta-corriente.movimiento_aplicado': 'Consecuencia de ventas y cobros, que ya tienen su registro.',
  'cuenta-corriente.creada': 'Se abre sola con cada cliente nuevo.',
  'cuenta.creada': 'Crear una cuenta no mueve plata; queda en la lista de cuentas.',
  'stock.ajustado': 'El ajuste lo anota @Auditar en el endpoint, que sabe quién contó.',
  'stock.diferencia-grande':
    'Es el aviso al dueño: el conteo y el ajuste ya quedan con su @Auditar, con los productos y la plata de la diferencia.',
  'producto.creado': 'Alta de catálogo, no cambia plata ni permisos.',
  'producto.stock-minimo-cambio': 'Configuración del aviso de stock, no plata.',
  'producto.como-se-repone-cambio': 'Configuración de compras, no plata.',
  'cliente.creado': 'Alta de cliente, no cambia plata ni permisos.',
  'cliente.desactivado': 'No cambia plata ni permisos en la primera versión.',
  'compra.ingresada': 'Queda en el documento de la compra.',
  'compra.pagada': 'Queda en el documento de la compra y en la cuenta.',
  'remito.emitido': 'Emitir una guía es como emitir una venta: no se anota.',
  'remito.facturado': 'Consecuencia de facturar, que ya tiene su documento.',
  'pago-pos.aprobado': 'El pago de cada venta con tarjeta.',
  'pago-pos.rechazado': 'La máquina rechazó; no lo hizo nadie del negocio.',
  'pago-pos.cobro-sin-venta': 'Aviso del sistema, ya sale en Avisos.',
  'tenant.creado': 'Alta del negocio, antes de que exista nadie que lo haga.',
  'tenant.trial-vencido': 'Aviso del sistema, no lo hizo nadie.',
  'tenant.plan-por-vencer': 'Aviso del sistema, no lo hizo nadie.',
  'tenant.rubro-cambiado': 'Configuración del negocio en la primera versión.',
  'negocio.rut_confirmado': 'Trámite de alta, no una acción del día a día.',
  'codigo-invitacion.canjeado': 'Alta del negocio.',
  'suscripcion.cobro_anual_por_venir': 'Aviso del sistema, no lo hizo nadie.',
  'suscripcion.cobro_rechazado': 'Aviso del sistema, no lo hizo nadie.',
};
