import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';
import { StockRepository } from '../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../domain/repositories/movimiento-stock.repository';
import { StockNoEncontradoException } from '../inventario.exceptions';
import { PresentacionProductoPort } from './ports/presentacion-producto.port';
import { CostoDelProductoPort } from './ports/costo-del-producto.port';
import { FichaJuntadaPort } from './ports/ficha-juntada.port';

export interface RegistrarEntradaStockInput {
  productoId: string;
  cantidad: number;
  /** Código de motivo: compra, reposicion, anulacion_venta, etc. */
  motivo: string;
  /**
   * Id del documento origen (ej. `compra:{compraId}:{indiceLinea}`), OPCIONAL:
   * la usan los handlers de eventos para ser idempotentes ante reentrega (ver
   * `DomainEventBus`) — si ya existe un movimiento con esa referencia, la
   * entrada se ignora (no-op) en vez de duplicar stock. El uso manual desde
   * HTTP no la manda y funciona exactamente igual que antes.
   */
  referenciaId?: string;
  /**
   * `true` cuando `cantidad` viene en BULTOS y no en unidades de venta ("entran
   * 2 sacos", no "entran 50 kg"). El caso de uso convierte usando la
   * presentación que el producto tenga declarada; si no tiene, la cantidad pasa
   * tal cual.
   *
   * La conversión va acá y no en la pantalla a propósito: es una regla del
   * negocio, y equivocarse desalinea el stock para siempre.
   */
  enBultos?: boolean;
  /**
   * EN QUÉ PRESENTACIÓN viene, cuando el producto tiene más de una para
   * comprar (la caja de 24 y la de 12). Implica `enBultos`. Sin ella, la de
   * compra de siempre.
   */
  presentacionId?: string | null;
  /**
   * El precio de la factura para esta línea, NETO SIN IVA, en la MISMA unidad
   * que `cantidad` (o sea, por bulto si `enBultos`).
   *
   * Solo viene cuando la entrada es una compra. Con él, el costo del producto
   * se recalcula por promedio ponderado; sin él, el costo queda como estaba.
   * Por eso la producción, la carga manual y las anulaciones nunca ponderan:
   * no mandan precio, y no hace falta ninguna lista de excepciones.
   */
  precioUnitarioNeto?: number;
}

/**
 * Distingue "entró" de "ya estaba": la producción lo necesita para no
 * informarle al panadero que registró algo que en realidad se reconoció como
 * repetido — que era exactamente la mentira del hallazgo P5.
 */
export type ResultadoEntradaStock = 'registrado' | 'ya-estaba';

/** Suma stock (compra, reposición…). Deja un movimiento y publica stock.ajustado. */
export class RegistrarEntradaStockUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly movimientos: MovimientoStockRepository,
    private readonly publisher: EventPublisher,
    /** Opcional: los tests y los handlers que ya mandan unidades no lo necesitan. */
    private readonly presentaciones?: PresentacionProductoPort,
    /** Opcional: sin él la mercadería entra igual, solo que el costo no se mueve. */
    private readonly costos?: CostoDelProductoPort,
    /** Opcional: sin él la entrada a una ficha juntada no se convierte acá (sí en el repositorio). */
    private readonly juntadas?: FichaJuntadaPort,
  ) {}

  async execute(input: RegistrarEntradaStockInput): Promise<ResultadoEntradaStock> {
    // La conversión de bultos a unidades va ANTES de entrar a la sección
    // crítica: es una lectura del catálogo, y el contrato de `aplicar` prohíbe
    // hacer I/O adentro del lock.
    const enBultos = input.enBultos === true || (input.presentacionId ?? null) !== null;
    const enUnidades =
      enBultos && this.presentaciones !== undefined
        ? await this.presentaciones.unidadesDeBultos(input.productoId, input.cantidad, input.presentacionId)
        : input.cantidad;
    // LA FICHA QUE SE JUNTÓ EN OTRA (revisión del 24-10): la nota de crédito
    // de un six-pack vendido antes de juntar, o la compra cargada contra él,
    // entran a la lata, por seis. Se convierte acá y no solo en el repositorio
    // porque el costo que sigue es el de la lata, con las unidades de la lata.
    const base = (await this.juntadas?.aLaBase(input.productoId)) ?? null;
    const productoId = base?.productoId ?? input.productoId;
    const cantidad = base === null ? enUnidades : Math.round(enUnidades * base.factor * 1000) / 1000;

    // Misma sección crítica que la salida: recibir mercadería mientras el
    // mostrador vende leía el mismo stock que la venta y una de las dos pisaba
    // a la otra. Ver `StockRepository.aplicarMovimientoAtomico`.
    const resultado = await this.stocks.aplicarMovimientoAtomico(
      UniqueEntityId.desde(productoId),
      input.referenciaId ?? null,
      (stock) =>
        stock.registrarEntrada(
          cantidad,
          MotivoMovimiento.desdeCodigo(input.motivo),
          input.referenciaId ?? null,
        ),
    );

    if (resultado.estado === 'stock-no-encontrado') {
      throw new StockNoEncontradoException(input.productoId);
    }
    if (resultado.estado === 'ya-aplicado') {
      // Reentrega del mismo evento: no se suma de nuevo, PERO el recálculo del
      // costo corre igual. Es el arreglo del reintento perdido: si el proceso
      // se caía entre el commit del movimiento y la ponderación, la reentrega
      // salía por acá ANTES de llegar al costo y el margen quedaba falso para
      // siempre. Las unidades salen del movimiento original (leído bajo el
      // mismo lock) y la ponderación tiene su propia marca de idempotencia,
      // así que si ya se aplicó es un no-op.
      //
      // EL SALDO, EN CAMBIO, ES EL DE AHORA Y NO EL DEL MOVIMIENTO. Lo que
      // sigue es `saldoActual` y no `movimiento.cantidadResultante` porque el
      // reintento puede llegar TARDE, con otra compra ponderada en el medio, y
      // ahí el saldo previo histórico pertenece a otra época que el costo
      // actual: E1 de 10 a $100 que solo alcanzó a commitear el movimiento, E2
      // de 10 a $200 que corrió entera, y el reintento de E1 ponderando con
      // saldo previo 0 dejaba el costo en $100 — las unidades de E2 se caían
      // del divisor. Con el saldo de ahora la cuenta se hace sobre lo que hay,
      // valorizado al costo vigente, y da $150 (revisión adversaria del 25-08).
      // En el reintento inmediato —nada pasó en el medio— los dos números son
      // el mismo, así que el camino de siempre no cambia.
      await this.recalcularElCosto(
        input,
        productoId,
        resultado.movimiento.cantidad,
        resultado.saldoActual,
      );
      return 'ya-estaba';
    }
    await this.publisher.publish(resultado.stock.pullDomainEvents());

    await this.recalcularElCosto(input, productoId, cantidad, resultado.stock.cantidad);
    return 'registrado';
  }

  /**
   * EL COSTO SE RECALCULA CON LO QUE ACABA DE ENTRAR.
   *
   * Va DESPUÉS del commit y fuera de la sección crítica, y no es un detalle de
   * prolijidad: el repositorio de productos abre su propia transacción, así que
   * escribir el costo con la fila del stock todavía tomada sería una segunda
   * conexión esperando a la primera.
   *
   * LA TRAMPA DEL BULTO, que es la que hace que esta cuenta sea de una sola
   * línea y no de tres: el precio de la factura está en la MISMA unidad que
   * `input.cantidad` —si la línea dice "2 sacos a $20.000", son $20.000 el
   * saco—, mientras que lo que entró al stock son las unidades convertidas. Así
   * que la plata de la línea se calcula con la cantidad SIN convertir y la
   * división por unidad se hace UNA sola vez, al final. Multiplicar por la
   * cantidad convertida daría $20.000 por kilo: veinticinco veces el costo real,
   * en silencio, que es exactamente la clase de error que este trabajo elimina.
   */
  private async recalcularElCosto(
    input: RegistrarEntradaStockInput,
    /** El producto cuya ficha se movió: el de la línea, o su base si se juntó. */
    productoId: string,
    unidadesIngresadas: number,
    /**
     * El saldo de la ficha DESPUÉS de que estas unidades entraron, leído lo
     * más cerca posible del momento de ponderar: en la entrada nueva es el que
     * dejó el movimiento; en la reentrega es el saldo de AHORA, porque el que
     * dejó el movimiento puede ser de otra época (ver arriba).
     */
    saldoResultante: number,
  ): Promise<void> {
    if (this.costos === undefined) return;
    if (input.motivo !== 'compra') return;
    if (input.precioUnitarioNeto === undefined) return;
    if (!(await this.costos.loActualizaLaCompra())) return;

    // EL SALDO DE ANTES ES EL DEL NEGOCIO ENTERO, no el de este local. El
    // costo es uno solo por negocio: ponderarlo con el saldo de la sucursal
    // donde llegó la factura (que puede estar en cero mientras la bodega tiene
    // cien) dejaba el costo de las cien en el precio de esta compra. Lo de este
    // local sale de la ficha que ya se movió (sin volver a leerla); lo de los
    // demás se suma aparte. Un saldo negativo, acá o allá, cuenta como cero.
    const enEsteLocal = Math.max(saldoResultante - unidadesIngresadas, 0);
    const enLosDemas = await this.stocks.saldoEnOtrosLocales(UniqueEntityId.desde(productoId));
    await this.costos.ponderarPorCompra({
      productoId,
      saldoPrevio: enEsteLocal + enLosDemas,
      unidadesIngresadas,
      netoPagado: input.precioUnitarioNeto * input.cantidad,
      // La misma referencia de la entrada: es la marca que hace que la
      // reentrega no pondere dos veces, y que el reintento tardío pondere.
      referenciaId: input.referenciaId ?? null,
    });
  }
}
