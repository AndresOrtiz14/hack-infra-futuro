import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta, ActualizarLineaVenta } from '../domain/entities/linea-venta.entity';

export interface LineaVentaInput {
  productoId?: string | null;
  descripcion: string;
  cantidad: number;
  /** Precio unitario NETO (CLP entero). Obligatorio salvo que venga el bruto. */
  precioUnitario?: number;
  /** Precio unitario FINAL, IVA incluido (CLP entero). Tiene prioridad sobre el neto. */
  precioUnitarioBruto?: number;
  tasaIva: string;
  unidadMedida?: string;
  /** Rebaja en pesos BRUTOS sobre la línea completa (con IVA incluido), redondeo incluido. */
  descuento?: number;
  /**
   * LA PARTE DEL DESCUENTO QUE ES REDONDEO DEL PRECIO, en pesos brutos
   * (24-10-2026): el six-pack de $5.990 son 6 latas a $999 y estos son los $4
   * que se restan para que dé exacto. Va DENTRO de `descuento` (así un
   * servidor de antes cobra lo mismo) y dice qué parte no es rebaja: no cuenta
   * para el tope del descuento a mano ni le quita la promoción al renglón.
   */
  redondeo?: number;
  /**
   * Lo que le costaba al negocio esta unidad, en pesos.
   *
   * NO viene de la pantalla: lo resuelve el servidor contra el catálogo al
   * armar el documento. Si lo mandara el cliente, cualquiera podría escribirle
   * el margen que quisiera al reporte del dueño.
   */
  costoUnitario?: number | null;
  /** El renglón es la garantía de un envase retornable (el casco): va sin IVA. */
  garantiaEnvase?: boolean;
}

export function lineaVentaDesde(input: LineaVentaInput): LineaVenta {
  const tasa = TasaIva.desdeCodigo(input.tasaIva);
  const bruto =
    input.precioUnitarioBruto !== undefined && input.precioUnitarioBruto !== null
      ? Money.desdePesos(input.precioUnitarioBruto)
      : null;
  // Con bruto y sin neto explícito, el neto unitario informativo se deriva
  // (el cálculo real del subtotal usa el bruto de la línea completa).
  const neto =
    input.precioUnitario !== undefined
      ? Money.desdePesos(input.precioUnitario)
      : bruto
        ? tasa.esExenta()
          ? bruto
          : bruto.multiplicarPor(1 / (1 + tasa.porcentaje / 100))
        : Money.desdePesos(Number.NaN); // sin precio: lo rechaza la validación del dominio
  return LineaVenta.crear({
    productoId: input.productoId ? UniqueEntityId.desde(input.productoId) : null,
    descripcion: input.descripcion,
    cantidad: input.cantidad,
    precioUnitario: neto,
    precioUnitarioBruto: bruto,
    tasaIva: tasa,
    unidadMedida: input.unidadMedida,
    descuento: input.descuento !== undefined ? Money.desdePesos(input.descuento) : null,
    // La parte del descuento que es redondeo, anotada aparte (nunca más que el descuento).
    redondeo: (input.redondeo ?? 0) > 0 ? Money.desdePesos(input.redondeo as number) : null,
    costoUnitario:
      input.costoUnitario !== undefined && input.costoUnitario !== null
        ? Money.desdePesos(input.costoUnitario)
        : null,
    garantiaEnvase: input.garantiaEnvase === true,
  });
}

/** Forma HTTP de los cambios parciales sobre un renglón (todo opcional: solo se aplica lo que venga). */
export interface ActualizarLineaVentaInput {
  productoId?: string | null;
  descripcion?: string;
  cantidad?: number;
  precioUnitario?: number;
  tasaIva?: string;
  unidadMedida?: string;
}

/** Traduce los cambios parciales HTTP (primitivos) a los VOs de dominio que espera `LineaVenta.actualizar`. */
export function cambiosLineaVentaDesde(input: ActualizarLineaVentaInput): ActualizarLineaVenta {
  const cambios: ActualizarLineaVenta = {};
  if (input.productoId !== undefined) {
    cambios.productoId = input.productoId ? UniqueEntityId.desde(input.productoId) : null;
  }
  if (input.descripcion !== undefined) {
    cambios.descripcion = input.descripcion;
  }
  if (input.cantidad !== undefined) {
    cambios.cantidad = input.cantidad;
  }
  if (input.precioUnitario !== undefined) {
    cambios.precioUnitario = Money.desdePesos(input.precioUnitario);
  }
  if (input.tasaIva !== undefined) {
    cambios.tasaIva = TasaIva.desdeCodigo(input.tasaIva);
  }
  if (input.unidadMedida !== undefined) {
    cambios.unidadMedida = input.unidadMedida;
  }
  return cambios;
}
