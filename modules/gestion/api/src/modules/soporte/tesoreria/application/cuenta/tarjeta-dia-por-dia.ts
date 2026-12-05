import { AbonoDeTarjeta, MedioDelAbono } from '../ports/abonos-de-tarjeta.port';

/**
 * Cuántos días hábiles se espera un depósito antes de marcarlo atrasado. La
 * máquina deposita el débito al día hábil siguiente y el crédito al otro: con
 * dos, lo normal nunca sale como atrasado y lo que se perdió se ve al tercero.
 */
export const DIAS_HABILES_DE_ESPERA_POR_DEFECTO = 2;
/** Los extremos que se aceptan para ese número (un mes de días hábiles como mucho). */
export const DIAS_HABILES_DE_ESPERA_MIN = 1;
export const DIAS_HABILES_DE_ESPERA_MAX = 20;

/**
 * En qué va lo vendido con un medio un día:
 * - `llego`: un depósito de ese medio (o de los dos) cubre el día y trajo lo
 *   vendido de sus días, descontada la comisión que se declaró;
 * - `incompleto`: un depósito cubre el día, pero lo que trajo (más su
 *   comisión) no alcanza para lo vendido en los días que cubre: falta plata;
 * - `esperando`: no llegó todavía, pero está dentro de los días hábiles de espera;
 * - `atrasado`: pasaron más días hábiles que eso y no hay depósito que lo cubra.
 */
export type EstadoDelDia = 'llego' | 'incompleto' | 'esperando' | 'atrasado';

export interface MedioDelDia {
  vendido: number;
  estado: EstadoDelDia;
  /**
   * El depósito que lo cubre (cuándo llegó), si llegó. Si llegó incompleto,
   * `faltante` es lo que le falta a ESE depósito para cubrir lo vendido en
   * todos sus días (no solo en este).
   */
  deposito: { id: string; fecha: string; faltante?: number } | null;
}

export interface DiaDeTarjeta {
  /** AAAA-MM-DD, día chileno. */
  dia: string;
  /** `null` cuando ese día no se vendió con ese medio. */
  debito: MedioDelDia | null;
  credito: MedioDelDia | null;
  /** Días hábiles (lunes a viernes) desde ese día hasta hoy. */
  diasHabiles: number;
}

export interface VentaConTarjetaDelDia {
  dia: string;
  debito: number;
  credito: number;
  /**
   * La cuenta a la que entró (el "por cobrar" de la máquina). Con el dato, solo
   * la cubre un depósito que salió de esa cuenta: el de Transbank no cubre lo
   * cobrado con Mercado Pago. Sin el dato, cualquiera (como antes).
   */
  cuentaId?: string | null;
}

/**
 * LA TARJETA DÍA POR DÍA: lo vendido con débito y crédito cada día, y si ya
 * llegó al banco. Regla pura, sin base ni reloj: recibe las ventas por día,
 * los depósitos con su período y el día de hoy.
 *
 * Un depósito anotado SIN días no se puede ubicar en el calendario: esos días
 * se ven como no llegados. El reporte lo dice al lado con lo pendiente de
 * "por cobrar".
 *
 * Los días hábiles cuentan lunes a viernes; los feriados no se descuentan (un
 * feriado puede adelantar un "atrasado" en un día).
 */
export function tarjetaDiaPorDia(
  ventas: readonly VentaConTarjetaDelDia[],
  depositos: readonly AbonoDeTarjeta[],
  hoy: string,
  diasHabilesDeEspera: number,
): DiaDeTarjeta[] {
  const conPeriodo = depositos.filter(
    (d) => d.desde !== null && d.hasta !== null && d.estado !== 'revertido' && d.estado !== 'anulado',
  );
  const cubreLaVenta = (d: AbonoDeTarjeta, venta: VentaConTarjetaDelDia) =>
    (d.desde as string) <= venta.dia &&
    venta.dia <= (d.hasta as string) &&
    (venta.cuentaId === undefined || venta.cuentaId === null || d.origenId === venta.cuentaId);
  // LO QUE LE FALTA A CADA DEPÓSITO: lo vendido en sus días con su medio,
  // contra lo que trajo más la comisión que se declaró. Antes bastaba con que
  // un depósito cubriera el día para darlo por llegado, aunque hubiera traído
  // la mitad.
  const faltante = new Map<string, number>();
  for (const d of conPeriodo) {
    const cubierto = ventas
      .filter((v) => cubreLaVenta(d, v))
      .reduce((suma, v) => suma + (cubreElMedio(d.medio, 'debito') ? v.debito : 0) + (cubreElMedio(d.medio, 'credito') ? v.credito : 0), 0);
    faltante.set(d.id, Math.max(0, cubierto - (d.montoAbonado + Math.max(0, d.comision ?? 0))));
  }
  const medioDeUnaCuenta = (venta: VentaConTarjetaDelDia, medio: 'debito' | 'credito', habiles: number): MedioDelDia | null => {
    const vendido = venta[medio];
    if (vendido <= 0) return null;
    const deposito = conPeriodo.find((d) => cubreLaVenta(d, venta) && cubreElMedio(d.medio, medio));
    if (deposito !== undefined) {
      const falta = faltante.get(deposito.id) ?? 0;
      return falta > 0
        ? { vendido, estado: 'incompleto', deposito: { id: deposito.id, fecha: deposito.fecha, faltante: falta } }
        : { vendido, estado: 'llego', deposito: { id: deposito.id, fecha: deposito.fecha } };
    }
    return { vendido, estado: habiles > diasHabilesDeEspera ? 'atrasado' : 'esperando', deposito: null };
  };
  // Un día puede tener ventas en dos máquinas (dos cuentas): cada una se mira
  // contra sus depósitos y el día junta lo vendido, con el estado más atrasado.
  const porDia = new Map<string, VentaConTarjetaDelDia[]>();
  for (const v of ventas) {
    if (v.debito <= 0 && v.credito <= 0) continue;
    porDia.set(v.dia, [...(porDia.get(v.dia) ?? []), v]);
  }
  return [...porDia.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([dia, filas]) => {
      const habiles = diasHabilesEntre(dia, hoy);
      const delMedio = (medio: 'debito' | 'credito') => juntar(filas.map((f) => medioDeUnaCuenta(f, medio, habiles)));
      return { dia, debito: delMedio('debito'), credito: delMedio('credito'), diasHabiles: habiles };
    });
}

/** Cuál pesa más al juntar dos máquinas del mismo día: lo atrasado se ve aunque la otra haya llegado. */
const GRAVEDAD: Record<EstadoDelDia, number> = { llego: 0, esperando: 1, incompleto: 2, atrasado: 3 };

function juntar(medios: ReadonlyArray<MedioDelDia | null>): MedioDelDia | null {
  const conVenta = medios.filter((m): m is MedioDelDia => m !== null);
  if (conVenta.length === 0) return null;
  if (conVenta.length === 1) return conVenta[0];
  const peor = conVenta.reduce((a, b) => (GRAVEDAD[b.estado] > GRAVEDAD[a.estado] ? b : a));
  return {
    vendido: conVenta.reduce((s, m) => s + m.vendido, 0),
    estado: peor.estado,
    deposito: peor.deposito ?? conVenta.find((m) => m.deposito !== null)?.deposito ?? null,
  };
}

function cubreElMedio(delDeposito: MedioDelAbono, vendido: 'debito' | 'credito'): boolean {
  return delDeposito === 'ambos' || delDeposito === vendido;
}

/**
 * Los días de lunes a viernes DESPUÉS de `desde` y hasta `hasta` inclusive.
 * Vendido el lunes, el martes es 1 y el miércoles 2. Vendido el viernes, el
 * lunes siguiente es 1.
 */
export function diasHabilesEntre(desde: string, hasta: string): number {
  const inicio = Date.parse(`${desde}T12:00:00Z`);
  const fin = Date.parse(`${hasta}T12:00:00Z`);
  if (Number.isNaN(inicio) || Number.isNaN(fin) || fin <= inicio) return 0;
  let habiles = 0;
  for (let t = inicio + 86_400_000; t <= fin; t += 86_400_000) {
    const diaDeLaSemana = new Date(t).getUTCDay();
    if (diaDeLaSemana !== 0 && diaDeLaSemana !== 6) habiles += 1;
  }
  return habiles;
}

/** `dia` corrido `n` días de calendario (negativo hacia atrás). */
export function correrDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
