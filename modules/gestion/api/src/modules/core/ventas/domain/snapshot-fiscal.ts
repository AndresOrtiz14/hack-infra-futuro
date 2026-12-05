import { Money } from '@shared/domain/value-objects/money.vo';
import { LineaVenta } from './entities/linea-venta.entity';
import { ReceptorFiscal } from './value-objects/receptor-fiscal.vo';
import { TotalesComprobante } from './value-objects/totales-comprobante.vo';
import { FormaPago } from './value-objects/forma-pago.vo';
import { CodigoReferenciaSiiValor } from './value-objects/codigo-referencia-sii.vo';

/** Renglón del DTE tal como se emitió (snapshot; NO la entidad viva). */
export interface LineaFiscalSnapshot {
  numeroLinea: number;
  descripcion: string;
  cantidad: number;
  precioUnitario: Money;
  montoLinea: Money;
  exenta: boolean;
  unidadMedida: string;
  /**
   * Referencia al catálogo (módulo products); null si es un renglón libre.
   * Copia de `LineaVenta.productoId` — la consume `inventario`
   * (`OnComprobanteEmitidoHandler`) para descontar stock al emitir.
   */
  productoId: string | null;
  /**
   * EL PRECIO CON IVA Y LA REBAJA DE LA LÍNEA, para que el documento declare
   * el precio que se cobró (24-10-2026). `precioUnitario` es el neto por unidad
   * redondeado al peso, y por eso el SII leía 3 x 1.672 = 5.016 en una línea de
   * 5.017, y una rebaja que nunca llegaba al documento. Con estos dos, fiscal
   * escribe el precio neto con sus decimales y la rebaja en su campo.
   *
   * `null` y cero en las líneas en neto. Opcionales: los eventos de antes no
   * los traen.
   */
  precioUnitarioBruto?: Money | null;
  descuento?: Money;
  /** El casco: la garantía de un envase retornable. Va sin IVA (`exenta`). */
  garantiaEnvase?: boolean;
}

/**
 * Foto fiscal INMUTABLE de un documento (comprobante / NC / ND) al emitir. Es
 * lo que `ventas` publica para que `fiscal` arme el DTE — en lenguaje de ventas
 * (`Money`, `TasaIva`, `Rut`), NUNCA en el formato de SimpleAPI (esa traducción
 * vive solo en el adapter de `fiscal`).
 */
export interface SnapshotFiscal {
  fechaEmision: Date;
  /** true si hay ≥1 línea afecta ⇒ fiscal elige 33/39; si no, 34/41. */
  afecto: boolean;
  receptor: ReceptorFiscal;
  totales: TotalesComprobante;
  formaPago: FormaPago;
  lineas: LineaFiscalSnapshot[];
}

/**
 * Referencia al documento original que una NC/ND rectifica.
 * Ya lleva el folioOriginal porque las NC/ND solo se emiten contra comprobantes CONGELADOS.
 */
export interface ReferenciaComprobante {
  tipoDocumento: string;
  /**
   * Folio del SII del documento referenciado. `null` cuando se referencia un
   * COMPROBANTE INTERNO, que nunca pasó por el SII y por lo tanto no tiene
   * folio: esa nota de crédito revierte stock y plata puertas adentro, y el
   * módulo fiscal la ignora igual que al comprobante que referencia.
   */
  folioOriginal: number | null;
  fecha: Date;
  codRef?: CodigoReferenciaSiiValor;
}

/** Arma el snapshot fiscal desde las líneas y el receptor congelado del documento. */
export function construirSnapshotFiscal(datos: {
  fecha: Date;
  receptor: ReceptorFiscal;
  formaPago: FormaPago;
  lineas: ReadonlyArray<LineaVenta>;
}): SnapshotFiscal {
  return {
    fechaEmision: datos.fecha,
    afecto: datos.lineas.some((linea) => !linea.esExento()),
    receptor: datos.receptor,
    totales: TotalesComprobante.desdeItems(datos.lineas),
    formaPago: datos.formaPago,
    lineas: datos.lineas.map((linea, indice) => ({
      numeroLinea: indice + 1,
      descripcion: linea.descripcion,
      cantidad: linea.cantidad,
      precioUnitario: linea.precioUnitario,
      montoLinea: linea.subtotal(),
      exenta: linea.esExento(),
      unidadMedida: linea.unidadMedida,
      productoId: linea.productoId ? linea.productoId.toString() : null,
      precioUnitarioBruto: linea.precioUnitarioBruto,
      descuento: linea.descuento,
      ...(linea.esGarantiaDeEnvase() ? { garantiaEnvase: true } : {}),
    })),
  };
}
