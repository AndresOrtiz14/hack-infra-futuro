import { DomainEvent } from '@shared/domain/domain-event';
import { EventPublisher } from '@shared/application/event-publisher';
import { AvisarEncargosDeMananaUseCase } from './avisar-encargos-de-manana.use-case';
import { EncargosDeMananaPort, EncargosDeUnLocal } from '../ports/encargos-de-manana.port';
import { EncargosDeMananaEvent } from '../../domain/events/encargos-de-manana.event';

/**
 * EL AVISO DE LOS ENCARGOS DE MAÑANA (24-10-2026): la panadería se enteraba de
 * la torta del sábado el sábado.
 */
describe('AvisarEncargosDeMananaUseCase', () => {
  function armar(ahora: string, grupos: EncargosDeUnLocal[]) {
    const pedidos: string[] = [];
    const encargos: EncargosDeMananaPort = {
      delDia: (dia: string) => {
        pedidos.push(dia);
        return Promise.resolve(grupos);
      },
    };
    const publicados: DomainEvent[] = [];
    const publisher = { publish: (e: DomainEvent[]) => (publicados.push(...e), Promise.resolve()) } as unknown as EventPublisher;
    const caso = new AvisarEncargosDeMananaUseCase(encargos, publisher, (_t, fn) => fn(), () => new Date(ahora));
    return { caso, pedidos, publicados };
  }
  const torta = { tenantId: 't1', sucursalId: 's1', local: 'Casa matriz', encargos: [{ cliente: 'Marta', que: '1 Torta' }] };

  it('desde las 08:00 de Chile avisa los que se retiran MAÑANA, uno por local', async () => {
    // Viernes 23 de octubre, 08:05 en Chile (UTC−3).
    const { caso, pedidos, publicados } = armar('2026-10-23T11:05:00.000Z', [torta]);
    expect(await caso.execute()).toBe(1);
    expect(pedidos).toEqual(['2026-10-24']);
    const evento = publicados[0] as EncargosDeMananaEvent;
    expect(evento.eventName).toBe('ventas.encargos-de-manana');
    expect(evento.aggregateId).toBe('s1:2026-10-24');
    expect(evento.encargos).toEqual([{ cliente: 'Marta', que: '1 Torta' }]);
  });

  it('antes de las 08:00 no avisa nada todavía', async () => {
    const { caso, pedidos, publicados } = armar('2026-10-23T10:30:00.000Z', [torta]);
    expect(await caso.execute()).toBe(0);
    expect(pedidos).toEqual([]);
    expect(publicados).toEqual([]);
  });

  it('a las 23:00 de Chile, "mañana" es el día siguiente en Chile y no en UTC', async () => {
    // 23:00 del viernes 23 en Chile ya es sábado 24 en UTC.
    const { caso, pedidos } = armar('2026-10-24T02:00:00.000Z', []);
    await caso.execute();
    expect(pedidos).toEqual(['2026-10-24']);
  });
});
