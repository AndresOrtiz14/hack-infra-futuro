import { DataSource } from 'typeorm';
import { fechaLocalDesde } from '../../../application/fecha-local';
import { ConciliacionDeTarjetaQuery } from './conciliacion-de-tarjeta.query';

describe('ConciliacionDeTarjetaQuery', () => {
  it('lo vendido del 17 abarca el día chileno completo, incluidos los cobros de la noche', async () => {
    let parametros: unknown[] = [];
    const query = jest.fn((_sql: string, recibidos: unknown[]) => {
      parametros = recibidos;
      return Promise.resolve([]);
    });
    const conciliacion = new ConciliacionDeTarjetaQuery({ query } as unknown as DataSource);

    // Así llegan desde el controller: el día que pidió el comerciante.
    await conciliacion.vendidoConTarjeta(fechaLocalDesde('2026-08-17'), fechaLocalDesde('2026-08-17'));

    // El 17 en Chile (UTC−4) va de las 04:00 UTC del 17 a las 03:59 UTC del 18:
    // un cobro de las 21:00 del 17 (01:00 UTC del 18) queda adentro.
    const [, desde, hasta] = parametros as [string, Date, Date];
    expect(desde.toISOString()).toBe('2026-08-17T04:00:00.000Z');
    expect(hasta.toISOString()).toBe('2026-08-18T03:59:59.999Z');
  });
});
