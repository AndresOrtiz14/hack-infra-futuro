import { debeDesde, diasEntre, ListarDeudoresUseCase, sinPagarDesde, sinPagosAnulados, ultimoPago } from './listar-deudores.use-case';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { MovimientoDeDeudor } from '../../domain/repositories/cuenta-corriente-cliente.repository';

/**
 * DESDE CUÁNDO DEBE Y CUÁNDO PAGÓ. Con solo el saldo, el que debe $8.000 desde
 * hace tres meses se veía igual que el que fió ayer.
 */
describe('Lista de deudores · desde cuándo debe y el último pago', () => {
  const mov = (tipo: 'cargo' | 'abono', monto: number, dia: string, referenciaId = `r-${dia}`, origen = 'venta'): MovimientoDeDeudor => ({
    tipo,
    monto,
    fecha: new Date(`${dia}T15:00:00Z`),
    referenciaId,
    origen,
  });

  it('los pagos tapan primero lo más viejo: debe desde el primer fiado que no alcanzó a pagarse', () => {
    const kardex = [
      mov('cargo', 5000, '2026-08-01'),
      mov('cargo', 3000, '2026-08-10'),
      mov('abono', 6000, '2026-08-20', 'fiado:a', 'ajuste'),
      mov('cargo', 2000, '2026-09-01'),
    ];
    // Los $6.000 pagan el del 1 de agosto entero y $1.000 del 10: debe desde el 10.
    expect(debeDesde(kardex)?.toISOString().slice(0, 10)).toBe('2026-08-10');
  });

  it('si pagó todo, no debe desde ninguna fecha', () => {
    expect(debeDesde([mov('cargo', 5000, '2026-08-01'), mov('abono', 5000, '2026-08-02', 'fiado:b', 'ajuste')])).toBeNull();
  });

  it('el último pago es plata de verdad: una rebaja o una nota de crédito no cuentan como pago', () => {
    const kardex = [
      mov('cargo', 9000, '2026-08-01'),
      mov('abono', 2000, '2026-08-05', 'fiado:c', 'ajuste'),
      mov('abono', 1000, '2026-08-07', 'rebaja:d', 'ajuste'),
      mov('abono', 500, '2026-08-08', 'nc-1', 'nc'),
    ];
    expect(ultimoPago(kardex)).toEqual({ fecha: new Date('2026-08-05T15:00:00Z'), monto: 2000 });
  });

  it('un pago anulado no es su último pago, y la deuda que vuelve no es un fiado nuevo (03-11-2026)', () => {
    const kardex = sinPagosAnulados([
      mov('cargo', 21750, '2026-08-01'),
      mov('abono', 3000, '2026-08-10', 'fiado:bien', 'ajuste'),
      mov('abono', 217505000, '2026-11-03', 'fiado:mal', 'ajuste'),
      mov('cargo', 217505000, '2026-11-03', 'fiado:mal:anulacion', 'anulacion'),
    ]);
    expect(ultimoPago(kardex)).toEqual({ fecha: new Date('2026-08-10T15:00:00Z'), monto: 3000 });
    expect(debeDesde(kardex)?.toISOString().slice(0, 10)).toBe('2026-08-01');
  });

  it('la anulación de una venta fiada sigue contando como deuda', () => {
    const kardex = [mov('cargo', 5000, '2026-08-01', 'venta-1:anulacion', 'anulacion')];
    expect(sinPagosAnulados(kardex)).toHaveLength(1);
  });

  it('el que nunca pagó no tiene último pago', () => {
    expect(ultimoPago([mov('cargo', 9000, '2026-08-01')])).toBeNull();
  });
});

/**
 * CUÁNTOS DÍAS LLEVA SIN PAGAR (24-10-2026). El dueño no quiere plazo ni
 * "vencido": quiere ordenar la lista por los días que lleva cada uno sin pagar.
 */
describe('Lista de deudores · días sin pagar', () => {
  const mov = (tipo: 'cargo' | 'abono', monto: number, dia: string, referenciaId = `r-${dia}`, origen = 'venta'): MovimientoDeDeudor => ({
    tipo,
    monto,
    fecha: new Date(`${dia}T15:00:00Z`),
    referenciaId,
    origen,
  });
  const dia = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

  it('desde su último pago, si pagó una parte', () => {
    const kardex = [mov('cargo', 9000, '2026-08-01'), mov('abono', 2000, '2026-09-10', 'fiado:a', 'ajuste')];
    expect(dia(sinPagarDesde(7000, kardex))).toBe('2026-09-10');
  });

  it('desde que se le fió, si nunca pagó', () => {
    expect(dia(sinPagarDesde(9000, [mov('cargo', 9000, '2026-08-01'), mov('cargo', 1000, '2026-09-01')]))).toBe('2026-08-01');
  });

  it('si pagó todo y volvió a fiar, desde el fiado nuevo y no desde el pago viejo', () => {
    const kardex = [
      mov('cargo', 5000, '2026-07-01'),
      mov('abono', 5000, '2026-07-15', 'fiado:b', 'ajuste'),
      mov('cargo', 3000, '2026-10-20'),
    ];
    expect(dia(sinPagarDesde(3000, kardex))).toBe('2026-10-20');
  });

  it('el que no debe no lleva días sin pagar; los días van por el calendario de Chile', () => {
    expect(sinPagarDesde(0, [mov('cargo', 5000, '2026-08-01')])).toBeNull();
    // Ayer a las 23:00 de Chile y hoy a las 08:00: 1 día, aunque sean 9 horas.
    expect(diasEntre(new Date('2026-10-24T02:00:00Z'), new Date('2026-10-24T11:00:00Z'))).toBe(1);
  });

  it('la lista trae los días sin pagar de cada uno', async () => {
    const cuentas = {
      listarConSaldo: async () => [{ clienteId: 'c1', saldoDeudor: 7000 }, { clienteId: 'c2', saldoDeudor: -500 }],
      movimientosDeLosDeudores: async () =>
        new Map([['c1', [mov('cargo', 9000, '2026-08-01'), mov('abono', 2000, '2026-10-14', 'fiado:a', 'ajuste')]]]),
    } as unknown as CuentaCorrienteClienteRepository;
    const { deudores } = await new ListarDeudoresUseCase(cuentas).execute({}, new Date('2026-10-24T15:00:00Z'));
    expect(deudores.map((d) => [d.clienteId, d.diasSinPagar])).toEqual([
      ['c1', 10],
      ['c2', null],
    ]);
  });
});
