import { DataSource } from 'typeorm';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { OutboxEventOrmEntity } from './outbox-event.orm-entity';
import { ErrorDefinitivoDeEvento } from './error-definitivo-de-evento';
import {
  ProcesarOutboxPendienteUseCase,
  BACKOFF_TECHO_SEG,
  MAX_INTENTOS_POR_DEFECTO,
} from './procesar-outbox-pendiente.use-case';

/**
 * El poller redespacha eventos FUERA de cualquier request, así que es el único
 * que tiene que abrir el scope de tenant por su cuenta. Cuando no lo hacía, todo
 * repositorio consultaba el tenant `__default__`: los handlers fallaban (o, peor,
 * escribían en un tenant fantasma) y el evento se reintentaba para siempre.
 *
 * Estos tests miran exactamente eso —qué contexto ve el handler— con un
 * repositorio falso, sin Postgres.
 */
describe('ProcesarOutboxPendienteUseCase', () => {
  let filas: OutboxEventOrmEntity[];
  let updates: Array<{ id: string; cambios: Partial<OutboxEventOrmEntity> }>;
  let ultimoWhere: unknown;

  const filaDe = (props: Partial<OutboxEventOrmEntity>): OutboxEventOrmEntity =>
    ({
      id: props.id ?? 'fila-1',
      tenantId: props.tenantId ?? 'tenant-a',
      aggregateId: 'agregado-1',
      eventName: 'prueba.evento',
      payload: { eventName: 'prueba.evento', aggregateId: 'agregado-1', occurredOn: new Date() },
      occurredOn: new Date(),
      // Más vieja que el margen del camino rápido: la población normal del
      // poller. La fila recién nacida (que el margen deja afuera) se arma a
      // mano en su propio test.
      createdAt: new Date(Date.now() - 2 * 60_000),
      publishedAt: null,
      attempts: props.attempts ?? 0,
      lastError: null,
      nextAttemptAt: props.nextAttemptAt ?? null,
      fracasadoEn: null,
      ...props,
    }) as OutboxEventOrmEntity;

  /**
   * Emula el RECLAMO del lote sobre el array `filas`: aplica el mismo filtro
   * de elegibilidad que el SQL real (pendiente, no fracasada, espera vencida,
   * más vieja que el margen), MUTA `nextAttemptAt` con el TTL del reclamo
   * —igual que el UPDATE real— y devuelve los ids. El `find` posterior solo
   * conoce esos ids, como en Postgres.
   */
  const dataSourceFalso = () => {
    const repo = {
      createQueryBuilder: () => {
        let cambios: Partial<OutboxEventOrmEntity> = {};
        let parametros: { ahora: Date; frescuraMaxima: Date; limite: number };
        const qb = {
          update: () => qb,
          set: (c: Partial<OutboxEventOrmEntity>) => ((cambios = c), qb),
          where: (_sql: string, params: typeof parametros) => ((parametros = params), qb),
          returning: () => qb,
          execute: () => {
            const reclamadas = filas
              .filter(
                (f) =>
                  f.publishedAt === null &&
                  f.fracasadoEn === null &&
                  (f.nextAttemptAt === null || f.nextAttemptAt <= parametros.ahora) &&
                  f.createdAt <= parametros.frescuraMaxima,
              )
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .slice(0, parametros.limite);
            for (const f of reclamadas) {
              f.nextAttemptAt = cambios.nextAttemptAt as Date;
              // Espejo del `attempts: () => 'attempts + 1'` real: el reclamo
              // cobra el intento para que el crash deje huella.
              f.attempts += 1;
            }
            return Promise.resolve({ raw: reclamadas.map((f) => ({ id: f.id })) });
          },
        };
        return qb;
      },
      find: (opciones: { where: { id?: { value?: string[] } } }) => {
        ultimoWhere = opciones.where;
        // `In(ids)` es un FindOperator: los ids reclamados viajan en `.value`.
        const ids = opciones.where?.id?.value ?? [];
        return Promise.resolve(
          filas
            .filter((f) => ids.includes(f.id))
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        );
      },
      update: (
        criterio: string | { id: string },
        cambios: Partial<OutboxEventOrmEntity>,
      ) => {
        // El caso de uso escribe condicional (criterio objeto con IsNull());
        // aca las filas del fixture siempre siguen pendientes, asi que basta
        // extraer el id y dar la escritura por hecha.
        const id = typeof criterio === 'string' ? criterio : criterio.id;
        updates.push({ id, cambios });
        return Promise.resolve({ affected: 1 });
      },
    };
    return { getRepository: () => repo } as unknown as DataSource;
  };

  /** Anota el contexto que vio el handler en cada despacho. */
  const espiarContexto = (bus: DomainEventBus, alDespachar?: () => void) => {
    const visto: Array<{ tenant: string; usuario: string | null; local: string | null }> = [];
    bus.subscribe('prueba.evento', () => {
      visto.push({
        tenant: TenantContext.currentTenantId(),
        usuario: UsuarioContext.actual(),
        local: SucursalContext.filtro(),
      });
      alDespachar?.();
      return Promise.resolve();
    });
    return visto;
  };

  beforeEach(() => {
    filas = [];
    updates = [];
    ultimoWhere = undefined;
  });

  it('abre el scope del tenant de la fila (antes despachaba como __default__)', async () => {
    filas = [filaDe({ tenantId: 'tenant-a' })];
    const bus = new DomainEventBus();
    const visto = espiarContexto(bus);

    await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(visto.map((v) => v.tenant)).toEqual(['tenant-a']);
  });

  describe('el local de la fila', () => {
    const NORTE = '22222222-2222-4222-8222-222222222222';

    it('se reabre al despachar: el handler descuenta stock del local correcto', async () => {
      // Sin esto, redespachar una venta desde la cola fallaba con "no hay local
      // activo" y la fila quedaba trabada: la venta hecha y el stock sin
      // descontar. El poller no está parado en ningún local, así que la
      // columna es la única fuente.
      filas = [filaDe({ tenantId: 'tenant-a', sucursalId: NORTE })];
      const bus = new DomainEventBus();
      const visto = espiarContexto(bus);

      await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(visto.map((v) => v.local)).toEqual([NORTE]);
    });

    it('sin local en la fila no se inventa uno', async () => {
      // Hay eventos que no son de ningún local: un producto nuevo, un cliente
      // nuevo. Ahí el handler tiene que ver exactamente lo de siempre.
      filas = [filaDe({ tenantId: 'tenant-a', sucursalId: null })];
      const bus = new DomainEventBus();
      const visto = espiarContexto(bus);

      await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(visto.map((v) => v.local)).toEqual([null]);
    });

    it('dos locales en la misma corrida no se pisan', async () => {
      filas = [
        filaDe({ id: 'f1', tenantId: 'tenant-a', sucursalId: NORTE }),
        filaDe({ id: 'f2', tenantId: 'tenant-a', sucursalId: null }),
      ];
      const bus = new DomainEventBus();
      const visto = espiarContexto(bus);

      await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(visto.map((v) => v.local)).toEqual([NORTE, null]);
    });
  });

  it('abre un scope POR FILA: dos tenants en la misma corrida no se pisan', async () => {
    // Si el scope se abriera una sola vez por corrida, la segunda fila se
    // procesaría con el tenant de la primera — cross-tenant silencioso.
    filas = [
      filaDe({ id: 'f1', tenantId: 'tenant-a' }),
      filaDe({ id: 'f2', tenantId: 'tenant-b' }),
    ];
    const bus = new DomainEventBus();
    const visto = espiarContexto(bus);

    await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(visto.map((v) => v.tenant)).toEqual(['tenant-a', 'tenant-b']);
  });

  it('el despacho no hereda el usuario del que llamó: va explícitamente en null', async () => {
    filas = [filaDe({ tenantId: 'tenant-a' })];
    const bus = new DomainEventBus();
    const visto = espiarContexto(bus);
    const caso = new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus);

    // Simula que alguien cuelga el poller de un endpoint: el request trae otro
    // tenant y un usuario. Ninguno de los dos debe filtrarse al handler.
    await TenantContext.run('tenant-del-request', () =>
      UsuarioContext.run('usuario-del-request', () => caso.execute()),
    );

    expect(visto).toEqual([{ tenant: 'tenant-a', usuario: null }]);
  });

  it('una fila que falla no se lleva puesto el scope de la siguiente', async () => {
    filas = [
      filaDe({ id: 'f1', tenantId: 'tenant-a' }),
      filaDe({ id: 'f2', tenantId: 'tenant-b' }),
    ];
    const bus = new DomainEventBus();
    const visto: Array<{ tenant: string; usuario: string | null }> = [];
    bus.subscribe('prueba.evento', () => {
      const tenant = TenantContext.currentTenantId();
      visto.push({ tenant, usuario: UsuarioContext.actual() });
      if (tenant === 'tenant-a') throw new Error('el handler explotó');
      return Promise.resolve();
    });

    const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(visto.map((v) => v.tenant)).toEqual(['tenant-a', 'tenant-b']);
    expect(salida).toEqual({ procesados: 2, publicados: 1, fallidos: 1, fracasados: 0 });
    const fallida = updates.find((u) => u.id === 'f1');
    // El intento lo cobro el reclamo sobre la fila; el catch solo escribe el
    // error y el backoff.
    expect(filas.find((f) => f.id === 'f1')?.attempts).toBe(1);
    expect(fallida?.cambios.lastError).toBe('el handler explotó');
    expect(fallida?.cambios.nextAttemptAt?.getTime()).toBeGreaterThan(Date.now());
  });

  it('al salir de execute no queda ningún scope abierto', async () => {
    filas = [filaDe({ tenantId: 'tenant-a' })];
    const bus = new DomainEventBus();
    espiarContexto(bus);

    await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    // Produccion unifico los dos centinelas en uno (`SIN_TENANT`): el mono
    // todavia decia '__default__'. Lo que fija el test no cambia: al salir de
    // execute no queda ningun scope abierto.
    expect(TenantContext.currentTenantId()).toBe(SIN_TENANT);
    expect(UsuarioContext.actual()).toBeNull();
  });

  it('no reclama una fila cuya espera todavía no venció', async () => {
    filas = [filaDe({ nextAttemptAt: new Date(Date.now() + 60_000) })];
    const bus = new DomainEventBus();
    const visto = espiarContexto(bus);

    const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(visto).toHaveLength(0);
    expect(salida.procesados).toBe(0);
    // Con el lote vacío ni siquiera se relee la tabla.
    expect(ultimoWhere).toBeUndefined();
  });

  it('la fila recién nacida se le deja al camino rápido: el poller no la toca', async () => {
    // La fila se commitea ANTES de que el caso de uso llame a publish(): si el
    // poller la levantara al instante, las mismas reacciones correrían dos
    // veces en paralelo. El margen de frescura es el cierre de esa ventana.
    filas = [filaDe({ createdAt: new Date() })];
    const bus = new DomainEventBus();
    const visto = espiarContexto(bus);

    const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(visto).toHaveLength(0);
    expect(salida.procesados).toBe(0);
  });

  it('el reclamo adelanta la espera: un segundo poller sobre el mismo lote no levanta nada', async () => {
    // En Postgres esto lo garantizan el UPDATE atómico y el SKIP LOCKED; acá
    // se fija la semántica visible: reclamada la fila, deja de ser elegible
    // hasta que su corrida escriba el resultado o venza el TTL del reclamo.
    filas = [filaDe({ id: 'unica' })];
    const bus = new DomainEventBus();
    let despachos = 0;
    bus.subscribe('prueba.evento', () => {
      despachos += 1;
      // El handler nunca termina dentro de esta corrida: la fila queda
      // reclamada, sin published_at ni backoff nuevo.
      return new Promise(() => undefined);
    });
    const caso = new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus);

    const primera = caso.execute();
    const segunda = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(despachos).toBe(1);
    expect(segunda.procesados).toBe(0);
    // La primera corrida queda viva a propósito (su handler no resuelve);
    // el test solo fija que la fila ya no es elegible para nadie más.
    void primera;
  });

  it('el lote lento renueva su reclamo en vez de perderlo con las filas en vuelo', async () => {
    // El caso que de verdad pasa: se cae el SII, el buzón se llena de eventos
    // fiscales y cada handler se va en timeout. Con el TTL de fábrica (900s) y
    // un lote de 50, el reclamo vencía en la fila 15 y otra réplica levantaba
    // las 35 que faltaban. Este test mira que el lote estire su propio reclamo.
    jest.useFakeTimers();
    try {
      filas = [filaDe({ id: 'f1' }), filaDe({ id: 'f2' }), filaDe({ id: 'f3' })];
      const bus = new DomainEventBus();
      // Cada handler tarda 10 minutos: más de la mitad del TTL, así que entre
      // uno y otro el reclamo tiene que renovarse o se pierde.
      bus.subscribe('prueba.evento', () => {
        jest.advanceTimersByTime(600_000);
        return Promise.resolve();
      });

      const caso = new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus);
      await caso.execute(50);

      // Una renovación mueve la espera y NADA más: ni publica, ni fracasa, ni
      // cobra intento (el intento ya lo cobró el reclamo; sumarlo acá haría
      // fracasar por tope a un lote que solo fue lento).
      const renovaciones = updates.filter(
        (u) => u.cambios.nextAttemptAt !== undefined && u.cambios.publishedAt === undefined,
      );
      expect(renovaciones.length).toBeGreaterThan(0);
      for (const renovacion of renovaciones) {
        expect(renovacion.cambios.attempts).toBeUndefined();
        expect(renovacion.cambios.fracasadoEn).toBeUndefined();
      }

      // Y renueva SOLO lo que falta: la primera fila ya escribió su resultado
      // y volver a reclamarla sería reclamar algo que no es de nadie.
      const idsDe = (u: (typeof renovaciones)[number]) =>
        (u.id as unknown as { value?: string[] }).value ?? [];
      expect(idsDe(renovaciones[0])).toEqual(['f2', 'f3']);
      expect(filas.every((f) => f.publishedAt !== null || f.attempts === 1)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('el backoff crece con los intentos pero tiene techo', async () => {
    // 2 ** 6698 da Infinity; Math.min lo corta en el techo, sin overflow.
    // (La fila vieja de 6698 intentos hoy fracasaría por el tope; el techo se
    // sigue probando con el tope corrido para arriba, porque protege al caso
    // de un OUTBOX_MAX_INTENTOS configurado bien alto.)
    process.env.OUTBOX_MAX_INTENTOS = '10000';
    try {
      filas = [filaDe({ id: 'vieja', attempts: 6698 })];
      const bus = new DomainEventBus();
      bus.subscribe('prueba.evento', () => {
        throw new Error('sigue fallando');
      });

      const antes = Date.now();
      await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      const espera = (updates[0].cambios.nextAttemptAt as Date).getTime() - antes;
      expect(espera).toBeLessThanOrEqual(BACKOFF_TECHO_SEG * 1000 + 1000);
      expect(espera).toBeGreaterThan(BACKOFF_TECHO_SEG * 1000 - 1000);
    } finally {
      delete process.env.OUTBOX_MAX_INTENTOS;
    }
  });

  describe('el buzón se rinde (P6)', () => {
    // Antes de esto la garantía real era "reintentar para siempre en
    // silencio": los 15 cobros del 23-08 llevaban 34 intentos contra una
    // cuenta apagada y nadie se había enterado. Estos tests fijan las dos
    // salidas del bucle: el tope de intentos y el error definitivo.

    it('al agotar el tope, la fila fracasa: sale del lote y no reprograma reintento', async () => {
      filas = [filaDe({ id: 'agotada', attempts: MAX_INTENTOS_POR_DEFECTO - 1 })];
      const bus = new DomainEventBus();
      bus.subscribe('prueba.evento', () => {
        throw new Error('la cuenta destino está desactivada');
      });

      const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(salida).toEqual({ procesados: 1, publicados: 0, fallidos: 0, fracasados: 1 });
      const cambios = updates.find((u) => u.id === 'agotada')!.cambios;
      expect(cambios.fracasadoEn).toBeInstanceOf(Date);
      expect(filas.find((f) => f.id === 'agotada')?.attempts).toBe(MAX_INTENTOS_POR_DEFECTO);
      expect(cambios.lastError).toBe('la cuenta destino está desactivada');
      // Sin próximo intento: fracasada no vuelve al lote hasta que un admin la reencole.
      expect(cambios.nextAttemptAt).toBeNull();
    });

    it('un ErrorDefinitivoDeEvento fracasa al PRIMER intento, sin gastar el tope', async () => {
      filas = [filaDe({ id: 'sin-arreglo', attempts: 0 })];
      const bus = new DomainEventBus();
      bus.subscribe('prueba.evento', () => {
        throw new ErrorDefinitivoDeEvento('El cliente de esta venta ya no existe');
      });

      const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(salida.fracasados).toBe(1);
      const cambios = updates.find((u) => u.id === 'sin-arreglo')!.cambios;
      expect(cambios.fracasadoEn).toBeInstanceOf(Date);
      expect(filas.find((f) => f.id === 'sin-arreglo')?.attempts).toBe(1);
      expect(cambios.lastError).toBe('El cliente de esta venta ya no existe');
    });

    it('reconoce el error definitivo aunque venga envuelto en la cadena de causas', async () => {
      filas = [filaDe({ id: 'envuelta' })];
      const bus = new DomainEventBus();
      bus.subscribe('prueba.evento', () => {
        throw new Error('no pude aplicar el cobro', {
          cause: new ErrorDefinitivoDeEvento('La cuenta destino fue eliminada'),
        });
      });

      const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(salida.fracasados).toBe(1);
      // El motivo guardado es el de la CAUSA definitiva, que es el que le
      // sirve a la persona que mira la bandeja, no el envoltorio genérico.
      expect(updates[0].cambios.lastError).toBe('La cuenta destino fue eliminada');
    });

    it('al fracasar publica outbox.evento-fracasado con el scope del tenant de la fila', async () => {
      filas = [filaDe({ id: 'fila-fracasada', tenantId: 'tenant-a', eventName: 'cobro.registrado' })];
      const bus = new DomainEventBus();
      bus.subscribe('prueba.evento', () => {
        throw new ErrorDefinitivoDeEvento('sin arreglo');
      });
      const avisos: Array<{ evento: any; tenant: string; usuario: string | null }> = [];
      bus.subscribe('outbox.evento-fracasado', (evento) => {
        avisos.push({ evento, tenant: TenantContext.currentTenantId(), usuario: UsuarioContext.actual() });
      });

      await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(avisos).toHaveLength(1);
      // La referencia del aviso es la FILA del outbox: reencolar y volver a
      // fracasar produce un aviso nuevo rastreable a la misma fila.
      expect(avisos[0].evento.aggregateId).toBe('fila-fracasada');
      expect(avisos[0].evento.eventoOriginal).toBe('cobro.registrado');
      expect(avisos[0].evento.motivo).toBe('sin arreglo');
      expect(avisos[0].tenant).toBe('tenant-a');
      expect(avisos[0].usuario).toBeNull();
    });

    /**
     * R1.6 del repaso fiscal (02-12-2026): el aviso decide qué decir por el
     * `code` del error de negocio, no por el texto. El buzón se lo pasa, aunque
     * venga envuelto en la cadena de causas.
     */
    it('el aviso lleva el código del error de negocio, también desde la cadena de causas', async () => {
      filas = [
        filaDe({ id: 'con-codigo', attempts: MAX_INTENTOS_POR_DEFECTO - 1 }),
        filaDe({ id: 'envuelto', attempts: MAX_INTENTOS_POR_DEFECTO - 1 }),
        filaDe({ id: 'sin-codigo', attempts: MAX_INTENTOS_POR_DEFECTO - 1 }),
      ];
      const deNegocio = (mensaje: string, code: string) => Object.assign(new Error(mensaje), { code });
      const bus = new DomainEventBus();
      let vuelta = 0;
      bus.subscribe('prueba.evento', () => {
        vuelta += 1;
        if (vuelta === 1) throw deNegocio('no tiene folio', 'REFERENCIA_DTE_NO_RESUELTA');
        if (vuelta === 2) throw new Error('no pude emitir', { cause: deNegocio('sin folios', 'SIN_CAF_VIGENTE') });
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      });
      const avisos: Array<{ aggregateId: string; codigo: string | null }> = [];
      bus.subscribe('outbox.evento-fracasado', (evento) => {
        avisos.push(evento as unknown as { aggregateId: string; codigo: string | null });
      });

      await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(avisos.map((a) => [a.aggregateId, a.codigo])).toEqual([
        ['con-codigo', 'REFERENCIA_DTE_NO_RESUELTA'],
        ['envuelto', 'SIN_CAF_VIGENTE'],
        ['sin-codigo', null],
      ]);
    });

    it('un aviso que explota no frena al resto del lote', async () => {
      filas = [
        filaDe({ id: 'f1', attempts: MAX_INTENTOS_POR_DEFECTO - 1 }),
        filaDe({ id: 'f2' }),
      ];
      const bus = new DomainEventBus();
      bus.subscribe('prueba.evento', () => {
        if (filas[0] && TenantContext.currentTenantId() === 'tenant-a' && updates.length === 0) {
          throw new Error('falla la primera');
        }
      });
      // `publish()` traga los errores de handlers; este espía verifica que aun
      // así el fracaso de f1 no impide publicar f2.
      bus.subscribe('outbox.evento-fracasado', () => {
        throw new Error('el handler del aviso explotó');
      });

      const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

      expect(salida.fracasados).toBe(1);
      expect(salida.publicados).toBe(1);
    });
  });

  it('la fila cuyos reclamos anteriores murieron sin catch fracasa SIN volver a despacharse', async () => {
    // El reclamo cobra el intento: attempts > tope significa que las corridas
    // anteriores mataron al proceso con la fila en la mano (el catch nunca
    // corrio). Despacharla de nuevo es repetir el crash: fracasa antes del
    // handler, con aviso, y deja de taponear la cola.
    filas = [filaDe({ id: 'venenosa', attempts: MAX_INTENTOS_POR_DEFECTO, lastError: 'ultimo rastro' })];
    const bus = new DomainEventBus();
    let despachos = 0;
    bus.subscribe('prueba.evento', () => {
      despachos += 1;
      return Promise.resolve();
    });
    const avisos: unknown[] = [];
    bus.subscribe('outbox.evento-fracasado', (evento) => {
      avisos.push(evento);
    });

    const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(despachos).toBe(0);
    expect(salida.fracasados).toBe(1);
    expect(avisos).toHaveLength(1);
    const cambios = updates.find((u) => u.id === 'venenosa')!.cambios;
    expect(cambios.fracasadoEn).toBeInstanceOf(Date);
    expect(cambios.lastError).toBe('ultimo rastro');
  });

  it('marca publicada la fila cuyo evento no tiene ningún suscriptor', async () => {
    // Es el caso de los eventos "de aviso" (stock.ajustado, cuenta.movimiento_
    // aplicado): nadie los escucha, publishStrict recorre una lista vacía.
    filas = [filaDe({ id: 'sin-oyentes' })];
    const bus = new DomainEventBus();

    const salida = await new ProcesarOutboxPendienteUseCase(dataSourceFalso(), bus).execute();

    expect(salida).toEqual({ procesados: 1, publicados: 1, fallidos: 0, fracasados: 0 });
    expect(updates[0].cambios.publishedAt).toBeInstanceOf(Date);
  });
});
