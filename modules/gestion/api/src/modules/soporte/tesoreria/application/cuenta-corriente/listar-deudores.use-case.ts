import {
  CuentaCorrienteClienteRepository,
  MovimientoDeDeudor,
} from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { PREFIJO_REBAJA } from './cobrar-la-libreta.use-case';
import { diaChileno } from '@shared/domain/dia-chileno';

export interface DeudorOutput {
  clienteId: string;
  /** Positivo = te debe. Negativo = tiene saldo a favor (pagó de más o le devolviste). */
  saldoDeudor: number;
  /**
   * Desde cuándo debe: la fecha del fiado más viejo que todavía no está pagado
   * (los pagos van tapando primero lo más antiguo). `null` si no debe.
   */
  debeDesde: string | null;
  /** El último pago de verdad (no cuenta una rebaja ni una nota de crédito). `null` si nunca pagó. */
  ultimoPago: { fecha: string; monto: number } | null;
  /** Los locales donde se le fió (24-10-2026), para "Todos los locales". Vacío en lo de antes. */
  fiadoEn: string[];
  /**
   * DESDE CUÁNDO NO PAGA (24-10-2026): su pago más reciente o, si nunca pagó
   * (o pagó todo y después volvió a fiar), desde que se le fió lo que debe.
   * `null` si no debe. Ver `sinPagarDesde`.
   */
  sinPagarDesde: string | null;
  /** Cuántos días lleva sin pagar, en días de Chile. `null` si no debe. */
  diasSinPagar: number | null;
}

export interface ListarDeudoresOutput {
  deudores: DeudorOutput[];
  /** Cuánto suma todo lo que te deben. No se le restan los saldos a favor. */
  totalPorCobrar: number;
}

/**
 * EL KARDEX SIN LOS PAGOS ANULADOS NI SUS ANULACIONES (03-11-2026). Un pago
 * mal anotado que se anuló no es "su último pago", y la deuda que vuelve con
 * la anulación no es un fiado nuevo: debe desde cuando debía.
 */
export function sinPagosAnulados(movimientos: readonly MovimientoDeDeudor[]): MovimientoDeDeudor[] {
  const anulaciones = new Set(
    movimientos.filter((m) => m.tipo === 'cargo' && m.origen === 'anulacion').map((m) => m.referenciaId),
  );
  return movimientos.filter((m) => {
    if (m.tipo === 'abono') return !anulaciones.has(`${m.referenciaId}:anulacion`);
    // La anulación sale solo si su pago está en el kardex: la de un cobro que no
    // pasó por Fiado sigue contando como deuda.
    return !(
      m.origen === 'anulacion' &&
      m.referenciaId.endsWith(':anulacion') &&
      movimientos.some((p) => p.tipo === 'abono' && `${p.referenciaId}:anulacion` === m.referenciaId)
    );
  });
}

/**
 * Desde cuándo debe, contado como en el cuaderno: lo que pagó tapa primero lo
 * más viejo, y lo que queda sin tapar es la deuda de verdad. Su fecha es la del
 * primer fiado que no alcanzó a pagarse entero.
 */
export function debeDesde(movimientos: readonly MovimientoDeDeudor[]): Date | null {
  let abonado = movimientos.filter((m) => m.tipo === 'abono').reduce((s, m) => s + m.monto, 0);
  for (const m of movimientos) {
    if (m.tipo !== 'cargo') continue;
    if (abonado >= m.monto) {
      abonado -= m.monto;
      continue;
    }
    return m.fecha;
  }
  return null;
}

/** El último abono que fue plata: ni una rebaja (deuda perdonada) ni una nota de crédito. */
export function ultimoPago(movimientos: readonly MovimientoDeDeudor[]): { fecha: Date; monto: number } | null {
  const pagos = movimientos.filter(
    (m) => m.tipo === 'abono' && !m.referenciaId.startsWith(PREFIJO_REBAJA) && m.origen !== 'nc' && m.origen !== 'anulacion',
  );
  const ultimo = pagos[pagos.length - 1];
  return ultimo ? { fecha: ultimo.fecha, monto: ultimo.monto } : null;
}

/**
 * DESDE CUÁNDO LLEVA SIN PAGAR (24-10-2026). El dueño no quiere plazos ni
 * "vencido": quiere saber cuántos días lleva cada uno sin pagar.
 *
 * Es la fecha más nueva entre su último pago de verdad y el fiado más viejo que
 * todavía debe. Si nunca pagó, desde que se le fió. Si pagó parte, desde ese
 * pago. Y si pagó todo y después volvió a fiar, desde el fiado nuevo: el pago
 * de hace tres meses no lo hace un moroso de tres meses por lo que llevó ayer.
 */
export function sinPagarDesde(saldoDeudor: number, movimientos: readonly MovimientoDeDeudor[]): Date | null {
  if (saldoDeudor <= 0) return null;
  const desde = debeDesde(movimientos);
  const pago = ultimoPago(movimientos);
  if (desde === null) return pago?.fecha ?? null;
  if (pago === null) return desde;
  return pago.fecha > desde ? pago.fecha : desde;
}

/** Cuántos días de Chile van de `desde` a `ahora`: lo de ayer en la tarde es 1, aunque no sean 24 horas. */
export function diasEntre(desde: Date, ahora: Date): number {
  const dia = (f: Date) => Date.parse(`${diaChileno(f)}T12:00:00Z`);
  return Math.max(0, Math.round((dia(ahora) - dia(desde)) / 86_400_000));
}

/**
 * Quién le debe plata al negocio, cuánto, desde cuándo y cuándo pagó por
 * última vez.
 *
 * La pregunta central del fiado, y no se podía responder: la cuenta corriente
 * solo se consultaba de a un cliente, sabiendo de antemano a quién mirar. Y con
 * solo el saldo, el que debe $8.000 desde hace tres meses se veía igual que el
 * que fió ayer.
 */
export class ListarDeudoresUseCase {
  constructor(private readonly cuentas: CuentaCorrienteClienteRepository) {}

  /**
   * `sucursalId`: LA LISTA DE UN LOCAL (24-10-2026), la de quienes se fiaron
   * ahí. La deuda es del cliente y no del local, así que se muestra entera; lo
   * que el local recorta es a quién se mira. Sin local ("Todos los locales"),
   * todos, como siempre.
   */
  async execute(
    filtro: { sucursalId?: string | null } = {},
    /** Para contar los días sin pagar. */
    ahora: Date = new Date(),
  ): Promise<ListarDeudoresOutput> {
    const [todas, movimientos] = await Promise.all([
      this.cuentas.listarConSaldo(),
      this.cuentas.movimientosDeLosDeudores(),
    ]);
    const local = filtro.sucursalId ?? null;
    const fiadoEn = (clienteId: string) => [
      ...new Set(
        (movimientos.get(clienteId) ?? [])
          .filter((m) => m.tipo === 'cargo' && m.sucursalId)
          .map((m) => m.sucursalId as string),
      ),
    ];
    const cuentas = local === null ? todas : todas.filter((c) => fiadoEn(c.clienteId).includes(local));
    const deudores = cuentas.map((c) => {
      const kardex = sinPagosAnulados(movimientos.get(c.clienteId) ?? []);
      const desde = c.saldoDeudor > 0 ? debeDesde(kardex) : null;
      const pago = ultimoPago(kardex);
      const sinPagar = sinPagarDesde(c.saldoDeudor, kardex);
      return {
        ...c,
        debeDesde: desde?.toISOString() ?? null,
        ultimoPago: pago ? { fecha: pago.fecha.toISOString(), monto: pago.monto } : null,
        fiadoEn: fiadoEn(c.clienteId),
        sinPagarDesde: sinPagar?.toISOString() ?? null,
        diasSinPagar: sinPagar === null ? null : diasEntre(sinPagar, ahora),
      };
    });
    return {
      deudores,
      // Solo los saldos deudores: quien tiene saldo a favor no es plata por
      // cobrar, y restarlo escondería parte de lo que sí se debe.
      totalPorCobrar: cuentas.filter((c) => c.saldoDeudor > 0).reduce((s, c) => s + c.saldoDeudor, 0),
    };
  }
}
