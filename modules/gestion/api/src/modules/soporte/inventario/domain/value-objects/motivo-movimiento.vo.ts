import { ValueObject } from '@shared/domain/value-object';
import { MotivoMovimientoInvalidoException } from '../../inventario.exceptions';

export type CodigoMotivoMovimiento =
  | 'venta'
  | 'anulacion_venta'
  | 'compra'
  | 'anulacion_compra'
  | 'ajuste_manual'
  | 'reposicion'
  | 'remito'
  | 'anulacion_remito'
  | 'inicial'
  | 'merma'
  | 'produccion'
  | 'receta'
  | 'conteo'
  | 'devolucion_compra'
  | 'traspaso_salida'
  | 'traspaso_entrada'
  | 'presentacion';

interface MotivoMovimientoProps {
  codigo: CodigoMotivoMovimiento;
}

/**
 * Por qué se movió el stock. Es la pieza central de la trazabilidad heredada
 * del proyecto hermano (commit 742d0e2): TODO cambio de stock deja un
 * movimiento con su motivo — nunca se toca la cantidad sin registrar por qué.
 */
export class MotivoMovimiento extends ValueObject<MotivoMovimientoProps> {
  static readonly VENTA = new MotivoMovimiento({ codigo: 'venta' });
  static readonly ANULACION_VENTA = new MotivoMovimiento({ codigo: 'anulacion_venta' });
  static readonly COMPRA = new MotivoMovimiento({ codigo: 'compra' });
  /**
   * La salida que deshace una compra anulada. Motivo propio para que el
   * historial diga por qué bajó el stock, y para no confundirla con una merma
   * (plata perdida) ni con un reconteo.
   */
  static readonly ANULACION_COMPRA = new MotivoMovimiento({ codigo: 'anulacion_compra' });
  static readonly AJUSTE_MANUAL = new MotivoMovimiento({ codigo: 'ajuste_manual' });
  static readonly REPOSICION = new MotivoMovimiento({ codigo: 'reposicion' });
  static readonly REMITO = new MotivoMovimiento({ codigo: 'remito' });
  static readonly ANULACION_REMITO = new MotivoMovimiento({ codigo: 'anulacion_remito' });
  static readonly INICIAL = new MotivoMovimiento({ codigo: 'inicial' });
  /**
   * Lo que se perdió: se venció, se rompió, no se vendió.
   *
   * Es un motivo propio y no un `ajuste_manual` porque la pregunta que responde
   * es distinta: el ajuste corrige un error de conteo (el sistema decía mal), la
   * merma registra plata que el negocio perdió de verdad. Mezclarlos hace
   * imposible el único número que le importa al panadero y al verdulero: cuánto
   * tiró este mes.
   */
  static readonly MERMA = new MotivoMovimiento({ codigo: 'merma' });
  /**
   * Lo que el negocio FABRICÓ, no lo que compró.
   *
   * Motivo propio y no `compra` porque son plata distinta: la compra sale del
   * bolsillo y la producción sale del trabajo. Mezclarlas haría que el panadero
   * viera "compras" por el pan que amasó él, y arruinaría el único cierre que le
   * importa: produje 100, vendí 85, tiré 15.
   */
  static readonly PRODUCCION = new MotivoMovimiento({ codigo: 'produccion' });
  /**
   * Los insumos que se consumieron al preparar un plato.
   *
   * No es `venta`: lo que se vendió fue el plato, no el kilo de papas. No es
   * `produccion`: eso SUMA lo que el negocio fabricó y esto RESTA lo que la
   * cocina gastó. Con un motivo propio, el dueño puede preguntar "cuánto me
   * consumió la cocina este mes" y que el número signifique algo.
   */
  static readonly RECETA = new MotivoMovimiento({ codigo: 'receta' });
  /**
   * La corrección que dejó una TOMA DE INVENTARIO (la pantalla "Contar
   * inventario", producto por producto o desde la planilla del conteo).
   *
   * No es `ajuste_manual`: el reconteo suelto FIJA el número, y el conteo
   * aplica la DIFERENCIA entre lo contado y lo que el sistema tenía en el
   * momento en que se contó, así que respeta lo que se vendió mientras tanto.
   * Con motivo propio el historial dice "Conteo" y se puede preguntar cuánto
   * movió el último inventario.
   */
  static readonly CONTEO = new MotivoMovimiento({ codigo: 'conteo' });
  /**
   * Lo que se le devolvió al proveedor con su nota de crédito. No es merma (no
   * se perdió: se devolvió y se descontó de la deuda) ni anulación de compra
   * (la compra sigue valiendo, solo se corrige).
   */
  static readonly DEVOLUCION_COMPRA = new MotivoMovimiento({ codigo: 'devolucion_compra' });

  /**
   * La mercadería que SALIÓ de este local hacia otro del mismo negocio.
   *
   * No es venta (nadie pagó), no es merma (no se perdió: va en camino) y no es
   * ajuste. Con motivo propio el historial de cada local dice "Se mandó a
   * Norte", y el reporte de merma no cuenta lo que solo cambió de estante.
   */
  static readonly TRASPASO_SALIDA = new MotivoMovimiento({ codigo: 'traspaso_salida' });
  /**
   * La mercadería que LLEGÓ desde otro local del negocio, por lo que se envió.
   * Lo que no llegó sale aparte como `merma` ("faltó en el traspaso"), así el
   * historial cuenta las dos cosas por separado: qué mandaron y qué se perdió
   * en el camino. También es la que devuelve al origen lo de un traspaso anulado.
   */
  static readonly TRASPASO_ENTRADA = new MotivoMovimiento({ codigo: 'traspaso_entrada' });

  /**
   * El stock que pasó de una ficha a otra al JUNTARLAS: el six-pack que estaba
   * cargado aparte pasó a ser una presentación de la lata, y sus existencias
   * entraron a la lata convertidas (4 six-packs, 24 latas). No es una compra ni
   * un reconteo: nada entró ni salió del local.
   */
  static readonly PRESENTACION = new MotivoMovimiento({ codigo: 'presentacion' });

  private static readonly TODOS: ReadonlyArray<MotivoMovimiento> = [
    MotivoMovimiento.VENTA,
    MotivoMovimiento.ANULACION_VENTA,
    MotivoMovimiento.COMPRA,
    MotivoMovimiento.ANULACION_COMPRA,
    MotivoMovimiento.AJUSTE_MANUAL,
    MotivoMovimiento.REPOSICION,
    MotivoMovimiento.REMITO,
    MotivoMovimiento.ANULACION_REMITO,
    MotivoMovimiento.INICIAL,
    MotivoMovimiento.MERMA,
    MotivoMovimiento.PRODUCCION,
    MotivoMovimiento.RECETA,
    MotivoMovimiento.CONTEO,
    MotivoMovimiento.DEVOLUCION_COMPRA,
    MotivoMovimiento.TRASPASO_SALIDA,
    MotivoMovimiento.TRASPASO_ENTRADA,
    MotivoMovimiento.PRESENTACION,
  ];

  private constructor(props: MotivoMovimientoProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): MotivoMovimiento {
    const encontrado = MotivoMovimiento.TODOS.find((m) => m.codigo === codigo);
    if (encontrado === undefined) {
      throw new MotivoMovimientoInvalidoException(codigo);
    }
    return encontrado;
  }

  get codigo(): CodigoMotivoMovimiento {
    return this.props.codigo;
  }
}
