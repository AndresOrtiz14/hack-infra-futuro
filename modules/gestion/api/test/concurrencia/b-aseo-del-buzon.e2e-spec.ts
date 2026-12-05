/**
 * EL ASEO DEL BUZÓN, contra Postgres real.
 *
 * Lo que se fija acá es la regla que faltaba al 27-08: el buzón guardaba cada
 * evento para siempre y con UN comerciante ya pesaba diez veces más que la
 * tabla de ventas. Lo que importa no es que borre, es QUÉ NO borra:
 *
 *  1. Borra lo publicado más viejo que la retención.
 *  2. NO toca lo pendiente ni lo fracasado, pase el tiempo que pase.
 *  3. NO toca lo publicado que todavía está dentro de la ventana.
 *  4. Respeta el presupuesto de tandas y avisa que quedó trabajo.
 *  5. Una retención mal configurada no borra nada, en vez de borrar todo.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from '../utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';
import { OutboxEventOrmEntity } from '@shared/infrastructure/outbox/outbox-event.orm-entity';
import { PurgarOutboxPublicadoUseCase } from '@shared/infrastructure/outbox/purgar-outbox-publicado.use-case';

describe('El buzón se limpia solo, sin borrar lo que hay que mirar', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let purga: PurgarOutboxPublicadoUseCase;

  const DIA = 24 * 60 * 60 * 1000;
  const ahora = new Date('2026-08-27T12:00:00.000Z');
  const haceDias = (n: number) => new Date(ahora.getTime() - n * DIA);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    purga = app.get(PurgarOutboxPublicadoUseCase);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    delete process.env.OUTBOX_RETENCION_DIAS;
    delete process.env.OUTBOX_PURGA_TANDA;
    delete process.env.OUTBOX_PURGA_TANDAS_MAX;
  });

  afterAll(async () => {
    delete process.env.OUTBOX_RETENCION_DIAS;
    delete process.env.OUTBOX_PURGA_TANDA;
    delete process.env.OUTBOX_PURGA_TANDAS_MAX;
    await cerrarApp(app);
  });

  const sembrar = async (props: Partial<OutboxEventOrmEntity>) => {
    const repo = dataSource.getRepository(OutboxEventOrmEntity);
    const fila = repo.create({
      id: crypto.randomUUID(),
      tenantId: TENANT_ID_PRUEBA,
      sucursalId: null,
      aggregateId: crypto.randomUUID(),
      eventName: 'aseo.prueba',
      payload: { eventName: 'aseo.prueba' },
      occurredOn: haceDias(200),
      createdAt: haceDias(200),
      attempts: 0,
      nextAttemptAt: null,
      ...props,
    });
    await repo.save(fila);
    return fila;
  };

  const cuantasQuedan = () => dataSource.getRepository(OutboxEventOrmEntity).count();

  it('borra lo publicado viejo y deja intacto lo pendiente y lo fracasado', async () => {
    const viejaPublicada = await sembrar({ publishedAt: haceDias(120) });
    const pendienteVieja = await sembrar({ publishedAt: null });
    const fracasadaVieja = await sembrar({
      publishedAt: null,
      fracasadoEn: haceDias(150),
      lastError: 'la cuenta estaba apagada',
    });
    const publicadaReciente = await sembrar({ publishedAt: haceDias(10) });

    const r = await purga.execute(ahora);

    expect(r.borrados).toBe(1);
    expect(r.quedaronPendientes).toBe(false);

    const repo = dataSource.getRepository(OutboxEventOrmEntity);
    expect(await repo.findOneBy({ id: viejaPublicada.id })).toBeNull();
    // Las tres que importan siguen ahí. Un fracaso de hace cinco meses es la
    // evidencia de un problema sin resolver: borrarlo sería taparlo.
    expect(await repo.findOneBy({ id: pendienteVieja.id })).not.toBeNull();
    expect(await repo.findOneBy({ id: fracasadaVieja.id })).not.toBeNull();
    expect(await repo.findOneBy({ id: publicadaReciente.id })).not.toBeNull();
  });

  it('respeta el borde de la ventana: justo adentro se queda, justo afuera se va', async () => {
    process.env.OUTBOX_RETENCION_DIAS = '30';
    const adentro = await sembrar({ publishedAt: haceDias(29) });
    const afuera = await sembrar({ publishedAt: haceDias(31) });

    await purga.execute(ahora);

    const repo = dataSource.getRepository(OutboxEventOrmEntity);
    expect(await repo.findOneBy({ id: adentro.id })).not.toBeNull();
    expect(await repo.findOneBy({ id: afuera.id })).toBeNull();
  });

  it('corta al agotar el presupuesto de tandas y lo dice, en vez de comerse la noche', async () => {
    for (let i = 0; i < 7; i++) {
      await sembrar({ publishedAt: haceDias(100 + i) });
    }
    process.env.OUTBOX_PURGA_TANDA = '2';
    process.env.OUTBOX_PURGA_TANDAS_MAX = '2';

    const r = await purga.execute(ahora);

    expect(r.borrados).toBe(4);
    expect(r.quedaronPendientes).toBe(true);
    expect(await cuantasQuedan()).toBe(3);

    // Y la corrida siguiente sigue donde iba: el aseo se pone al día solo.
    process.env.OUTBOX_PURGA_TANDAS_MAX = '20';
    const segunda = await purga.execute(ahora);
    expect(segunda.borrados).toBe(3);
    expect(segunda.quedaronPendientes).toBe(false);
    expect(await cuantasQuedan()).toBe(0);
  });

  it('una retención mal configurada no borra nada, en vez de vaciar el buzón', async () => {
    await sembrar({ publishedAt: haceDias(500) });

    for (const valor of ['0', '-1', 'todos']) {
      process.env.OUTBOX_RETENCION_DIAS = valor;
      const r = await purga.execute(ahora);
      expect(r.borrados).toBe(0);
      expect(await cuantasQuedan()).toBe(1);
    }
  });
});
