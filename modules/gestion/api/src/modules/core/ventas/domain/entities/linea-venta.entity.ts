import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import {
  CantidadInvalidaException,
  DescripcionVaciaException,
  DescuentoInvalidoException,
  PrecioUnitarioNegativoException,
} from '../../ventas.exceptions';





/**
 * Lo que se le perdona a una cantidad por la cuenta con decimales (0,35 × 3 da
 * 1,0499999999999998): una millonésima de milésima. Un decimal de más escrito
 * a mano queda muy por encima.
 */
const TOLERANCIA_EN_MILESIMAS = 1e-6;

export interface LineaVentaProps {
  /** Referencia al catálogo (módulo products) por id; null si es un renglón libre. */
  productoId: UniqueEntityId | null;
  /** Snapshot de la descripción al momento de la venta — no depende del catálogo (RN-01). */
  descripcion: string;
  /** Cantidad vendida; admite decimales (ej. 1.5 kg). Siempre > 0 y finita (RN-02). */
  cantidad: number;
  /** Unidad de medida (ej. 'un', 'kg', 'lts'). */
  unidadMedida: string;
  /** Precio unitario NETO en CLP, ≥ 0 (RN-03). En modo bruto es informativo (derivado). */
  precioUnitario: Money;
  /**
   * Precio unitario FINAL (IVA incluido), ≥ 0; null = línea en modo neto (legacy).
   * Cuando está presente, la línea es "modo bruto": el subtotal bruto (precio de
   * góndola × cantidad) es EXACTO y el neto/IVA se derivan de él, para que el
   * total cobrado coincida peso a peso con el precio exhibido.
   */
  precioUnitarioBruto: Money | null;
  /** Tasa de IVA del ítem: 19% (gravado) o exento. */
  tasaIva: TasaIva;
  /**
   * Rebaja en pesos sobre el precio de góndola de la línea completa ("te lo
   * dejo en $5.000", el 10% al vecino). Es BRUTO, con IVA incluido, igual que
   * `precioUnitarioBruto`: así el total sigue siendo exactamente lo que paga
   * el cliente y el neto/IVA se derivan solos del bruto ya rebajado.
   *
   * Solo aplica a líneas en modo bruto. En modo neto (legacy) el descuento no
   * tiene una base bruta de la que restarse, así que se rechaza al crear en
   * vez de calcular algo distinto en silencio.
   */
  descuento: Money;
  /**
   * LA PARTE DEL DESCUENTO QUE ES REDONDEO, no rebaja (24-10-2026).
   *
   * El six-pack de $5.990 son 6 latas a $999 (el unitario hacia arriba) y los
   * $4 que sobran se restan para que el renglón dé $5.990 exacto. Esos $4 van
   * DENTRO de `descuento`, así ningún total ni ninguna consulta cambia, pero se
   * anotan aparte: no son un descuento a mano, así que no cuentan para el tope
   * del descuento ni le quitan la promoción al renglón. Lo mismo la etiqueta de
   * la balanza con precio y la palta de a una. Siempre entre 0 y `descuento`.
   * Ausente en las líneas de antes: cero.
   */
  redondeo?: Money;
  /**
   * LO QUE LE COSTABA AL NEGOCIO ESTA UNIDAD, EL DÍA QUE SE VENDIÓ.
   *
   * `null` cuando no se sabía: el producto sin costo cargado, el renglón libre
   * sin producto, o cualquier línea anterior a que esto existiera.
   *
   * SE CONGELA A PROPÓSITO. Hasta ahora el margen de los reportes se calculaba
   * contra el costo que el producto tiene HOY, así que una venta de marzo se
   * medía contra un costo de agosto: si el proveedor subió, marzo aparecía
   * perdiendo plata que en marzo se ganó. El costo del momento es el único que
   * responde la pregunta "cuánto dejó esta venta".
   *
   * NO SALE EN NINGÚN DOCUMENTO DEL RECEPTOR. Es lo que le cuesta al negocio, y
   * no tiene por qué enterarse ni el cliente ni el SII: no está en el snapshot
   * fiscal ni en el DTO del comprobante, y los dos mapeos son campo por campo,
   * así que no se filtra solo.
   */
  costoUnitario: Money | null;
  /**
   * EL CASCO: LA GARANTÍA DEL ENVASE RETORNABLE, NO UNA VENTA (24-10-2026).
   *
   * Lo que se cobra por el envase se devuelve al traer el casco, y no lleva
   * IVA (Art. 28 inc. 3 del Reglamento del DL 825). Hasta ahora el renglón del
   * casco copiaba la tasa de la bebida y se cobraba con IVA. Una línea así va
   * siempre sin IVA, y el documento la declara como garantía de envases
   * (`IndExe` 3 en la factura y sus notas). Ausente o `false` en todo lo demás.
   */
  garantiaEnvase?: boolean;
}

export interface CrearLineaVenta {
  productoId?: UniqueEntityId | null;
  descripcion: string;
  cantidad: number;
  unidadMedida?: string;
  precioUnitario: Money;
  precioUnitarioBruto?: Money | null;
  tasaIva: TasaIva;
  /** Rebaja en pesos brutos sobre la línea; por defecto sin descuento. */
  descuento?: Money | null;
  /** La parte de `descuento` que es redondeo del precio, no rebaja. Por defecto cero. */
  redondeo?: Money | null;
  /** Lo que le costaba al negocio esta unidad, el día que se vendió. */
  costoUnitario?: Money | null;
  /** El renglón es la garantía de un envase retornable: va sin IVA. */
  garantiaEnvase?: boolean;
}

/** Campos actualizables de un ítem (solo mientras el documento es borrador). */
export type ActualizarLineaVenta = Partial<CrearLineaVenta>;

/**
 * Renglón de un documento de venta (venta, nota de crédito o nota de débito).
 * Entidad hija: solo vive dentro de su agregado, que es quien decide si el
 * documento admite modificaciones (RN-06).
 */
export class LineaVenta extends Entity<LineaVentaProps> {
  private constructor(props: LineaVentaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: CrearLineaVenta): LineaVenta {
    LineaVenta.validarDescripcion(datos.descripcion);
    const cantidad = LineaVenta.validarCantidad(datos.cantidad);
    LineaVenta.validarPrecioUnitario(datos.precioUnitario);
    if (datos.precioUnitarioBruto) {
      LineaVenta.validarPrecioUnitario(datos.precioUnitarioBruto);
    }
    const descuento = datos.descuento ?? Money.cero();
    LineaVenta.validarDescuento(descuento, datos.precioUnitarioBruto ?? null, cantidad);
    const redondeo = datos.redondeo ?? Money.cero();
    if (redondeo.esNegativo() || redondeo.pesos > descuento.pesos) {
      throw new DescuentoInvalidoException('el redondeo tiene que estar entre cero y el descuento del renglón');
    }
    return new LineaVenta({
      productoId: datos.productoId ?? null,
      descripcion: datos.descripcion.trim(),
      cantidad,
      unidadMedida: datos.unidadMedida?.trim() || 'un',
      precioUnitario: datos.precioUnitario,
      precioUnitarioBruto: datos.precioUnitarioBruto ?? null,
      costoUnitario: datos.costoUnitario ?? null,
      // La garantía del envase no lleva IVA, la mande quien la mande.
      tasaIva: datos.garantiaEnvase === true ? TasaIva.EXENTO : datos.tasaIva,
      descuento,
      redondeo,
      ...(datos.garantiaEnvase === true ? { garantiaEnvase: true } : {}),
    });
  }

  static desdePersistencia(props: LineaVentaProps, id: UniqueEntityId): LineaVenta {
    return new LineaVenta(props, id);
  }

  get productoId(): UniqueEntityId | null {
    return this.props.productoId;
  }

  get descripcion(): string {
    return this.props.descripcion;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get unidadMedida(): string {
    return this.props.unidadMedida;
  }

  get precioUnitario(): Money {
    return this.props.precioUnitario;
  }

  get precioUnitarioBruto(): Money | null {
    return this.props.precioUnitarioBruto;
  }

  get tasaIva(): TasaIva {
    return this.props.tasaIva;
  }

  esExento(): boolean {
    return this.props.tasaIva.esExenta();
  }

  /** ¿Es el casco, la garantía de un envase retornable? Va sin IVA. */
  esGarantiaDeEnvase(): boolean {
    return this.props.garantiaEnvase === true;
  }

  /** ¿La línea se vendió a precio final (IVA incluido)? El bruto manda sobre el neto. */
  esBruto(): boolean {
    return this.props.precioUnitarioBruto !== null;
  }

  get descuento(): Money {
    return this.props.descuento;
  }

  /** La parte del descuento que es redondeo del precio (ver `LineaVentaProps.redondeo`). */
  get redondeo(): Money {
    return this.props.redondeo ?? Money.cero();
  }

  /** Lo que es rebaja de verdad (a mano o de una promo): el descuento sin el redondeo. */
  descuentoSinRedondeo(): Money {
    return Money.desdePesos(this.props.descuento.pesos - this.redondeo.pesos);
  }

  /** Lo que le costaba al negocio esta unidad el día que se vendió. */
  get costoUnitario(): Money | null {
    return this.props.costoUnitario;
  }

  /** Lo que costaría la línea sin la rebaja, para poder mostrarla en pantalla y en el ticket. */
  subtotalBrutoSinDescuento(): Money {
    if (this.props.precioUnitarioBruto === null) {
      throw new PrecioUnitarioNegativoException(NaN);
    }
    return this.props.precioUnitarioBruto.multiplicarPor(this.props.cantidad);
  }

  /** Subtotal BRUTO (precio de góndola × cantidad): lo que paga el cliente por esta línea. */
  subtotalBruto(): Money {
    if (this.props.precioUnitarioBruto === null) {
      throw new PrecioUnitarioNegativoException(NaN); // solo aplica a líneas en modo bruto
    }
    // Ya rebajado: el resto del cálculo (neto, IVA, totales) se deriva de acá,
    // así que el descuento se propaga solo sin tocar nada más.
    return Money.desdePesos(this.subtotalBrutoSinDescuento().pesos - this.props.descuento.pesos);
  }

  /**
   * RN-04: subtotal NETO de la línea, redondeado al peso.
   * Modo neto: precio unitario × cantidad. Modo bruto: el neto se deriva del
   * subtotal bruto de la LÍNEA COMPLETA (no por unidad), minimizando el error
   * de redondeo: neto = round(bruto / 1,19) para gravadas; = bruto si es exenta.
   */
  subtotal(): Money {
    if (this.props.precioUnitarioBruto !== null) {
      const bruto = this.subtotalBruto();
      if (this.esExento()) {
        return bruto;
      }
      return bruto.multiplicarPor(1 / (1 + this.props.tasaIva.porcentaje / 100));
    }
    return this.props.precioUnitario.multiplicarPor(this.props.cantidad);
  }

  /**
   * IVA de la línea. Solo las líneas en modo bruto lo definen a nivel línea
   * (bruto − neto derivado, para que neto + IVA == bruto EXACTO); las líneas
   * en modo neto lo calculan agregado en `TotalesComprobante` (legacy).
   */
  ivaLinea(): Money {
    if (this.props.precioUnitarioBruto === null || this.esExento()) {
      return Money.cero();
    }
    return Money.desdePesos(this.subtotalBruto().pesos - this.subtotal().pesos);
  }

  /**
   * Actualiza los campos entregados validando cada uno. Solo lo invoca el
   * agregado dueño, que ya verificó que el documento está en borrador (RN-06).
   */
  actualizar(datos: ActualizarLineaVenta): void {
    if (datos.descripcion !== undefined) {
      LineaVenta.validarDescripcion(datos.descripcion);
      this.props.descripcion = datos.descripcion.trim();
    }
    if (datos.cantidad !== undefined) {
      this.props.cantidad = LineaVenta.validarCantidad(datos.cantidad);
    }
    if (datos.unidadMedida !== undefined) {
      this.props.unidadMedida = datos.unidadMedida.trim() || 'un';
    }
    if (datos.precioUnitario !== undefined) {
      LineaVenta.validarPrecioUnitario(datos.precioUnitario);
      this.props.precioUnitario = datos.precioUnitario;
      // Fijar el neto explícitamente vuelve la línea a modo neto, salvo que el
      // mismo cambio traiga también un bruto nuevo.
      if (datos.precioUnitarioBruto === undefined) {
        this.props.precioUnitarioBruto = null;
      }
    }
    if (datos.precioUnitarioBruto !== undefined) {
      if (datos.precioUnitarioBruto) {
        LineaVenta.validarPrecioUnitario(datos.precioUnitarioBruto);
      }
      this.props.precioUnitarioBruto = datos.precioUnitarioBruto ?? null;
    }
    // La garantía del envase sigue sin IVA aunque le cambien la tasa.
    if (datos.tasaIva !== undefined && !this.esGarantiaDeEnvase()) {
      this.props.tasaIva = datos.tasaIva;
    }
    if (datos.productoId !== undefined) {
      this.props.productoId = datos.productoId;
    }
  }

  private static validarDescripcion(descripcion: string): void {
    if (typeof descripcion !== 'string' || descripcion.trim() === '') {
      throw new DescripcionVaciaException();
    }
  }

  /**
   * LA CANTIDAD, COMO LA GUARDA LA BASE Y LA RECIBE EL SII (01-12-2026): al
   * menos 0,001 y con 3 decimales como máximo. La base guarda 3 decimales, y
   * una cantidad menor a 0,0005 quedaba en 0,000: la boleta salía con cantidad
   * cero y el SII botaba el sobre entero.
   *
   * El ruido de la cuenta con decimales se redondea en vez de rechazarse: la
   * palta de 0,35 kg por 3 da 1,0499999999999998 en JavaScript, y es 1,05.
   * Un cuarto decimal de verdad (1,2345) sí se rechaza: no hay cómo saber
   * hacia dónde redondear lo que se vendió.
   */
  private static validarCantidad(cantidad: number): number {
    if (typeof cantidad !== 'number' || !Number.isFinite(cantidad) || cantidad <= 0) {
      throw new CantidadInvalidaException(cantidad);
    }
    if (cantidad * 1000 < 1 - TOLERANCIA_EN_MILESIMAS) {
      throw new CantidadInvalidaException(cantidad, 'tiene que ser al menos 0,001');
    }
    const milesimas = Math.round(cantidad * 1000);
    if (Math.abs(cantidad * 1000 - milesimas) > TOLERANCIA_EN_MILESIMAS) {
      throw new CantidadInvalidaException(cantidad, 'tiene que tener 3 decimales como máximo (por ejemplo 0,250)');
    }
    return milesimas / 1000;
  }

  private static validarPrecioUnitario(precioUnitario: Money): void {
    if (precioUnitario.esNegativo()) {
      throw new PrecioUnitarioNegativoException(precioUnitario.pesos);
    }
  }

  private static validarDescuento(
    descuento: Money,
    precioUnitarioBruto: Money | null,
    cantidad: number,
  ): void {
    if (descuento.esCero()) return;
    if (descuento.esNegativo()) {
      throw new DescuentoInvalidoException('no puede ser negativo');
    }
    if (precioUnitarioBruto === null) {
      // Sin precio bruto no hay base de la cual restar: calcularlo sobre el
      // neto daría un total distinto al que se le prometió al cliente.
      throw new DescuentoInvalidoException('solo se puede descontar sobre un precio con IVA incluido');
    }
    const bruto = precioUnitarioBruto.multiplicarPor(cantidad);
    if (descuento.pesos > bruto.pesos) {
      // Un descuento mayor que la línea daría un total negativo: sería
      // regalarle plata al cliente, no rebajarle el precio.
      throw new DescuentoInvalidoException(
        `de $${descuento.pesos} supera el total de la línea ($${bruto.pesos})`,
      );
    }
  }
}
