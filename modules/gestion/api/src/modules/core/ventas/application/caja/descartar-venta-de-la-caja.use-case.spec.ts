import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { DescartarVentaDeLaCajaUseCase } from './descartar-venta-de-la-caja.use-case';

/**
 * DESCARTAR UNA VENTA DE LA CAJA QUE NO SUBIÓ PIDE LA CLAVE DE UN
 * ADMINISTRADOR (M18, 28-11-2026). Antes la caja la borraba sin preguntar:
 * la boleta en manos del cliente, el dinero en el cajón y ningún rastro.
 */
describe('Descartar una venta de la caja instalada', () => {
  const HORA = new Date('2026-11-28T13:05:00.000Z');
  const AHORA = new Date('2026-11-28T15:00:00.000Z');
  const claves: ClaveDeAdminPort = { confirmar: (clave: string) => Promise.resolve(clave === 'la-del-jefe') };
  let avisos: InMemoryEventPublisher;
  let descartar: DescartarVentaDeLaCajaUseCase;

  beforeEach(() => {
    avisos = new InMemoryEventPublisher();
    descartar = new DescartarVentaDeLaCajaUseCase(claves, avisos, () => AHORA);
  });

  const venta = { claveIdempotencia: 'caja-1:venta-1', total: 12500, hechaEn: HORA };

  it('sin la clave de un administrador no se descarta', async () => {
    await expect(descartar.execute({ ...venta, clave: 'la-del-cajero' })).rejects.toBeInstanceOf(
      ClaveDeAdminIncorrectaException,
    );
    expect(avisos.publicados).toEqual([]);
  });

  it('con la clave, se descarta; sin folio impreso no hay a quién avisar', async () => {
    await expect(descartar.execute({ ...venta, clave: 'la-del-jefe' })).resolves.toEqual({ descartada: true, folio: null });
    expect(avisos.publicados).toEqual([]);
  });

  it('si la boleta ya salió con su folio, el dueño se entera: ese folio no llega al SII', async () => {
    const r = await descartar.execute({ ...venta, clave: 'la-del-jefe', folio: 1203, dispositivoId: 'caja-7' });

    expect(r).toEqual({ descartada: true, folio: 1203 });
    expect(avisos.publicados).toEqual([
      expect.objectContaining({
        eventName: 'caja.boleta-descartada',
        aggregateId: 'caja-1:venta-1',
        folio: 1203,
        dispositivoId: 'caja-7',
        total: 12500,
        hechaEn: HORA,
        occurredOn: AHORA,
      }),
    ]);
  });
});
