/**
 * LAS SUGERENCIAS ANTE UN DESCUADRE DE TARJETA (C3-RF3).
 *
 * Son heurísticas y lo dicen: "puede ser", nunca "es" (C3-RN3). No anulan
 * nada solas; señalan cobros candidatos y el usuario decide. Es una función
 * pura sobre la línea de tarjeta y los cobros VIVOS del turno (los anulados
 * no entran: sugerir anular algo ya anulado sería ruido).
 *
 * Las tres causas típicas de un descuadre de tarjeta con máquina suelta:
 * (a) una venta cobrada dos veces en la máquina y registrada dos veces acá;
 * (b) una anulación hecha en la máquina que acá no se registró (el sistema
 *     tiene MÁS que el voucher);
 * (c) una venta cobrada en la máquina que acá no se registró (el voucher
 *     tiene MÁS que el sistema).
 */

export interface CobroDeTarjetaVivo {
  cobroId: string;
  /** ISO. Es `fecha_pago`, la hora en que se pagó. */
  fecha: string;
  monto: number;
}

export interface LineaDeTarjeta {
  esperado: number;
  /** null = no se declaró voucher: sin declaración no hay veredicto ni sugerencia. */
  declarado: number | null;
  /** El "NUMERO DE VENTAS" del voucher, si se anotó. */
  operaciones: number | null;
}

export type TipoDeSugerencia = 'cobro_duplicado' | 'anulacion_en_maquina' | 'venta_sin_registrar';

export interface Sugerencia {
  tipo: TipoDeSugerencia;
  /** La pregunta, tal como se muestra. */
  titulo: string;
  /** El porqué, en una o dos frases. */
  detalle: string;
  /** Cobros que conviene mirar; los que se ofrecen anular. */
  cobros: CobroDeTarjetaVivo[];
  /** `true` cuando uno de esos cobros explica el descuadre exacto. */
  explicaLaDiferencia: boolean;
}

/** Dos cobros del mismo monto a menos de esto se consideran un posible duplicado. */
const VENTANA_DUPLICADO_MS = 3 * 60 * 1000;

function clp(n: number): string {
  return `$${Math.abs(n).toLocaleString('es-CL')}`;
}

/** Los pares (a, b) de cobros vivos con el mismo monto y menos de 3 minutos entre sí, en orden. */
export function paresDuplicados(cobros: CobroDeTarjetaVivo[]): Array<[CobroDeTarjetaVivo, CobroDeTarjetaVivo]> {
  const ordenados = [...cobros].sort((x, y) => Date.parse(x.fecha) - Date.parse(y.fecha));
  const pares: Array<[CobroDeTarjetaVivo, CobroDeTarjetaVivo]> = [];
  for (let i = 0; i < ordenados.length; i++) {
    for (let j = i + 1; j < ordenados.length; j++) {
      const a = ordenados[i];
      const b = ordenados[j];
      const dt = Date.parse(b.fecha) - Date.parse(a.fecha);
      if (dt >= VENTANA_DUPLICADO_MS) break;
      if (a.monto === b.monto) pares.push([a, b]);
    }
  }
  return pares;
}

export function sugerenciasDeTarjeta(linea: LineaDeTarjeta, cobrosVivos: CobroDeTarjetaVivo[]): Sugerencia[] {
  if (linea.declarado === null) return [];
  const descuadre = linea.declarado - linea.esperado;
  const cantidad = cobrosVivos.length;
  const sistemaTieneMas = descuadre < 0 || (linea.operaciones !== null && cantidad > linea.operaciones);
  const voucherTieneMas = descuadre > 0 || (linea.operaciones !== null && cantidad < linea.operaciones);
  if (!sistemaTieneMas && !voucherTieneMas) return [];

  const sugerencias: Sugerencia[] = [];

  // (a) Cobrado dos veces: solo tiene sentido cuando el sistema tiene de más.
  if (sistemaTieneMas) {
    const pares = paresDuplicados(cobrosVivos);
    if (pares.length > 0) {
      const exacto = pares.find(([a]) => descuadre < 0 && a.monto === -descuadre);
      const candidatos = exacto ? [exacto[1]] : pares.map(([, b]) => b);
      sugerencias.push({
        tipo: 'cobro_duplicado',
        titulo: '¿Alguna venta se cobró dos veces?',
        detalle: exacto
          ? `Hay dos cobros de ${clp(exacto[0].monto)} con menos de tres minutos de diferencia, y ese monto explica la diferencia exacta. Puede ser la misma venta pasada dos veces por la máquina.`
          : `Hay ${pares.length === 1 ? 'un par' : `${pares.length} pares`} de cobros del mismo monto con menos de tres minutos de diferencia. Puede ser una venta pasada dos veces por la máquina.`,
        cobros: candidatos,
        explicaLaDiferencia: exacto !== undefined,
      });
    }
  }

  // (b) El sistema tiene MÁS que el voucher: una anulación en la máquina que acá no se registró.
  if (sistemaTieneMas) {
    const queExplican = descuadre < 0 ? cobrosVivos.filter((c) => c.monto === -descuadre) : [];
    const yaExplicado = sugerencias.some((s) => s.explicaLaDiferencia);
    sugerencias.push({
      tipo: 'anulacion_en_maquina',
      titulo: '¿Hubo una anulación en la máquina que no está en el sistema?',
      detalle:
        (descuadre < 0
          ? `El sistema tiene ${clp(descuadre)} más que el voucher`
          : `El sistema tiene ${cantidad} cobros y el voucher dice ${linea.operaciones}`) +
        (queExplican.length > 0 && !yaExplicado
          ? `. ${queExplican.length === 1 ? 'Hay un cobro' : `Hay ${queExplican.length} cobros`} de ${clp(descuadre)}: si lo anulaste en la máquina, anúlalo acá también.`
          : '. Si anulaste una venta en la máquina, anúlala acá también.'),
      cobros: yaExplicado ? [] : queExplican,
      explicaLaDiferencia: queExplican.length > 0 && !yaExplicado,
    });
  }

  // (c) El voucher tiene MÁS que el sistema: una venta cobrada en la máquina que acá no se registró.
  if (voucherTieneMas) {
    sugerencias.push({
      tipo: 'venta_sin_registrar',
      titulo: '¿Hay una venta cobrada en la máquina que no se registró acá?',
      detalle:
        (descuadre > 0
          ? `El voucher tiene ${clp(descuadre)} más que el sistema`
          : `El voucher dice ${linea.operaciones} operaciones y el sistema tiene ${cantidad}`) +
        '. Revisa las ventas del turno que quedaron sin cobro y regístrala.',
      cobros: [],
      explicaLaDiferencia: false,
    });
  }

  return sugerencias;
}
