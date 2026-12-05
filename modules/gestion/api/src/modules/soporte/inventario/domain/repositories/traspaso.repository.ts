import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../entities/stock-producto.entity';
import { MovimientoDelTraspaso, Traspaso } from '../entities/traspaso.entity';

/** Qué pasó con un movimiento del traspaso que no se pudo escribir. */
export type ProblemaDelMovimiento =
  | { tipo: 'sin-ficha'; movimiento: MovimientoDelTraspaso }
  | { tipo: 'sin-stock'; movimiento: MovimientoDelTraspaso; disponible: number };

export type ResultadoDeLaTransicion =
  | {
      estado: 'hecho';
      traspaso: Traspaso;
      /** Las fichas que se movieron, con sus eventos pendientes (stock bajo, ajustado). */
      stocks: StockProducto[];
    }
  /** El traspaso ya estaba donde se pedía: no se movió nada. */
  | { estado: 'ya-estaba'; traspaso: Traspaso }
  | { estado: 'no-encontrado' };

/**
 * Persistencia del traspaso entre locales.
 *
 * LA REGLA QUE IMPORTA está en `transicionAtomica`: el cambio de estado del
 * traspaso y TODOS sus movimientos de stock, en los dos locales, entran en
 * UNA transacción. O sale la mercadería y el traspaso dice "enviado", o no
 * pasa ninguna de las dos.
 */
export abstract class TraspasoRepository {
  /**
   * Guarda un traspaso nuevo con el número que sigue en el negocio. `armar`
   * recibe ese número y devuelve el traspaso.
   *
   * Con la misma `clave` devuelve el que ya existía (`yaExistia`), sin crear
   * otro: el doble toque de "Guardar" no arma dos traspasos.
   */
  abstract crear(
    clave: string | null,
    armar: (numero: number) => Traspaso,
  ): Promise<{ traspaso: Traspaso; yaExistia: boolean }>;

  abstract buscarPorId(id: UniqueEntityId): Promise<Traspaso | null>;

  /**
   * Toma el traspaso CON CANDADO, corre `aplicar` (el método del agregado que
   * cambia el estado y devuelve qué mover) y escribe el traspaso y los
   * movimientos de stock, cada uno EN SU LOCAL, en la misma transacción.
   *
   * El candado del traspaso es lo que hace que recibirlo dos veces a la vez
   * no duplique: el segundo espera, lo lee ya recibido, `aplicar` devuelve
   * `null` y no se escribe nada.
   *
   * Orden de los candados: el traspaso primero, después las fichas ordenadas
   * por (local, producto). Toda otra transacción de stock toma fichas de un
   * solo local ordenadas por producto, así que nadie los pide al revés.
   *
   * `aplicar` corre adentro: cálculo en memoria y nada más. Si lanza, se
   * revierte todo. Si un movimiento no se puede escribir (sin ficha en el
   * origen, sin stock), se revierte todo y se llama a `problema`, que decide
   * qué excepción sube (con el nombre del producto y del local).
   */
  abstract transicionAtomica(
    id: UniqueEntityId,
    aplicar: (traspaso: Traspaso) => MovimientoDelTraspaso[] | null,
    problema: (traspaso: Traspaso, p: ProblemaDelMovimiento) => Error,
  ): Promise<ResultadoDeLaTransicion>;
}
