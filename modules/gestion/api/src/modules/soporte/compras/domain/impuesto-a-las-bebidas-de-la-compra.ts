import { CODIGOS_ILA, CodigoIla, montoIla, tasaIla } from '@shared/domain/impuesto-a-las-bebidas';
import { ImpuestoALasBebidasInvalidoException } from '../compras.exceptions';
import { repartir } from './factura-del-proveedor/cuadrar-documento';

/**
 * Cuánto se pagó de impuesto a las bebidas por cada código en una compra, como
 * lo dice la factura del proveedor en sus totales (un `ImptoReten` por código).
 *
 * Se guarda por código y con la tasa del día porque es lo que pide el libro de
 * compras ("otros impuestos": código, tasa y monto) y lo que va a necesitar el
 * resumen del mes para el F29. El monto de cada renglón solo no alcanza: la
 * factura redondea sobre la suma de cada código.
 */
export interface IlaPorCodigo {
  codigo: CodigoIla;
  /** En por ciento, como `TasaImp` del SII: 31.5, 20.5, 10, 18. */
  tasa: number;
  /** En pesos. */
  monto: number;
}

/** Lo que la persona corrigió a mano para que calce con el papel. */
export interface CorreccionIla {
  codigo: CodigoIla;
  monto: number;
}

/**
 * EL IMPUESTO A LAS BEBIDAS DE UNA COMPRA ANOTADA A MANO.
 *
 * Una botella de pisco de $10.000 neto se paga $10.000 + $1.900 de IVA + $3.150
 * de ILA. El IVA se recupera; el ILA no, para el que vende al público. Antes la
 * compra a mano lo perdía y el pisco quedaba costando $10.000: el margen salía
 * un 30 % inflado.
 *
 * DOS REGLAS QUE VIENEN DEL SII:
 * 1. El ILA sale del NETO, igual que el IVA. Nunca se calcula IVA sobre el ILA.
 * 2. Se calcula sobre la SUMA de los renglones de cada código y se redondea una
 *    vez, como lo hace el proveedor en su factura. Sumar renglones redondeados
 *    descuadra por un peso.
 *
 * Y UNA DE LA PANTALLA: si el número no calza con el papel, gana el papel. La
 * persona corrige el total de ese código, y el monto se reparte entre sus
 * renglones en proporción al neto, sin perder un peso, que es como lo reparte
 * también la factura que entra desde el XML. Lo que llega al costo de cada
 * producto es su parte.
 *
 * Una corrección de un código que ningún renglón lleva no tiene a quién
 * repartirse: se ignora, en vez de inventar un impuesto que no va a ningún
 * costo.
 */
export function calcularIlaDeLaCompra(
  lineas: ReadonlyArray<{ codigoIla: CodigoIla | null; neto: number }>,
  correcciones: ReadonlyArray<CorreccionIla> = [],
): { porCodigo: IlaPorCodigo[]; porLinea: number[] } {
  for (const c of correcciones) {
    if (!Number.isFinite(c.monto) || c.monto < 0) {
      throw new ImpuestoALasBebidasInvalidoException(c.monto);
    }
  }
  const corregido = new Map(correcciones.map((c) => [c.codigo, Math.round(c.monto)]));

  const porLinea = lineas.map(() => 0);
  const porCodigo: IlaPorCodigo[] = [];
  // En el orden de la tabla y no en el de los renglones: así el libro y la
  // pantalla muestran los códigos siempre en el mismo orden.
  for (const codigo of CODIGOS_ILA) {
    const indices = lineas.flatMap((l, i) => (l.codigoIla === codigo ? [i] : []));
    if (indices.length === 0) continue;
    const base = indices.reduce((suma, i) => suma + lineas[i].neto, 0);
    const monto = corregido.get(codigo) ?? montoIla(codigo, base);
    const partes = repartir(
      monto,
      indices.map((i) => lineas[i].neto),
    );
    indices.forEach((i, k) => (porLinea[i] = partes[k]));
    // Un código que no suma nada (renglones de regalo, a $0) no es un impuesto
    // pagado: no se anota.
    if (monto === 0) continue;
    porCodigo.push({ codigo, tasa: tasaIla(codigo), monto });
  }
  return { porCodigo, porLinea };
}
