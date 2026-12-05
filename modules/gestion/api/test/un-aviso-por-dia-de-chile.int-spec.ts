/**
 * #160 DE LA LISTA DEL 29-11: UN AVISO NO SALE DOS VECES EN EL CAMBIO DE DÍA UTC.
 *
 * El mismo aviso entra una vez por día, y el día lo cortaba el índice a
 * medianoche UTC: en Chile son las 21:00 en verano. El aviso de las 19:00 y el
 * mismo a las 22:30 caían en días UTC distintos y salían los dos, la misma
 * tarde. Va contra Postgres porque la regla vive en el SQL de `crearSiNoExiste`.
 */
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotificacionRepository } from '@modules/notificaciones/domain/repositories/notificacion.repository';
import { Notificacion } from '@modules/notificaciones/domain/entities/notificacion.entity';
import { TipoNotificacion } from '@modules/notificaciones/domain/value-objects/tipo-notificacion.vo';

describe('Un aviso por día de Chile (#160)', () => {
  let entorno: AppDePruebas;
  let repo: NotificacionRepository;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    repo = entorno.app.get(NotificacionRepository);
    ds = entorno.app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(entorno.app);
  });

  afterAll(async () => {
    await cerrarApp(entorno.app);
  });

  const aviso = (occurredOn: string, referenciaId = 'ficha-pisco:bajo') =>
    Notificacion.crear({
      tenantId: UniqueEntityId.desde(TENANT_ID_PRUEBA),
      tipo: TipoNotificacion.desdeCodigo('stock_bajo'),
      titulo: 'Queda poco pisco',
      referenciaId,
      occurredOn: new Date(occurredOn),
    });

  const cuantos = async () => {
    const [fila] = await ds.query<Array<{ n: number }>>(
      `SELECT count(*)::int AS n FROM notificaciones_notificaciones WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    return fila.n;
  };

  it('el de las 19:00 y el de las 22:30 de Chile son el mismo día: entra uno solo', async () => {
    // 29-11 a las 19:00 en Chile (verano, UTC-3) es el 29 en UTC; a las 22:30 ya es el 30 en UTC.
    expect(await repo.crearSiNoExiste(aviso('2026-11-29T22:00:00Z'))).toBe(true);
    expect(await repo.crearSiNoExiste(aviso('2026-11-30T01:30:00Z'))).toBe(false);
    expect(await cuantos()).toBe(1);
  });

  it('al otro día de Chile vuelve a entrar', async () => {
    expect(await repo.crearSiNoExiste(aviso('2026-11-29T22:00:00Z'))).toBe(true);
    // 30-11 a las 22:00 en Chile: otro día.
    expect(await repo.crearSiNoExiste(aviso('2026-12-01T01:00:00Z'))).toBe(true);
    expect(await cuantos()).toBe(2);
  });

  it('otra referencia, el mismo día, entra igual; y sin referencia entra siempre', async () => {
    const aMano = () =>
      Notificacion.crear({
        tenantId: UniqueEntityId.desde(TENANT_ID_PRUEBA),
        tipo: TipoNotificacion.desdeCodigo('stock_bajo'),
        titulo: 'A mano',
        occurredOn: new Date('2026-11-30T01:30:00Z'),
      });
    expect(await repo.crearSiNoExiste(aviso('2026-11-29T22:00:00Z'))).toBe(true);
    expect(await repo.crearSiNoExiste(aviso('2026-11-30T01:30:00Z', 'ficha-ron:bajo'))).toBe(true);
    expect(await repo.crearSiNoExiste(aMano())).toBe(true);
    expect(await repo.crearSiNoExiste(aMano())).toBe(true);
    expect(await cuantos()).toBe(4);
  });
});
