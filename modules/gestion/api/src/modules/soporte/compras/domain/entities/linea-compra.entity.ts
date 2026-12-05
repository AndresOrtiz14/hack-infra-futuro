import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import {
  DescripcionArticuloVaciaException,
  CantidadArticuloInvalidaException,
  PrecioUnitarioInvalidoException,
} from '../../compras.exceptions';

interface LineaCompraProps {
  productoId: UniqueEntityId;
  /** Texto libre del papel/DTE del proveedor; no referencia al catálogo propio. */
  descripcion: string;
  /** Admite decimales (kg); siempre > 0. */
  cantidad: number;
  /** Precio unitario neto (sin IVA), CLP entero; ≥ 0. */
  precioUnitario: Money;
  /** IVA chileno de @shared: 19% o exento, y no hay más casos. */
  tasaIva: TasaIva;
  /**
   * CUÁNTO DE ESTE RENGLÓN SE TIRÓ AL ABRIR EL CAJÓN.
   *
   * La verdulería vuelve de la feria y al armar la góndola descarta la fruta
   * golpeada. Eso pasa AL RECIBIR, no al final del día, y anotarlo después es
   * lo que nadie hace.
   *
   * Se paga igual: el costo del renglón es la cantidad ENTERA, porque esa plata
   * salió. Lo descartado entra al stock y sale como merma, así el stock queda en
   * lo vendible y la pérdida se ve con su plata a fin de mes.
   */
  descartado: number;
  /**
   * LA CANTIDAD ESTÁ EN BULTOS, NO EN UNIDADES DE VENTA.
   *
   * La factura del proveedor viene en cajas y en sacos casi siempre: "2 sacos
   * de harina", "3 cajas de 12". El stock se lleva en la unidad de venta, así
   * que alguien tiene que hacer la cuenta, y hasta ahora no la hacía nadie por
   * este camino: entraban 2 donde tenían que entrar 50.
   *
   * La conversión la hace el SERVIDOR, con la presentación declarada en el
   * producto, igual que la carga manual de mercadería. Un producto sin
   * presentación ignora la marca en vez de fallar.
   */
  enBultos: boolean;
  /**
   * EN QUÉ PRESENTACIÓN VIENE: la caja de 24, el six-pack. Con esto la
   * conversión usa ESA presentación y no la de compra de siempre (diez cajas
   * de 24 son 240 latas). `null` = la de siempre, si `enBultos`.
   */
  presentacionId: string | null;
  /**
   * LO QUE EL RENGLÓN PAGÓ DE IMPUESTO ADICIONAL QUE ES COSTO, en pesos, del
   * renglón entero.
   *
   * Es el impuesto a los licores, vinos, cervezas y bebidas. El IVA se recupera;
   * este no, para el que vende al público. Sin sumarlo, la botillería veía un
   * costo más bajo que el real y un margen que no tiene. Lo llena la factura
   * que entra desde el XML del proveedor y, desde el 18-10-2026, la anotada a
   * mano con el código de la ficha del producto.
   */
  impuestoAdicional: Money;
  /**
   * DE QUÉ CÓDIGO ES ESE IMPUESTO ('24' licores, '25' vinos...), o `null`.
   *
   * Lo guarda el renglón y no se vuelve a leer de la ficha: es lo que se pagó
   * ese día, y la ficha puede cambiar mañana. En el XML es el `CodImpAdic` del
   * renglón; a mano, el de la ficha del producto al anotarlo.
   */
  codigoIla: CodigoIla | null;
}

/**
 * Entidad hija de FacturaCompra: UN renglón de la factura del proveedor.
 * Nunca se crea suelta: siempre entra por la fábrica del agregado.
 * A diferencia del ArticuloCompra de la referencia Django (catálogo maestro
 * por código), acá es el renglón comprado; el catálogo maestro queda para el
 * futuro módulo de ponderado (ver spec.md, Preguntas abiertas).
 */
export class LineaCompra extends Entity<LineaCompraProps> {
  private constructor(props: LineaCompraProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: {
    productoId: UniqueEntityId;
    descripcion: string;
    cantidad: number;
    precioUnitario: Money;
    tasaIva: TasaIva;
    /** Lo que se tiró al abrir el cajón. Por defecto nada. */
    descartado?: number;
    /** `true` si `cantidad` viene en bultos y hay que convertirla. */
    enBultos?: boolean;
    /** En qué presentación viene (la caja de 24). Implica `enBultos`. */
    presentacionId?: string | null;
    /** El impuesto adicional que es costo, del renglón entero. Por defecto nada. */
    impuestoAdicional?: Money;
    /** De qué código es el impuesto a las bebidas del renglón. Por defecto ninguno. */
    codigoIla?: CodigoIla | null;
  }): LineaCompra {
    const descripcion = props.descripcion.trim();
    if (descripcion === '') {
      throw new DescripcionArticuloVaciaException();
    }
    if (!Number.isFinite(props.cantidad) || props.cantidad <= 0) {
      throw new CantidadArticuloInvalidaException(props.cantidad);
    }
    if (props.precioUnitario.esNegativo()) {
      throw new PrecioUnitarioInvalidoException(props.precioUnitario);
    }
    // Descartar MÁS de lo que llegó no es un caso raro: es un número mal
    // tipeado, y dejarlo pasar metería stock negativo por una pérdida que no
    // ocurrió. Se acota a lo que hay.
    // LO DESCARTADO VA SIEMPRE EN UNIDADES DE VENTA, esté la cantidad en
    // bultos o no: nadie tira cajas enteras, tira los tres tomates podridos que
    // venían adentro. Por eso el tope contra `cantidad` solo corre cuando las
    // dos hablan la misma unidad; con la línea en bultos, comparar 3 tomates
    // contra 2 cajas recortaría a 2 un descarte perfectamente válido. Quién
    // sabe cuántas unidades trae el bulto es el catálogo, y acá no está.
    // Decir la presentación ya es decir que no viene en unidades sueltas.
    const presentacionId = props.presentacionId?.trim() || null;
    const enBultos = (props.enBultos ?? false) || presentacionId !== null;
    const pedido = Math.max(props.descartado ?? 0, 0);
    const descartado = enBultos ? pedido : Math.min(pedido, props.cantidad);
    return new LineaCompra({
      productoId: props.productoId,
      descripcion,
      cantidad: props.cantidad,
      precioUnitario: props.precioUnitario,
      tasaIva: props.tasaIva,
      enBultos,
      presentacionId,
      descartado,
      impuestoAdicional: props.impuestoAdicional ?? Money.cero(),
      codigoIla: props.codigoIla ?? null,
    });
  }

  static desdePersistencia(
    props: Omit<LineaCompraProps, 'impuestoAdicional' | 'codigoIla' | 'presentacionId'> & {
      presentacionId?: string | null;
      impuestoAdicional?: Money;
      codigoIla?: CodigoIla | null;
    },
    id: UniqueEntityId,
  ): LineaCompra {
    return new LineaCompra(
      {
        ...props,
        presentacionId: props.presentacionId ?? null,
        impuestoAdicional: props.impuestoAdicional ?? Money.cero(),
        codigoIla: props.codigoIla ?? null,
      },
      id,
    );
  }

  get productoId(): UniqueEntityId {
    return this.props.productoId;
  }

  get descripcion(): string {
    return this.props.descripcion;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get precioUnitario(): Money {
    return this.props.precioUnitario;
  }

  get tasaIva(): TasaIva {
    return this.props.tasaIva;
  }

  /** Lo que se tiró al abrir el cajón; se pagó igual. */
  get descartado(): number {
    return this.props.descartado;
  }

  get enBultos(): boolean {
    return this.props.enBultos;
  }

  /** En qué presentación viene, o `null` (la de compra de siempre, o unidades). */
  get presentacionId(): string | null {
    return this.props.presentacionId;
  }

  get impuestoAdicional(): Money {
    return this.props.impuestoAdicional;
  }

  get codigoIla(): CodigoIla | null {
    return this.props.codigoIla;
  }

  /**
   * LO QUE COSTÓ CADA UNIDAD (o cada bulto, si viene en bultos): el neto sin
   * IVA más su parte del impuesto adicional que es costo. Es lo que pondera el
   * costo del producto.
   */
  costoUnitario(): number {
    return Math.round(
      this.props.precioUnitario.pesos + this.props.impuestoAdicional.pesos / this.props.cantidad,
    );
  }

  /** Neto del renglón = precio unitario × cantidad, redondeado al peso (CLP). */
  neto(): Money {
    return this.props.precioUnitario.multiplicarPor(this.props.cantidad);
  }

  /** IVA del renglón sobre el neto ya redondeado (cálculo por ítem). */
  montoIva(): Money {
    return this.props.tasaIva.montoIvaSobre(this.neto());
  }

  /**
   * Total del renglón = neto + IVA. Sin el impuesto a las bebidas, que se suma
   * aparte en los totales de la factura, como en el papel.
   */
  total(): Money {
    return this.neto().sumar(this.montoIva());
  }
}
