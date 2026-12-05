import { ValueObject } from '@shared/domain/value-object';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/** Lo que cabe en cada columna de `tesoreria_cobros`. */
const LARGO_AUTORIZACION = 64;
const LARGO_MARCA = 30;

interface PagoConMaquinaProps {
  intentoPosId: string;
  autorizacion: string | null;
  marca: string | null;
  ultimos4: string | null;
}

export interface DatosPagoConMaquina {
  /** El intento de cobro de `pagos` que la máquina aprobó. */
  intentoPosId: string;
  /** Código de autorización del banco, como lo informó la máquina. */
  autorizacion?: string | null;
  /** Visa, Mastercard, Redcompra... */
  marca?: string | null;
  /** Los últimos 4 dígitos de la tarjeta. */
  ultimos4?: string | null;
}

/**
 * EL COBRO QUE PASÓ POR LA MÁQUINA: de qué intento salió y lo que la máquina
 * contó de la tarjeta.
 *
 * Sirve para dos cosas que hoy se hacen a mano: el papel ("Visa terminada en
 * 4242, autorización A1B2C3") y el cierre, que puede cruzar cada cobro con su
 * intento en vez de adivinar por monto y hora.
 *
 * NUNCA FRENA EL COBRO. Cuando esto se arma, la plata ya se cobró en la
 * máquina: lanzar por un dato de papel dejaría la venta cobrada sin entrar a
 * la caja, que es justo lo que el cobro integrado viene a cerrar. Por eso lo
 * que no calza se descarta o se corta, y lo único obligatorio es el intento.
 */
export class PagoConMaquina extends ValueObject<PagoConMaquinaProps> {
  private constructor(props: PagoConMaquinaProps) {
    super(props);
  }

  static crear(datos: DatosPagoConMaquina): PagoConMaquina {
    return new PagoConMaquina({
      intentoPosId: UniqueEntityId.desde(datos.intentoPosId.trim()).toString(),
      autorizacion: PagoConMaquina.texto(datos.autorizacion, LARGO_AUTORIZACION),
      marca: PagoConMaquina.texto(datos.marca, LARGO_MARCA),
      // Algunos proveedores mandan la tarjeta enmascarada entera: eso no son
      // "los últimos 4", y adivinar cuáles son podría imprimir otros dígitos.
      ultimos4: datos.ultimos4 != null && /^\d{4}$/.test(datos.ultimos4.trim()) ? datos.ultimos4.trim() : null,
    });
  }

  /** Rehidrata desde la base, sin normalizar: lo guardado ya pasó por `crear`. */
  static desdePersistencia(props: PagoConMaquinaProps): PagoConMaquina {
    return new PagoConMaquina(props);
  }

  private static texto(valor: string | null | undefined, largo: number): string | null {
    const limpio = valor?.trim() ?? '';
    return limpio === '' ? null : limpio.slice(0, largo);
  }

  get intentoPosId(): string {
    return this.props.intentoPosId;
  }

  get autorizacion(): string | null {
    return this.props.autorizacion;
  }

  get marca(): string | null {
    return this.props.marca;
  }

  get ultimos4(): string | null {
    return this.props.ultimos4;
  }
}
