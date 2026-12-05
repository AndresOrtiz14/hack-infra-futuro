import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { LineaCompra } from './linea-compra.entity';
import { EstadoFacturaCompra } from '../value-objects/estado-factura-compra.vo';
import { TipoDocumentoCompra } from '../value-objects/tipo-documento-compra.vo';
import { MedioPago } from '../value-objects/medio-pago.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { TotalesCompra } from '../value-objects/totales-compra.vo';
import { Money } from '@shared/domain/value-objects/money.vo';
import {
  calcularIlaDeLaCompra,
  CorreccionIla,
  IlaPorCodigo,
} from '../impuesto-a-las-bebidas-de-la-compra';
import { CompraPagada } from '../events/compra-pagada.event';
import { CompraIngresada } from '../events/compra-ingresada.event';
import { CompraAnulada } from '../events/compra-anulada.event';
import { CompraAbonada } from '../events/compra-abonada.event';
import { NotaDeCreditoDeCompraRegistrada } from '../events/nota-de-credito-de-compra-registrada.event';
import {
  NumeroDocumentoVacioException,
  FacturaCompraSinItemsException,
  CompraNoPagableException,
  CompraNoAnulableException,
  AbonoInvalidoException,
  CompraConAbonosNoAnulableException,
} from '../../compras.exceptions';

/**
 * UN PAGO PARCIAL A LA FACTURA.
 *
 * El proveedor de la distribuidora cobra la factura de $800.000 en tres
 * semanas: $300.000 hoy, $300.000 el lunes y el resto a fin de mes. Antes la
 * factura solo se podía pagar entera, así que el comerciante la dejaba
 * "pendiente" por el total aunque ya hubiera pagado casi todo, o la marcaba
 * pagada antes de tiempo y la caja quedaba con plata que ya no estaba.
 */
export interface AbonoCompra {
  id: string;
  fecha: Date;
  monto: Money;
  cuentaId: string;
  medioPago: string;
}

export interface FacturaCompraProps {
  /** Referencia por id al agregado Proveedor (mismo módulo, distinto agregado). */
  proveedorId: UniqueEntityId;
  /** Fecha del documento; SIEMPRE viene por parámetro (reloj nunca implícito). */
  fecha: Date;
  /** Con qué papel llegó: factura, boleta o nada. Manda sobre el IVA. */
  tipoDocumento: TipoDocumentoCompra;
  /**
   * Folio del papel/DTE del proveedor; texto libre no vacío (RN-04) cuando es
   * factura, y `null` cuando la compra llegó sin papel numerado.
   */
  numeroDocumento: string | null;
  items: LineaCompra[];
  estado: EstadoFacturaCompra;
  /** Cuenta de tesorería (otro módulo, referencia por id); null hasta pagar. */
  cuentaId: UniqueEntityId | null;
  /** Con qué se pagó; null hasta pagar. */
  medioPago: MedioPago | null;
  /**
   * Los totales que declara el XML del proveedor, cuando la compra entró desde
   * ahí. Null en la compra cargada a mano, que deriva los suyos de los
   * renglones. Ver `TotalesCompra.delDocumento`.
   */
  totalesDelDocumento?: TotalesCompra | null;
  /**
   * Cuánto se pagó de impuesto a las bebidas por código, con su tasa. Vacío en
   * las compras sin ILA y en las anteriores al 18-10-2026, que solo guardaban
   * el monto total. Ver `IlaPorCodigo`.
   */
  ilaPorCodigo?: IlaPorCodigo[];
  /** Hasta cuándo hay para pagarla (FchVenc del XML, o la que se anotó a mano). */
  fechaVencimiento?: Date | null;
  abonos?: AbonoCompra[];
  /** Solo la nota de crédito: la factura que corrige. */
  facturaReferenciaId?: UniqueEntityId | null;
  /** Solo la nota de crédito: si la mercadería volvió al proveedor (sale del stock). */
  devuelveMercaderia?: boolean;
}

/**
 * Factura recibida de un proveedor. A diferencia del registro "sin items
 * detallados" de la referencia Django, acá SÍ detalla sus renglones
 * (LineaCompra) y los totales son derivados (TotalesCompra.desdeItems):
 * no hay campo total que pueda desincronizarse. El IVA nace chileno
 * (TasaIva 19/0 de @shared) — las tasas del sistema anterior, que era
 * argentino, NO se portan: acá el IVA es 19% o exento y no hay más casos.
 */
export class FacturaCompra extends AggregateRoot<FacturaCompraProps> {
  private constructor(props: FacturaCompraProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: {
    /**
     * El id de ESTE intento de compra, cuando la pantalla manda su clave: el
     * reintento produce el mismo id y encuentra la compra ya guardada. Sin él
     * se sortea uno, como siempre.
     */
    id?: UniqueEntityId;
    proveedorId: UniqueEntityId;
    fecha: Date;
    numeroDocumento?: string | null;
    items: LineaCompra[];
    /** Por defecto factura: es lo que venía haciendo todo lo ya cargado. */
    tipoDocumento?: TipoDocumentoCompra;
    /** Solo cuando entra desde el XML del proveedor: mandan sobre los renglones. */
    totalesDelDocumento?: TotalesCompra | null;
    /**
     * El impuesto a las bebidas por código que declara el XML. Solo con
     * `totalesDelDocumento`: a mano se calcula de los renglones.
     */
    ilaPorCodigo?: IlaPorCodigo[];
    /**
     * A mano: el total de un código corregido para que calce con el papel. El
     * proveedor redondea a su manera, y gana lo que dice la factura.
     */
    correccionesIla?: CorreccionIla[];
    fechaVencimiento?: Date | null;
    facturaReferenciaId?: UniqueEntityId | null;
    devuelveMercaderia?: boolean;
  }): FacturaCompra {
    const tipoDocumento = props.tipoDocumento ?? TipoDocumentoCompra.FACTURA;
    const folio = (props.numeroDocumento ?? '').trim();
    if (tipoDocumento.exigeFolio() && folio === '') {
      throw new NumeroDocumentoVacioException();
    }
    if (props.items.length === 0) {
      throw new FacturaCompraSinItemsException();
    }
    // SIN FACTURA NO HAY IVA QUE RECUPERAR. Lo que se pagó en la feria es
    // costo entero, así que las líneas nacen exentas venga lo que venga de la
    // pantalla: dejar que el mostrador declare 19% acá inflaría el crédito
    // fiscal con IVA que nadie puede probar.
    //
    // Y SIN FACTURA TAMPOCO HAY IMPUESTO A LAS BEBIDAS APARTE: la boleta del
    // supermercado ya lo trae adentro del precio, que es lo que se anota.
    // Sumárselo encima lo cobraría dos veces en el costo.
    const desdeXml = tipoDocumento.daCreditoFiscal() && props.totalesDelDocumento != null;
    let ilaPorCodigo: IlaPorCodigo[] = [];
    let items: LineaCompra[];
    if (!tipoDocumento.daCreditoFiscal()) {
      items = props.items.map((item) => FacturaCompra.copiarLinea(item, { tasaIva: TasaIva.EXENTO }));
    } else if (desdeXml) {
      // Del XML los montos ya vienen repartidos por renglón y cuadrados con el
      // documento: no se recalculan.
      items = [...props.items];
      ilaPorCodigo = [...(props.ilaPorCodigo ?? [])];
    } else {
      // A MANO: el impuesto a las bebidas se calcula con el código que cada
      // renglón trae de la ficha del producto, sobre la suma de cada código.
      const ila = calcularIlaDeLaCompra(
        props.items.map((item) => ({ codigoIla: item.codigoIla, neto: item.neto().pesos })),
        props.correccionesIla,
      );
      items = props.items.map((item, i) =>
        FacturaCompra.copiarLinea(item, { impuestoAdicional: Money.desdePesos(ila.porLinea[i]) }),
      );
      ilaPorCodigo = ila.porCodigo;
    }
    const factura = new FacturaCompra({
      proveedorId: props.proveedorId,
      fecha: props.fecha,
      tipoDocumento,
      // Vacío se guarda como null y no como '': el índice único deja convivir
      // muchas compras sin folio del mismo puesto de la feria, y con '' la
      // segunda del día chocaba con la primera.
      numeroDocumento: folio === '' ? null : folio,
      items,
      estado: EstadoFacturaCompra.PENDIENTE,
      cuentaId: null,
      medioPago: null,
      // El documento solo manda cuando da crédito fiscal: es la factura del
      // proveedor, que es lo único que llega en XML.
      totalesDelDocumento: tipoDocumento.daCreditoFiscal() ? (props.totalesDelDocumento ?? null) : null,
      ilaPorCodigo,
      fechaVencimiento: props.fechaVencimiento ?? null,
      abonos: [],
    }, props.id);

    if (tipoDocumento.esNotaDeCredito()) {
      // LA NOTA DE CRÉDITO NO SE PAGA: se descuenta de la factura que corrige
      // (eso lo hace el caso de uso, que ve las dos), y no mete mercadería:
      // la saca si se devolvió.
      factura.props.estado = EstadoFacturaCompra.APLICADA;
      factura.props.facturaReferenciaId = props.facturaReferenciaId ?? null;
      factura.props.devuelveMercaderia = props.devuelveMercaderia === true;
      factura.record(
        new NotaDeCreditoDeCompraRegistrada(
          factura.id.toString(),
          factura.props.proveedorId.toString(),
          factura.props.facturaReferenciaId?.toString() ?? null,
          factura.props.devuelveMercaderia ?? false,
          factura.items.map((i) => ({
            productoId: i.productoId.toString(),
            cantidad: i.cantidad,
            enBultos: i.enBultos,
            ...(i.presentacionId !== null ? { presentacionId: i.presentacionId } : {}),
            netoLinea: i.neto().pesos,
          })),
          factura.totales.total,
        ),
      );
      return factura;
    }

    factura.record(
      new CompraIngresada(
        factura.id.toString(),
        factura.items.map(i => ({
          productoId: i.productoId.toString(),
          cantidad: i.cantidad,
          descartado: i.descartado,
          enBultos: i.enBultos,
          // Solo cuando viene en una presentación elegida: así el evento de
          // siempre sigue siendo el mismo.
          ...(i.presentacionId !== null ? { presentacionId: i.presentacionId } : {}),
          // El precio de la línea, en pesos. Cuando la compra no da crédito
          // fiscal (boleta, feria) las líneas ya se forzaron a EXENTO más
          // arriba, así que lo que viaja es el costo entero que se pagó, que es
          // lo correcto: sin factura no hay IVA que recuperar. Lleva sumada la
          // parte del impuesto a las bebidas que es costo, que el IVA no es.
          precioUnitarioNeto: i.costoUnitario(),
        }))
      )
    );

    return factura;
  }

  static desdePersistencia(props: FacturaCompraProps, id: UniqueEntityId): FacturaCompra {
    return new FacturaCompra(props, id);
  }

  /** El mismo renglón con algo cambiado. Los renglones no se mutan. */
  private static copiarLinea(
    item: LineaCompra,
    cambios: { tasaIva?: TasaIva; impuestoAdicional?: Money },
  ): LineaCompra {
    const sinIla = cambios.tasaIva !== undefined;
    return LineaCompra.crear({
      productoId: item.productoId,
      descripcion: item.descripcion,
      cantidad: item.cantidad,
      precioUnitario: item.precioUnitario,
      tasaIva: cambios.tasaIva ?? item.tasaIva,
      descartado: item.descartado,
      enBultos: item.enBultos,
      presentacionId: item.presentacionId,
      impuestoAdicional: sinIla ? Money.cero() : (cambios.impuestoAdicional ?? item.impuestoAdicional),
      codigoIla: sinIla ? null : item.codigoIla,
    });
  }

  get proveedorId(): UniqueEntityId {
    return this.props.proveedorId;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get numeroDocumento(): string | null {
    return this.props.numeroDocumento;
  }

  get tipoDocumento(): TipoDocumentoCompra {
    return this.props.tipoDocumento;
  }

  /** `true` si esta compra va al registro de compras del SII. */
  daCreditoFiscal(): boolean {
    return this.props.tipoDocumento.daCreditoFiscal();
  }

  get items(): ReadonlyArray<LineaCompra> {
    return this.props.items;
  }

  get estado(): EstadoFacturaCompra {
    return this.props.estado;
  }

  get cuentaId(): UniqueEntityId | null {
    return this.props.cuentaId;
  }

  get medioPago(): MedioPago | null {
    return this.props.medioPago;
  }

  /**
   * RN-09: totales derivados de los ítems, nunca almacenados sueltos. La única
   * excepción es la factura que entró desde el XML del proveedor: ahí mandan
   * los totales que el proveedor declaró al SII, y los renglones ya se cuadraron
   * a ellos al leerla.
   */
  get totales(): TotalesCompra {
    return this.props.totalesDelDocumento ?? TotalesCompra.desdeItems(this.props.items);
  }

  /** El impuesto a las bebidas pagado, por código y con su tasa. */
  get ilaPorCodigo(): ReadonlyArray<IlaPorCodigo> {
    return this.props.ilaPorCodigo ?? [];
  }

  /** Si entró desde el XML del proveedor y no tipeada a mano. */
  get desdeXml(): boolean {
    return this.props.totalesDelDocumento != null;
  }

  /** Hasta cuándo hay para pagarla, o `null` si no se sabe. */
  get fechaVencimiento(): Date | null {
    return this.props.fechaVencimiento ?? null;
  }

  get facturaReferenciaId(): UniqueEntityId | null {
    return this.props.facturaReferenciaId ?? null;
  }

  get devuelveMercaderia(): boolean {
    return this.props.devuelveMercaderia === true;
  }

  esNotaDeCredito(): boolean {
    return this.props.tipoDocumento.esNotaDeCredito();
  }

  /**
   * LA NOTA DE CRÉDITO REBAJA LO QUE SE DEBE de esta factura. Se anota como un
   * abono que no sale de ninguna caja (medio `nota_credito`), así el saldo y la
   * lista dicen lo mismo. Si la nota es por más de lo que se debe, se rebaja
   * hasta cero y el resto queda como plata que el proveedor tiene que devolver
   * o descontar de la próxima: eso lo dice la pantalla. Devuelve lo aplicado.
   */
  rebajarConNotaDeCredito(notaId: string, monto: Money, fecha: Date): Money {
    if (!this.props.estado.esPendiente()) return Money.cero();
    const yaAplicada = this.abonos.find((a) => a.id === `nc:${notaId}`);
    if (yaAplicada !== undefined) return yaAplicada.monto;
    const saldo = this.saldo;
    const aplica = monto.pesos >= saldo.pesos ? saldo : monto;
    if (aplica.pesos <= 0) return Money.cero();
    this.props.abonos = [
      ...this.abonos,
      { id: `nc:${notaId}`, fecha, monto: aplica, cuentaId: '', medioPago: 'nota_credito' },
    ];
    if (saldo.restar(aplica).esCero()) this.props.estado = EstadoFacturaCompra.PAGADA;
    return aplica;
  }

  /** Corrige o pone la fecha de vencimiento a mano (la factura en papel no la trae en el XML). */
  cambiarVencimiento(fecha: Date | null): void {
    this.props.fechaVencimiento = fecha;
  }

  get abonos(): ReadonlyArray<AbonoCompra> {
    return this.props.abonos ?? [];
  }

  /** Lo que ya se le pagó al proveedor con abonos. */
  get abonado(): Money {
    return this.abonos.reduce((suma, a) => suma.sumar(a.monto), Money.cero());
  }

  /** Lo que falta pagar: el total menos los abonos, y cero si ya está pagada o anulada. */
  get saldo(): Money {
    if (!this.props.estado.esPendiente()) return Money.cero();
    return this.totales.total.restar(this.abonado);
  }

  /**
   * PAGA UNA PARTE. Si el abono completa el total, la factura queda pagada:
   * no hace falta un segundo paso para "cerrarla".
   */
  abonar(input: { abonoId: string; cuentaId: UniqueEntityId; medioPago: MedioPago; monto: Money; fecha: Date }): void {
    if (!this.props.estado.esPendiente()) {
      throw new CompraNoPagableException(this.id.toString(), this.props.estado.codigo);
    }
    const saldo = this.saldo;
    if (input.monto.pesos <= 0 || input.monto.pesos > saldo.pesos) {
      throw new AbonoInvalidoException(input.monto.pesos, saldo.pesos);
    }
    this.props.abonos = [
      ...this.abonos,
      {
        id: input.abonoId,
        fecha: input.fecha,
        monto: input.monto,
        cuentaId: input.cuentaId.toString(),
        medioPago: input.medioPago.codigo,
      },
    ];
    const queda = saldo.restar(input.monto);
    if (queda.esCero()) {
      this.props.estado = EstadoFacturaCompra.PAGADA;
      this.props.cuentaId = input.cuentaId;
      this.props.medioPago = input.medioPago;
    }
    this.record(
      new CompraAbonada(
        this.id.toString(),
        this.props.proveedorId.toString(),
        input.abonoId,
        input.cuentaId.toString(),
        input.medioPago.codigo,
        input.monto,
        queda,
      ),
    );
  }

  /**
   * RN-10: paga la factura desde una cuenta de tesorería. Solo una compra
   * pendiente se puede pagar; registra `compra.pagada` para que tesoreria
   * descuente el saldo de la cuenta.
   */
  pagar(cuentaId: UniqueEntityId, medioPago: MedioPago): void {
    if (!this.props.estado.esPendiente()) {
      throw new CompraNoPagableException(this.id.toString(), this.props.estado.codigo);
    }
    // LO QUE SALE DE LA CAJA ES EL SALDO, no el total: lo abonado ya salió.
    const saldo = this.saldo;
    this.props.estado = EstadoFacturaCompra.PAGADA;
    this.props.cuentaId = cuentaId;
    this.props.medioPago = medioPago;
    this.record(
      new CompraPagada(
        this.id.toString(),
        this.props.proveedorId.toString(),
        cuentaId.toString(),
        medioPago.codigo,
        saldo,
      ),
    );
  }

  /** RN-11: solo una compra pendiente se puede anular; pagada NO se anula. */
  anular(): void {
    if (!this.props.estado.esPendiente()) {
      throw new CompraNoAnulableException(this.id.toString(), this.props.estado.codigo);
    }
    // Con abonos ya salió plata de la caja por esta factura: anularla dejaría
    // esos pagos colgando de un documento que no existe.
    if (this.abonos.length > 0) {
      const enPlata = this.abonos.filter((a) => a.medioPago !== 'nota_credito').reduce((s, a) => s + a.monto.pesos, 0);
      throw new CompraConAbonosNoAnulableException(enPlata, this.abonos.some((a) => a.medioPago === 'nota_credito'));
    }
    this.props.estado = EstadoFacturaCompra.ANULADA;
    this.record(
      new CompraAnulada(
        this.id.toString(),
        this.props.items.map(i => ({ productoId: i.productoId.toString(), cantidad: i.cantidad }))
      )
    );
  }
}
