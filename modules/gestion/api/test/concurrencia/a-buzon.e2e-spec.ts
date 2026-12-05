/**
 * Carreras del BUZÓN DE EVENTOS contra Postgres real (pruebas 1 a 3 de la
 * auditoría de concurrencia del 24-08, sección 6 del informe).
 *
 * Lo que se fija acá es la mecánica que faltó el 23-08 (15 cobros por $53.391
 * reintentando en silencio contra una cuenta apagada):
 *  1. Un handler que siempre lanza NO reintenta para siempre: al agotar el
 *     tope la fila fracasa, sale del lote y genera el aviso en la campana.
 *  2. Un `ErrorDefinitivoDeEvento` fracasa al PRIMER intento.
 *  3. Dos pollers en paralelo sobre el mismo lote despachan cada evento
 *     EXACTAMENTE una vez (el reclamo con FOR UPDATE SKIP LOCKED).
 *  4. El reencolado devuelve la fila al lote y se vuelve a procesar.
 *
 * El caso de uso se ejercita directo (no por HTTP): el poller ES un proceso
 * interno, y lo que se prueba es su contrato con la base.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import {
  AppDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
} from '../utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import { OutboxEventOrmEntity } from '@shared/infrastructure/outbox/outbox-event.orm-entity';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import {
  ListarEventosFracasadosUseCase,
  ReencolarEventoFracasadoUseCase,
} from '@shared/infrastructure/outbox/bandeja-de-fracasados.use-cases';
import { TenantContext } from '@shared/infrastructure/tenant-context';

describe('El buzón se rinde, avisa y no despacha dos veces — carreras contra Postgres', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let bus: DomainEventBus;
  let poller: ProcesarOutboxPendienteUseCase;

  // El bus no tiene unsubscribe: un handler suscrito en un test seguiría vivo
  // en el siguiente. Cada test usa su PROPIO nombre de evento y queda aislado.
  const eventoDe = (prueba: string) => `concurrencia.prueba.${prueba}`;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    bus = app.get(DomainEventBus);
    poller = app.get(ProcesarOutboxPendienteUseCase);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Fila pendiente más vieja que el margen del camino rápido: la población normal del poller. */
  const sembrarFila = async (props: Partial<OutboxEventOrmEntity> = {}) => {
    const repo = dataSource.getRepository(OutboxEventOrmEntity);
    const agregadoId = props.aggregateId ?? crypto.randomUUID();
    const fila = repo.create({
      id: props.id ?? crypto.randomUUID(),
      tenantId: props.tenantId ?? TENANT_ID_PRUEBA,
      sucursalId: null,
      aggregateId: agregadoId,
      eventName: props.eventName ?? 'concurrencia.prueba',
      // El payload lleva el MISMO agregado que la columna: el handler cuenta
      // despachos por agregado y la columna es lo que reclama el poller.
      payload: {
        eventName: props.eventName ?? 'concurrencia.prueba',
        aggregateId: agregadoId,
        occurredOn: new Date(),
      },
      occurredOn: new Date(),
      createdAt: new Date(Date.now() - 5 * 60_000),
      attempts: props.attempts ?? 0,
      nextAttemptAt: props.nextAttemptAt ?? null,
      ...props,
    });
    await repo.save(fila);
    return fila;
  };

  it('prueba 1: el handler que siempre lanza termina fracasado, fuera del lote y con aviso en la campana', async () => {
    const EVENTO = eventoDe('tope');
    const fila = await sembrarFila({ eventName: EVENTO });
    bus.subscribe(EVENTO, () => {
      throw new Error('La cuenta destino está desactivada');
    });

    // Se procesa hasta agotar el tope. next_attempt_at crece con backoff, así
    // que entre corridas se lo vence a mano: lo que se prueba es el TOPE, no
    // la espera.
    const maxIntentos = 3;
    process.env.OUTBOX_MAX_INTENTOS = String(maxIntentos);
    try {
      for (let intento = 0; intento < maxIntentos + 2; intento++) {
        await poller.execute();
        await dataSource
          .getRepository(OutboxEventOrmEntity)
          .update(fila.id, { nextAttemptAt: new Date(Date.now() - 1000) });
      }
    } finally {
      delete process.env.OUTBOX_MAX_INTENTOS;
    }

    const guardada = await dataSource.getRepository(OutboxEventOrmEntity).findOneByOrFail({ id: fila.id });
    expect(guardada.fracasadoEn).not.toBeNull();
    expect(guardada.attempts).toBe(maxIntentos);
    expect(guardada.publishedAt).toBeNull();

    // Fracasada NO vuelve al lote aunque se le venza la espera.
    const otra = await poller.execute();
    expect(otra.procesados).toBe(0);

    // Y el aviso llegó a la campana del negocio como notificación 'sistema'.
    const avisos = await dataSource.query(
      `SELECT titulo, referencia_id FROM notificaciones_notificaciones WHERE tenant_id = $1 AND tipo = 'sistema'`,
      [TENANT_ID_PRUEBA],
    );
    expect(avisos).toHaveLength(1);
    // La referencia lleva el numero de intento: sin el, el indice unico de
    // avisos (por dia) se comia la campana del re-fracaso de una fila
    // reencolada el mismo dia. Cada rendicion suena.
    expect(avisos[0].referencia_id).toBe(`${fila.id}:intento-${maxIntentos}`);
  });

  it('prueba 2: un ErrorDefinitivoDeEvento fracasa al PRIMER intento, sin gastar el tope', async () => {
    const EVENTO = eventoDe('definitivo');
    const fila = await sembrarFila({ eventName: EVENTO });
    bus.subscribe(EVENTO, () => {
      throw new ErrorDefinitivoDeEvento('El cliente de esta venta ya no existe');
    });

    const salida = await poller.execute();

    expect(salida.fracasados).toBe(1);
    const guardada = await dataSource.getRepository(OutboxEventOrmEntity).findOneByOrFail({ id: fila.id });
    expect(guardada.fracasadoEn).not.toBeNull();
    expect(guardada.attempts).toBe(1);
    expect(guardada.lastError).toBe('El cliente de esta venta ya no existe');
  });

  it('prueba 3: dos pollers en paralelo despachan cada evento exactamente una vez', async () => {
    const EVENTO = eventoDe('dos-pollers');
    const FILAS = 50;
    for (let i = 0; i < FILAS; i++) {
      await sembrarFila({ eventName: EVENTO });
    }
    const despachos = new Map<string, number>();
    bus.subscribe(EVENTO, (evento) => {
      despachos.set(evento.aggregateId, (despachos.get(evento.aggregateId) ?? 0) + 1);
      return Promise.resolve();
    });

    const [a, b] = await Promise.all([poller.execute(FILAS), poller.execute(FILAS)]);

    // Entre los dos procesaron todo, sin superposición: cada agregado UNA vez.
    expect(a.procesados + b.procesados).toBe(FILAS);
    expect(despachos.size).toBe(FILAS);
    expect([...despachos.values()].every((n) => n === 1)).toBe(true);
    const pendientes = await dataSource
      .getRepository(OutboxEventOrmEntity)
      .countBy({ publishedAt: IsNull() });
    expect(pendientes).toBe(0);
  });

  it('prueba 4: el reencolado devuelve la fila fracasada al lote y se procesa', async () => {
    const EVENTO = eventoDe('reencolado');
    const fila = await sembrarFila({ eventName: EVENTO });
    let intentos = 0;
    bus.subscribe(EVENTO, () => {
      intentos++;
      // Fracasa la primera vez (definitivo); tras corregir "la causa", pasa.
      if (intentos === 1) throw new ErrorDefinitivoDeEvento('la caja estaba apagada');
      return Promise.resolve();
    });

    await poller.execute();
    const fracasada = await dataSource.getRepository(OutboxEventOrmEntity).findOneByOrFail({ id: fila.id });
    expect(fracasada.fracasadoEn).not.toBeNull();

    const reencolado = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      app.get(ReencolarEventoFracasadoUseCase).execute(fila.id),
    );
    expect(reencolado).toBe(true);

    // Reencolar dos veces: la segunda pierde sin romper nada.
    const segundo = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      app.get(ReencolarEventoFracasadoUseCase).execute(fila.id),
    );
    expect(segundo).toBe(false);

    const salida = await poller.execute();
    expect(salida.publicados).toBe(1);
    const publicada = await dataSource.getRepository(OutboxEventOrmEntity).findOneByOrFail({ id: fila.id });
    expect(publicada.publishedAt).not.toBeNull();
    expect(publicada.fracasadoEn).toBeNull();
  });

  it('prueba 5: una fila estacionada a mano se ve en la bandeja y se puede reencolar', async () => {
    // Así quedaron los 17 cobros de don Claudio el 24-08: apartados al año 2099
    // para que no dispararan diecisiete campanas de golpe. Sin `fracasado_en`,
    // la bandeja no los mostraba y quedaban invisibles justo donde había que
    // verlos.
    const EVENTO = eventoDe('retenida');
    const fila = await sembrarFila({
      eventName: EVENTO,
      attempts: 74,
      nextAttemptAt: new Date('2099-01-01T00:00:00.000Z'),
      lastError: "La cuenta '47000' está inactiva y no admite movimientos",
    });

    const bandeja = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      app.get(ListarEventosFracasadosUseCase).execute(),
    );
    const vista = bandeja.find((e) => e.id === fila.id);
    expect(vista).toBeDefined();
    expect(vista?.estado).toBe('retenido');
    expect(vista?.fracasoEl).toBeNull();
    expect(vista?.intentos).toBe(74);

    // Y se destraba por el mismo botón que las fracasadas.
    let despachos = 0;
    bus.subscribe(EVENTO, () => {
      despachos++;
      return Promise.resolve();
    });
    const reencolado = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      app.get(ReencolarEventoFracasadoUseCase).execute(fila.id),
    );
    expect(reencolado).toBe(true);

    const salida = await poller.execute();
    expect(salida.publicados).toBe(1);
    expect(despachos).toBe(1);
  });

  it('prueba 5b: una fila en backoff normal NO es una retenida', async () => {
    // El límite importa: si el umbral fuera muy chico, cada fila esperando su
    // reintento aparecería como problema y la bandeja dejaría de significar
    // algo. El backoff tiene techo en una hora; media hora es backoff sano.
    const fila = await sembrarFila({
      eventName: eventoDe('en-backoff'),
      attempts: 3,
      nextAttemptAt: new Date(Date.now() + 30 * 60_000),
    });

    const bandeja = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      app.get(ListarEventosFracasadosUseCase).execute(),
    );
    expect(bandeja.find((e) => e.id === fila.id)).toBeUndefined();
  });
});
