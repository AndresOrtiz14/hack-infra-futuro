import { ConsultarDetalleDeCierreUseCase } from './consultar-detalle-de-cierre.use-case';
import { CobroDeTarjetaDelTurno } from '../ports/cobros-de-tarjeta-del-turno.port';

/**
 * S61 (auditoría del 12-11; "sigue igual" en la prueba del 28-11): una venta
 * devuelta entera a la tarjeta seguía como cobro vivo y la suma del sistema
 * esperaba esa plata. La devolución viene en la lista, en negativo y marcada.
 */
describe('ConsultarDetalleDeCierreUseCase · la devolución a la tarjeta', () => {
  const cobro = (cobroId: string, monto: number, extra: Partial<CobroDeTarjetaDelTurno> = {}): CobroDeTarjetaDelTurno => ({
    cobroId,
    fecha: '2026-11-28T15:00:00.000Z',
    monto,
    medio: 'debito',
    documento: null,
    cobradoPor: null,
    anulado: false,
    ...extra,
  });

  const detalle = (cobros: CobroDeTarjetaDelTurno[], declarado: number) =>
    new ConsultarDetalleDeCierreUseCase(
      {
        buscar: () =>
          Promise.resolve({
            id: 'cierre-1',
            fecha: '2026-11-28T12:00:00.000Z',
            cerradoEn: '2026-11-28T20:00:00.000Z',
            sucursalId: null,
            lineas: [{ medio: 'tarjeta', esperado: 1090, declarado, descuadre: declarado - 1090, operaciones: 2 }],
          }),
      } as never,
      { listar: () => Promise.resolve(cobros) },
      { tieneFoto: () => Promise.resolve(false) } as never,
    ).execute('cierre-1');

  it('suma la devolución en negativo pero no la cuenta como una operación del voucher', async () => {
    const cobros = [
      cobro('venta-1', 1090),
      cobro('venta-3', 1690),
      cobro('nota-credito:nc-1', -1690, { devolucion: true, documento: 'Nota de crédito 1' }),
    ];

    const resultado = await detalle(cobros, 1090);

    expect(resultado.comparacion).toMatchObject({ cobrosDelSistema: 2, sumaDelSistema: 1090 });
    expect(resultado.sugerencias).toEqual([]);
    expect(resultado.cobrosDeTarjeta).toHaveLength(3);
  });
});
