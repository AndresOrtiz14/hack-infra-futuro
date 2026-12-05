import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { Money } from '@shared/domain/value-objects/money.vo';
import type { MotivoPrecioFueraDeRango } from './domain/precio-fuera-de-rango';

/** Base de todo lo que lanza el catálogo. */
export abstract class ErrorDeCatalogo extends ErrorDeNegocio {}

// ---------- Dominio ----------

export class CodigoProductoInvalidoException extends ErrorDeCatalogo {
  readonly code = 'CODIGO_PRODUCTO_INVALIDO';

  constructor(valor: string, motivo: string) {
    super(`Código de producto inválido: "${valor}" (${motivo})`);
  }
}

/** RN-05: el costo, cuando existe, no puede ser negativo. */
export class CostoInvalidoException extends ErrorDeCatalogo {
  readonly code = 'COSTO_INVALIDO';

  constructor(costo: Money) {
    super(`Costo inválido: ${costo.toString()} (debe ser mayor o igual a $0)`);
  }
}

export class EscalonDePrecioInvalidoException extends ErrorDeCatalogo {
  readonly code = 'ESCALON_DE_PRECIO_INVALIDO';

  constructor(motivo: string) {
    super(`No se puede guardar la lista por cantidad: ${motivo}`);
  }
}

/** El impuesto a las bebidas solo puede ser uno de los cinco códigos del SII. */
export class CodigoIlaInvalidoException extends ErrorDeCatalogo {
  readonly code = 'CODIGO_ILA_INVALIDO';

  constructor(valor: string) {
    super(
      `"${valor}" no es un impuesto a las bebidas: elige licores, vinos, cervezas, bebidas, bebidas con mucha azúcar o no paga`,
    );
  }
}

export class NombreProductoVacioException extends ErrorDeCatalogo {
  readonly code = 'NOMBRE_PRODUCTO_VACIO';

  constructor() {
    super('El nombre del producto no puede estar vacío');
  }
}

/** RN-04 / RN-11: un precio de catálogo (base u override) no puede ser negativo. */
export class PrecioInvalidoException extends ErrorDeCatalogo {
  readonly code = 'PRECIO_INVALIDO';

  constructor(precio: Money) {
    super(`Precio inválido: ${precio.toString()} (debe ser mayor o igual a $0)`);
  }
}

/** RN-09: no se puede activar un producto que ya está activo. */
export class ProductoYaActivoException extends ErrorDeCatalogo {
  readonly code = 'PRODUCTO_YA_ACTIVO';

  constructor(productoId: string) {
    super(`Ese producto ya está activo`);
  }
}

/** RN-09: no se puede desactivar un producto que ya está inactivo. */
export class ProductoYaInactivoException extends ErrorDeCatalogo {
  readonly code = 'PRODUCTO_YA_INACTIVO';

  constructor(productoId: string) {
    super(`Ese producto ya está inactivo`);
  }
}

/** RN-07: el stock mínimo es un número finito ≥ 0 (admite decimales, ej. kg). */
export class StockMinimoInvalidoException extends ErrorDeCatalogo {
  readonly code = 'STOCK_MINIMO_INVALIDO';

  constructor(valor: number) {
    super(`Stock mínimo inválido: ${String(valor)} (debe ser un número finito mayor o igual a 0)`);
  }
}

export class StockInicialInvalidoException extends ErrorDeCatalogo {
  readonly code = 'STOCK_INICIAL_INVALIDO';

  constructor(valor: number) {
    super(`El stock inicial ${String(valor)} no sirve: tiene que ser un número mayor o igual a 0.`);
  }
}


// ---------- Aplicación ----------

/** RN-03: el código de producto es único por tenant (validado en el caso de uso). */
export class CodigoProductoDuplicadoException extends ErrorDeCatalogo {
  readonly code = 'CODIGO_PRODUCTO_DUPLICADO';

  /**
   * `duenio` es el producto que ya lo tiene. Sin él, el que carga mercadería
   * leía "Ya existe un producto con el código 7801234567890" y se quedaba
   * buscándolo en una lista donde no aparecía, porque estaba desactivado.
   */
  constructor(codigo: string, duenio?: { nombre: string; activo: boolean }) {
    super(CodigoProductoDuplicadoException.mensaje(codigo, duenio));
  }

  private static mensaje(codigo: string, duenio?: { nombre: string; activo: boolean }): string {
    if (duenio === undefined) {
      return `Ya existe un producto con el código ${codigo}`;
    }
    if (!duenio.activo) {
      return `El código ${codigo} lo tiene "${duenio.nombre}", que está desactivado. Actívalo en vez de cargarlo de nuevo, o sácale el código a ese producto.`;
    }
    return `El código ${codigo} ya lo tiene "${duenio.nombre}"`;
  }
}

export class ProductoNoEncontradoException extends ErrorDeCatalogo {
  readonly code = 'PRODUCTO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese producto. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

/**
 * UN PRECIO QUE NO CALZA, SIN CONFIRMAR (auditoría del 03-11-2026): más de 3
 * veces el de antes, menos de un tercio, o un margen de más de 300 %. Se vuelve
 * a mandar con `confirmarPrecio` si está bien. Los números viajan para que la
 * pantalla pregunte "¿$229.002.290? Antes era $22.900".
 */
export class PrecioFueraDeRangoException extends ErrorDeCatalogo {
  readonly code = 'PRECIO_FUERA_DE_RANGO';
  readonly datosParaLaPantalla: {
    precioNuevo: number;
    precioAnterior: number | null;
    costo: number | null;
    motivo: MotivoPrecioFueraDeRango;
  };

  constructor(datos: PrecioFueraDeRangoException['datosParaLaPantalla']) {
    const nuevo = pesosConPunto(datos.precioNuevo);
    super(
      datos.motivo === 'margen-muy-alto'
        ? `¿${nuevo}? Con el costo de ${pesosConPunto(datos.costo ?? 0)} deja más de 300 %. Revisa el precio; si está bien, confírmalo.`
        : `¿${nuevo}? Antes era ${pesosConPunto(datos.precioAnterior ?? 0)}. Revisa el precio; si está bien, confírmalo.`,
    );
    this.datosParaLaPantalla = datos;
  }
}

/** $1.234.567: el punto de miles chileno, sin depender del locale del servidor. */
function pesosConPunto(pesos: number): string {
  return `$${String(Math.round(pesos)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Una presentación (six-pack, caja, unidad) que no se puede guardar así. */
export class PresentacionInvalidaException extends ErrorDeCatalogo {
  readonly code = 'PRESENTACION_INVALIDA';

  constructor(motivo: string) {
    super(`No se puede guardar la presentación: ${motivo}.`);
  }
}

export class PresentacionNoEncontradaException extends ErrorDeCatalogo {
  readonly code = 'PRESENTACION_NO_ENCONTRADA';

  constructor() {
    super('Ese producto ya no tiene esa presentación. Vuelve a abrir la ficha para ver las que tiene.');
  }
}

/** El SKU es propio de cada producto dentro del negocio. */
export class SkuDuplicadoException extends ErrorDeCatalogo {
  readonly code = 'SKU_DUPLICADO';

  constructor(sku: string, duenio?: { nombre: string }) {
    super(
      duenio === undefined
        ? `Ya hay un producto con el SKU ${sku}. Usa otro o búscalo en Productos.`
        : `El SKU ${sku} ya lo tiene "${duenio.nombre}". Usa otro o búscalo en Productos.`,
    );
  }
}

export class SkuInvalidoException extends ErrorDeCatalogo {
  readonly code = 'SKU_INVALIDO';

  constructor(motivo: string) {
    super(`El SKU no sirve así: ${motivo}.`);
  }
}

/** Juntar dos fichas en una: lo que lo impide, dicho para el que lo intenta. */
export class NoSePuedeJuntarException extends ErrorDeCatalogo {
  readonly code = 'NO_SE_PUEDE_JUNTAR';

  constructor(motivo: string) {
    super(`No se pueden juntar: ${motivo}.`);
  }
}

/**
 * EL PRECIO ESPECIAL EN $0 NO SE ACEPTA (auditoría del 12-11-2026). El tope de
 * descuento compara la venta contra el precio pactado del cliente, y con uno
 * en $0 dejaba de comparar cualquier precio de ese producto para ese cliente:
 * la rebaja sin clave del administrador quedaba abierta. Para que vuelva a
 * pagar el de lista, el precio especial se quita.
 */
export class PrecioClienteEnCeroException extends ErrorDeCatalogo {
  readonly code = 'PRECIO_CLIENTE_EN_CERO';

  constructor() {
    super(
      'El precio especial tiene que ser mayor que $0. Si este cliente ya no tiene precio especial, quítaselo y vuelve a pagar el de lista.',
    );
  }
}

/**
 * UNA PROMO QUE REBAJA MÁS DE LA MITAD PIDE LA CLAVE DE UN ADMINISTRADOR (#29
 * de la lista del 29-11). Código propio para que la pantalla abra la ventana
 * de la clave en vez de mostrar solo el error.
 */
export class PromocionPideClaveException extends ErrorDeCatalogo {
  readonly code = 'PROMOCION_PIDE_CLAVE';

  constructor(readonly rebaja: number) {
    super(
      `Esta promoción rebaja ${rebaja}% del precio, más de la mitad: para guardarla hace falta la clave de un administrador.`,
    );
  }
}

/**
 * La clave no es de un administrador. Mismo código que en la caja
 * (`CLAVE_INCORRECTA`, 409 y nunca 401: equivocarse al tipear la clave del jefe
 * no te echa del sistema).
 */
export class ClaveDeAdminIncorrectaException extends ErrorDeCatalogo {
  readonly code = 'CLAVE_INCORRECTA';

  constructor() {
    super('Esa no es una clave de administrador. Pídele a quien administra que la escriba.');
  }
}
