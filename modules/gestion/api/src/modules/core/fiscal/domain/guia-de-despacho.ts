import { DatosDteOrigen, DetalleDte, EmisorFiscal, ReceptorDte } from './datos-dte-origen';
import { precioYRebajaDeLaLinea } from './renglon-del-documento';

/**
 * LA GUÍA DE DESPACHO ELECTRÓNICA (DTE 52), ARMADA DESDE LO QUE YA PASÓ.
 *
 * La guía acompaña a la mercadería cuando sale y la factura se hace después
 * (el reparto de la panadería, la distribuidora), o cuando se mueve entre
 * locales del mismo negocio sin venta. Hasta el 24-10-2026 era solo interna:
 * número propio, bajaba el stock y se facturaba después, pero no iba al SII.
 *
 * Dos clases, y el SII las distingue con `IndTraslado`:
 *
 *  - **1, la operación constituye venta**: la guía del despacho a un cliente.
 *    Va valorizada con los precios que se le prometieron (los mismos con que
 *    se factura después), en neto como toda factura, y despachada por el
 *    negocio hasta el cliente (`TipoDespacho` 2).
 *  - **5, traslado interno**: de un local a otro del mismo negocio. El
 *    receptor es el propio negocio, porque nadie le vende a nadie, y va SIN
 *    MONTOS: no es una venta y no lleva IVA. El destino va en `Transporte`.
 *
 * Esto solo arma los datos. El folio, el timbre, la firma, el sobre y el
 * envío son los mismos de la factura (`EmitirDteParaVentaUseCase` y los
 * crons de envío).
 */

/** "Operación constituye venta". */
export const TRASLADO_POR_VENTA = 1;
/** "Traslados internos". */
export const TRASLADO_INTERNO = 5;
/** "Despacho por cuenta del emisor a instalaciones del cliente". */
const DESPACHO_DEL_EMISOR_AL_CLIENTE = 2;

const TASA_IVA = 0.19;

export interface LineaDeGuia {
  descripcion: string;
  cantidad: number;
  /** Por unidad, IVA incluido, como se le prometió al cliente. `null` si no tiene precio. */
  precioUnitarioBruto: number | null;
  /**
   * El producto va sin IVA (huevos, por ejemplo). Ausente es con IVA, como
   * hasta el 24-10-2026, cuando la tasa no viajaba a la guía.
   */
  exenta?: boolean;
}

/** Cuántos renglones (`Detalle`) acepta el SII en una guía de despacho (DTE_v10.xsd). */
export const MAXIMO_DE_LINEAS_EN_LA_GUIA = 60;

/** Por qué una guía no puede ir electrónica y sale interna. */
export type MotivoDeGuiaInterna = 'cliente_sin_datos' | 'sin_precios' | 'demasiadas_lineas';

/**
 * La guía del despacho a un cliente, o el motivo por el que tiene que salir
 * interna.
 *
 * Sale interna si el cliente no tiene RUT y razón social (el SII no acepta una
 * guía de venta sin receptor), si algún producto va sin precio (una venta sin
 * monto no es una venta) o si tiene más de 60 renglones (el SII no la acepta). En los dos casos el comerciante lo arregla antes de
 * despachar: completando la ficha del cliente o poniéndole precio.
 */
export function guiaDeVenta(
  receptor: ReceptorDte | null,
  lineas: LineaDeGuia[],
  fecha: Date,
): Omit<DatosDteOrigen, 'emisor'> | { interna: MotivoDeGuiaInterna } {
  if (receptor === null || !receptor.rut || !receptor.razonSocial) {
    return { interna: 'cliente_sin_datos' };
  }
  if (lineas.length === 0 || lineas.some((l) => l.precioUnitarioBruto === null)) {
    return { interna: 'sin_precios' };
  }
  // MÁS DE 60 RENGLONES Y EL SII LA RECHAZA (01-12-2026), con el folio ya
  // gastado. Sale interna, como las demás que no pueden ir: la mercadería
  // sale igual y la factura de después la cubre.
  if (lineas.length > MAXIMO_DE_LINEAS_EN_LA_GUIA) {
    return { interna: 'demasiadas_lineas' };
  }
  // LA MISMA CUENTA QUE LA FACTURA QUE LA VA A CUBRIR (24-10-2026). La venta
  // saca el neto de la línea entera con IVA (`LineaVenta.subtotal`), no de un
  // neto por unidad redondeado al peso: 12,5 kg a $1.990 y 30 panes a $350 daban
  // $35.367 en la guía y $35.375 en la factura. Ahora la línea es la de la
  // venta, el IVA es lo que le queda al bruto, y el total es lo que se le
  // prometió al cliente. El precio va con sus decimales para que el precio por
  // la cantidad dé el monto (ver `renglon-del-documento`).
  let neto = 0;
  let exento = 0;
  let iva = 0;
  let total = 0;
  const detalles: DetalleDte[] = lineas.map((l, indice) => {
    const bruto = l.precioUnitarioBruto as number;
    const exenta = l.exenta === true;
    // EL PRODUCTO EXENTO VA SIN IVA, como en la factura: su línea es el bruto.
    const factor = exenta ? 1 : 1 / (1 + TASA_IVA);
    const brutoDeLaLinea = Math.round(bruto * l.cantidad);
    const monto = Math.round(brutoDeLaLinea * factor);
    if (exenta) {
      exento += monto;
    } else {
      neto += monto;
      iva += brutoDeLaLinea - monto;
    }
    total += brutoDeLaLinea;
    return {
      numeroLinea: indice + 1,
      nombre: l.descripcion,
      cantidad: l.cantidad,
      ...precioYRebajaDeLaLinea({
        cantidad: l.cantidad,
        precioUnitario: Math.round(bruto * factor),
        precioUnitarioBruto: bruto,
        descuentoBruto: 0,
        monto,
        exenta,
      }),
      monto,
      exenta,
      unidadMedida: '',
    };
  });
  return {
    fechaEmision: fecha,
    tipoDespacho: DESPACHO_DEL_EMISOR_AL_CLIENTE,
    indicadorTraslado: TRASLADO_POR_VENTA,
    receptor,
    totales: { neto, exento, iva, total },
    detalles,
    referencia: null,
  };
}

export interface LocalDeLaGuia {
  nombre: string | null;
  direccion: string | null;
  comuna?: string | null;
}

/**
 * La guía de un traslado entre locales del mismo negocio. El receptor es el
 * propio negocio y la dirección del receptor y del destino es la del local que
 * recibe, si la tiene cargada.
 */
export function guiaDeTrasladoInterno(
  emisor: EmisorFiscal,
  destino: LocalDeLaGuia,
  lineas: Array<{ descripcion: string; cantidad: number }>,
  fecha: Date,
): Omit<DatosDteOrigen, 'emisor'> {
  const direccion = destino.direccion?.trim() || null;
  const comuna = destino.comuna?.trim() || null;
  return {
    fechaEmision: fecha,
    indicadorTraslado: TRASLADO_INTERNO,
    receptor: {
      rut: emisor.rut,
      razonSocial: emisor.razonSocial,
      giro: emisor.giro,
      direccion,
      comuna,
      ciudad: null,
    },
    ...(direccion !== null || comuna !== null
      ? { transporte: { direccionDestino: direccion, comunaDestino: comuna } }
      : {}),
    totales: { neto: 0, exento: 0, iva: 0, total: 0 },
    detalles: lineas.map((l, indice) => ({
      numeroLinea: indice + 1,
      nombre: l.descripcion,
      cantidad: l.cantidad,
      precioUnitario: 0,
      monto: 0,
      exenta: false,
      unidadMedida: '',
    })),
    referencia: null,
  };
}

/** Cómo se dice en el papel por qué se mueve la mercadería. */
export function motivoDelTrasladoEnPalabras(indicador: number | undefined): string | null {
  if (indicador === TRASLADO_POR_VENTA) return 'Operación constituye venta';
  if (indicador === TRASLADO_INTERNO) return 'Traslado interno entre locales, no constituye venta';
  return null;
}
