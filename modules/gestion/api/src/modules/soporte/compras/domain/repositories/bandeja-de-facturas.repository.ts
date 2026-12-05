import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EstadoDelTimbre } from '../factura-del-proveedor/timbre';

/** Un documento que llegó a la casilla, antes de que alguien lo revise. */
export interface DocumentoQueLlego {
  tipoDte: number;
  folio: number;
  /** RUT del emisor, en la forma canónica sin puntos ('76123456-0'). */
  rutEmisor: string;
  razonSocialEmisor: string;
  montoTotal: number;
  /** 'AAAA-MM-DD'. */
  fechaEmision: string;
  /** Quién mandó el correo. Sirve para saber de dónde salió, no para decidir nada. */
  remitente: string;
  nombreArchivo: string;
  /** El XML de ESTE documento, tal cual llegó: es el documento, y no se puede reconstruir. */
  xml: string;
  /**
   * Huella del XML. Dos versiones distintas del mismo folio quedan las dos: si
   * la primera es falsa, no puede tapar a la verdadera que llega después.
   */
  huella: string;
  /** Lo que dijo la revisión del timbre. Ver `revisarTimbre`. */
  timbre: EstadoDelTimbre;
  motivoDelTimbre: string | null;
  recibidoEn: Date;
}

export interface DocumentoDeLaBandeja {
  id: string;
  tipoDte: number;
  folio: number;
  rutEmisor: string;
  razonSocialEmisor: string;
  montoTotal: number;
  fechaEmision: string;
  remitente: string;
  recibidoEn: Date;
  timbre: EstadoDelTimbre;
  motivoDelTimbre: string | null;
  /** Cuántas versiones distintas de este mismo folio llegaron. Más de una es sospechoso. */
  versiones: number;
}

/**
 * LA BANDEJA DE LO QUE LLEGÓ A LA CASILLA.
 *
 * Guarda los documentos que los proveedores mandan al correo de facturas del
 * negocio, hasta que alguien los revise. No mueve stock ni deudas: eso pasa
 * recién cuando la persona confirma, por el mismo camino que la factura que se
 * sube a mano.
 *
 * "YA ESTÁ CARGADA" NO SE ANOTA, SE PREGUNTA: la factura pudo cargarse desde la
 * bandeja, subiendo el mismo XML a mano, o anularse después. Un estado guardado
 * acá se desfasaría de la verdad, que está en las compras. Solo cuentan la
 * factura y la exenta: una nota de crédito con el mismo número que una factura
 * cargada NO está cargada.
 */
export abstract class BandejaDeFacturasRepository {
  /** Guarda el documento si no estaba. `false` si ya había llegado antes. */
  abstract guardarSiEsNuevo(documento: DocumentoQueLlego): Promise<boolean>;

  /**
   * Lo que falta revisar: lo que llegó, no se descartó y no está cargado, lo más
   * nuevo primero y con tope. `total` es cuántos hay en verdad.
   */
  abstract porRevisar(tope: number): Promise<{ documentos: DocumentoDeLaBandeja[]; total: number }>;

  /** Cuántos documentos nuevos llegaron al negocio desde ese momento. Para el tope diario. */
  abstract llegadosDesde(desde: Date): Promise<number>;

  abstract archivo(id: UniqueEntityId): Promise<{ nombreArchivo: string; xml: string } | null>;

  /** Lo saca de la bandeja sin borrarlo. `false` si no existe. */
  abstract descartar(id: UniqueEntityId, cuando: Date): Promise<boolean>;
}
