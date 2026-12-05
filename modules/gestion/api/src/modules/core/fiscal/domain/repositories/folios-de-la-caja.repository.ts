import { TipoDte } from '../value-objects/tipo-dte.vo';

/**
 * Cuántos folios más caben bajo los dos topes, o cuál se alcanzó. Lo usan los
 * dos repositorios, para que la cuenta sea una sola.
 */
export function cuantosCaben(
  topes: TopesDeFoliosSinUsar,
  sinUsar: { deLaCaja: number; delNegocio: number },
): { caben: number } | FoliosSinUsarAlTope {
  if (sinUsar.deLaCaja >= topes.porCaja) {
    return { tope: 'caja', sinUsar: sinUsar.deLaCaja, maximo: topes.porCaja };
  }
  if (sinUsar.delNegocio >= topes.porNegocio) {
    return { tope: 'negocio', sinUsar: sinUsar.delNegocio, maximo: topes.porNegocio };
  }
  return {
    caben: Math.min(topes.porCaja - sinUsar.deLaCaja, topes.porNegocio - sinUsar.delNegocio),
  };
}

/** Un bloque de folios seguidos que se apartó para una caja, con lo que ya usó. */
export interface ReservaDeFoliosDeLaCaja {
  reservaId: string;
  dispositivoId: string;
  sucursalId: string;
  tipoDte: number;
  /** El lote del que salieron: cada folio se timbra con la llave de su lote. */
  cafId: string;
  desde: number;
  hasta: number;
  creadaEn: Date;
  /** Día chileno (AAAA-MM-DD) desde el que el lote ya no sirve. La caja tiene que usarlos antes. */
  venceEl: string;
  /** Los folios del bloque que ya quedaron en una venta, de menor a mayor. */
  usados: number[];
  /** Los que se anularon sin usar porque la caja se dio por perdida, de menor a mayor. */
  anulados: number[];
}

/** El folio que la caja ya imprimió en la boleta de una venta. */
export interface FolioDeLaCajaDeUnaVenta {
  ventaId: string;
  dispositivoId: string;
  tipoDte: number;
  folio: number;
  cafId: string;
  /** El ambiente del SII en que se apartó (certificación o producción). */
  ambiente: string;
}

export interface PedidoDeFoliosDeLaCaja {
  dispositivoId: string;
  sucursalId: string;
  tipoDte: TipoDte;
  /** Solo se aparta de los lotes de este RUT. Sin él (o `null`), de cualquiera, como antes. */
  rutEmisor?: string | null;
  cantidad: number;
  /** La misma clave es el mismo pedido: el reintento no aparta un segundo bloque. */
  claveIdempotencia: string | null;
  hoy: Date;
  /**
   * Lo más que puede quedar apartado sin usar, de este tipo y en este
   * ambiente, en ESTA caja y en todo el negocio. Sin topes, no se mira.
   */
  topes?: TopesDeFoliosSinUsar;
}

export interface TopesDeFoliosSinUsar {
  porCaja: number;
  porNegocio: number;
}

/**
 * El pedido no cabe: la caja (o el negocio) ya tiene apartados sin usar
 * hasta el tope. Los de un lote vencido no cuentan, porque ya no se pueden
 * imprimir.
 */
export interface FoliosSinUsarAlTope {
  tope: 'caja' | 'negocio';
  sinUsar: number;
  maximo: number;
}

export interface UsoDeFolioDeLaCaja {
  ventaId: string;
  dispositivoId: string;
  tipoDte: TipoDte;
  folio: number;
  usadoEn: Date;
}

/**
 * Qué pasó al anotar el folio de una venta. El repositorio no escribe
 * mensajes: dice qué encontró, y el caso de uso se lo cuenta a la persona.
 */
export type ResultadoDeApartarFolio =
  | 'apartado'
  /** El reintento de la misma venta con el mismo folio: no cambia nada. */
  | 'ya_era_suyo'
  /** Ese número no está apartado para ninguna caja, de ese tipo y en este ambiente. */
  | 'no_esta_apartado'
  | 'de_otra_caja'
  | 'usado_por_otra_venta'
  /** La venta ya tiene OTRO folio de la caja. */
  | 'la_venta_tiene_otro'
  /** El folio se anuló sin usar: la caja se dio por perdida. */
  | 'anulado';

/**
 * Lo que tiene una caja de un tipo de boleta, para la pantalla de quien
 * administra la boleta electrónica. Los números van sueltos; los rangos los
 * arma el caso de uso.
 */
export interface FoliosDeUnaCajaPorTipo {
  dispositivoId: string;
  /** El local del último bloque que apartó: una caja puede haberse cambiado de local. */
  sucursalId: string;
  /** El nombre de ese local, o `null` si ya no existe. */
  local: string | null;
  tipoDte: number;
  apartados: number;
  usados: number;
  /** Los que no quedaron en ninguna venta ni se anularon, de menor a mayor. */
  sinUsar: number[];
  /** Los que se anularon porque la caja se dio por perdida, de menor a mayor. */
  anulados: number[];
  ultimoApartadoEn: Date;
  /** Cuándo subió la última venta con un folio de esta caja; `null` si nunca. */
  ultimoUsoEn: Date | null;
}

export interface AnulacionDeLaCaja {
  dispositivoId: string;
  motivo: string;
  /** El día chileno ('AAAA-MM-DD'): a ese resumen diario pertenecen los anulados. */
  dia: string;
  anuladoEn: Date;
}

/** Un folio que quedó anulado en esta pasada. */
export interface FolioAnuladoDeLaCaja {
  tipoDte: number;
  folio: number;
}

/**
 * LOS FOLIOS QUE SE APARTA CADA CAJA INSTALADA (30-10-2026).
 *
 * La caja vende sin internet y desde 2026 la boleta impresa puede ir sin
 * timbre (Res. Ex. 207): le basta con números de folio que nadie más vaya a
 * usar. Se los aparta con este repositorio, en bloques seguidos de un solo
 * lote, y después, al subir cada venta, se anota qué folio llevó.
 *
 * Apartar avanza el MISMO contador del lote y bajo el MISMO candado que la
 * asignación de folios de siempre: lo apartado ya no existe para las ventas
 * en línea, y dos pedidos a la vez no reciben los mismos números.
 */
export abstract class FoliosDeLaCajaRepository {
  /**
   * Aparta hasta `cantidad` folios seguidos del primer lote vigente con
   * saldo. Si el lote tiene menos, entrega lo que le queda (nunca arma un
   * bloque con dos lotes). `null` si no hay lote con folios. Con una clave
   * ya usada devuelve el bloque de esa vez, sin apartar otro.
   *
   * Con `topes`, entrega solo lo que cabe bajo los dos, y si no cabe ninguno
   * contesta cuál se alcanzó sin apartar nada. Se mira bajo el mismo candado
   * que aparta: dos pedidos a la vez no pasan el tope juntos.
   */
  abstract apartar(
    pedido: PedidoDeFoliosDeLaCaja,
  ): Promise<{ reserva: ReservaDeFoliosDeLaCaja; yaExistia: boolean } | FoliosSinUsarAlTope | null>;

  /** Los bloques de ESA caja en el ambiente activo, el más viejo primero. */
  abstract delDispositivo(dispositivoId: string): Promise<ReservaDeFoliosDeLaCaja[]>;

  /**
   * Anota que la venta salió con ese folio. Solo si el folio está apartado
   * para ESA caja, de ese tipo y en este ambiente, y nadie más lo usó.
   */
  abstract anotarEnLaVenta(uso: UsoDeFolioDeLaCaja): Promise<ResultadoDeApartarFolio>;

  /** El folio de la caja con que salió la venta, o `null` si salió sin uno. */
  abstract deLaVenta(ventaId: string): Promise<FolioDeLaCajaDeUnaVenta | null>;

  /** Las cajas del negocio con sus folios, una entrada por caja y tipo, en el ambiente activo. */
  abstract porCaja(): Promise<FoliosDeUnaCajaPorTipo[]>;

  /**
   * ANULA TODOS LOS FOLIOS SIN USAR DE ESA CAJA, en una transacción: los marca
   * anulados acá y los inscribe en el registro de folios anulados (el que lee
   * el resumen diario). Devuelve solo los que anuló esta vez: los que ya
   * estaban anulados o ya quedaron en una venta no se tocan, así que repetirlo
   * no cambia nada.
   */
  abstract anularLosSinUsar(anulacion: AnulacionDeLaCaja): Promise<FolioAnuladoDeLaCaja[]>;
}
