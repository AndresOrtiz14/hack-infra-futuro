/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS CONTRA POSTGRES DE VERDAD.
 *
 * Lo que en memoria no se puede probar: que el candado aguanta procesos que
 * llegan a la vez por conexiones distintas, que los dos caminos de escritura
 * (lo que elige el dueño y lo que pasó en la vuelta) no se pisan, y que la
 * migración va y vuelve.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEvent } from '@shared/domain/domain-event';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ElPedidoAutomaticoDeFolios1785730000000 } from '@shared/infrastructure/nest/migrations/1785730000000-ElPedidoAutomaticoDeFolios';
import { TypeOrmPedidoAutomaticoDeFoliosRepository } from '@modules/fiscal/infrastructure/persistence/typeorm/typeorm-pedido-automatico-de-folios.repository';
import { FiscalTenantsPendientesQuery } from '@modules/fiscal/infrastructure/persistence/typeorm/fiscal-tenants-pendientes.query';
import { PedidoAutomaticoDeFolios } from '@modules/fiscal/domain/entities/pedido-automatico-de-folios.entity';
import { RevisarPedidosAutomaticosUseCase } from '@modules/fiscal/application/caf/revisar-pedidos-automaticos.use-case';
import { SolicitarCafUseCase } from '@modules/fiscal/application/caf/solicitar-caf.use-case';
import { InMemoryCafRepository } from '@modules/fiscal/infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryCertificadoRepository } from '@modules/fiscal/infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { CertificadoDigital } from '@modules/fiscal/domain/entities/certificado-digital.entity';
import { CafSolicitado, ProveedorFoliosPort } from '@modules/fiscal/domain/ports/proveedor-folios.port';
import { ConsumoDeFoliosPort } from '@modules/fiscal/domain/ports/consumo-de-folios.port';
import { EmisionDelNegocioPort } from '@modules/fiscal/domain/ports/emision-del-negocio.port';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { FoliosRechazadosPorElSiiException } from '@modules/fiscal/fiscal.exceptions';

const AHORA = new Date('2026-10-11T15:40:00.000Z');
const OTRO_NEGOCIO = '00000000-0000-4000-8000-000000000002';

/** Un SII que tarda en contestar, para que las vueltas se crucen de verdad. Nunca el de verdad. */
class SiiLento extends ProveedorFoliosPort {
  pedidos = 0;
  async solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado> {
    this.pedidos += 1;
    await new Promise((resolver) => setTimeout(resolver, 150));
    return {
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(1, cantidad),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date('2026-10-11T00:00:00.000Z'),
    };
  }
}

/** Un SII que dice que no, como a quien le falta la verificación de actividades. */
class SiiQueRechaza extends ProveedorFoliosPort {
  pedidos = 0;
  solicitarCaf(): Promise<CafSolicitado> {
    this.pedidos += 1;
    return Promise.reject(new FoliosRechazadosPorElSiiException('Contribuyente no registra Verificación de Actividades'));
  }
}

class SinConsumo extends ConsumoDeFoliosPort {
  foliosUsadosDesde(): Promise<Map<number, number>> {
    return Promise.resolve(new Map<number, number>());
  }
}

class EmisionEncendida extends EmisionDelNegocioPort {
  estaEncendida(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

describe('El pedido automático de folios en la base (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let pedidos: TypeOrmPedidoAutomaticoDeFoliosRepository;

  const enElNegocio = <T>(accion: () => Promise<T>, negocio = entorno.tenantId): Promise<T> =>
    TenantContext.run(negocio, accion);

  async function configurar(cantidad = 300, cadaDias = 7, negocio = entorno.tenantId, activo = true, cuando = AHORA) {
    const pedido = PedidoAutomaticoDeFolios.nuevo(39);
    pedido.configurar({ activo, cantidad, cadaDias }, cuando);
    await enElNegocio(() => pedidos.guardarConfiguracion(pedido), negocio);
  }

  const fila = async () => {
    const [unaFila] = await dataSource.query<Array<Record<string, unknown>>>(
      `SELECT * FROM fiscal_pedido_automatico_folios WHERE tenant_id = $1 AND tipo_dte = 39`,
      [entorno.tenantId],
    );
    return unaFila;
  };

  /**
   * La fila como la deja un insert escrito a mano: `actualizado_en` con `now()`,
   * que además es el valor por defecto de la columna. Trae microsegundos, que
   * un `Date` no guarda.
   */
  const insertarAMano = () =>
    dataSource.query(
      `INSERT INTO fiscal_pedido_automatico_folios
         (tenant_id, tipo_dte, activo, cantidad, cada_dias, proxima_revision, actualizado_en)
       VALUES ($1, 39, true, 200, 7, $2, now())`,
      [entorno.tenantId, AHORA],
    );

  /** Una vuelta del proceso contra esta base, con el SII y los CAF que diga el test. */
  async function unaVuelta(sii: ProveedorFoliosPort, cafs: InMemoryCafRepository, ahora: Date) {
    const certificados = new InMemoryCertificadoRepository();
    await enElNegocio(() =>
      certificados.guardar(
        CertificadoDigital.crear({
          rutContribuyente: Rut.crear('76192083-9'),
          serie: '01',
          notValidAfter: new Date('2027-10-01T00:00:00.000Z'),
        }),
      ),
    );
    const caso = new RevisarPedidosAutomaticosUseCase(
      new TypeOrmPedidoAutomaticoDeFoliosRepository(dataSource),
      cafs,
      new SinConsumo(),
      new EmisionEncendida(),
      certificados,
      new SolicitarCafUseCase(sii, cafs),
      { publish: () => Promise.resolve() },
    );
    return enElNegocio(() => caso.execute(ahora));
  }

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    pedidos = new TypeOrmPedidoAutomaticoDeFoliosRepository(dataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['fiscal_pedido_automatico_folios', 'outbox_events']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('guarda y lee lo que eligió el dueño, solo en su negocio', async () => {
    await configurar(300, 15);

    const leido = await enElNegocio(() => pedidos.buscar(39));

    expect(leido).toMatchObject({ tipoDte: 39, activo: true, cantidad: 300, cadaDias: 15, proximaRevision: AHORA });
    expect(await enElNegocio(() => pedidos.listar(), OTRO_NEGOCIO)).toEqual([]);
    expect(await enElNegocio(() => pedidos.buscar(39), OTRO_NEGOCIO)).toBeNull();
  });

  it('EL CANDADO: de cinco que reclaman a la vez, gana uno', async () => {
    await configurar();

    const ganadas = await Promise.all(
      Array.from({ length: 5 }, () => enElNegocio(() => pedidos.reclamar(39, AHORA))),
    );

    expect(ganadas.filter(Boolean)).toHaveLength(1);
  });

  it('uno abandonado hace más de 15 minutos se puede reclamar; uno reciente no; soltado, sí', async () => {
    await configurar();
    const minutos = (n: number) => new Date(AHORA.getTime() + n * 60 * 1000);

    expect(await enElNegocio(() => pedidos.reclamar(39, AHORA))).toBe(true);
    expect(await enElNegocio(() => pedidos.reclamar(39, minutos(14)))).toBe(false);
    expect(await enElNegocio(() => pedidos.reclamar(39, minutos(16)))).toBe(true);

    await enElNegocio(() => pedidos.soltar(39));

    expect(await enElNegocio(() => pedidos.reclamar(39, minutos(17)))).toBe(true);
  });

  it('no se reclama lo que no existe ni lo de otro negocio', async () => {
    await configurar(300, 7, OTRO_NEGOCIO);

    expect(await enElNegocio(() => pedidos.reclamar(39, AHORA))).toBe(false);
  });

  it('registrar la vuelta guarda el intento, los fallos y la revisión, suelta el candado y encola el aviso', async () => {
    await configurar(300, 7);
    expect(await enElNegocio(() => pedidos.reclamar(39, AHORA))).toBe(true);
    const enCurso = (await enElNegocio(() => pedidos.buscar(39)))!;

    enCurso.registrarFallo('rechazado', 'Contribuyente no registra Verificación de Actividades', AHORA);
    await enElNegocio(() => pedidos.registrarVuelta(enCurso));

    expect(await fila()).toMatchObject({
      activo: true,
      ultimo_resultado: 'rechazado',
      ultimo_mensaje: 'Contribuyente no registra Verificación de Actividades',
      fallos_seguidos: 1,
      pidiendo_desde: null,
    });
    const encolados = await dataSource.query<Array<{ event_name: string; tenant_id: string }>>(
      `SELECT event_name, tenant_id FROM outbox_events`,
    );
    expect(encolados).toEqual([{ event_name: 'folios.pedido_automatico_fallo', tenant_id: entorno.tenantId }]);
  });

  it('SI EL DUEÑO GUARDÓ MIENTRAS LA VUELTA PEDÍA, lo de él manda: sus fallos en cero y su revisión no se pisan', async () => {
    await configurar(300, 7);
    await enElNegocio(() => pedidos.reclamar(39, AHORA));
    const enCurso = (await enElNegocio(() => pedidos.buscar(39)))!;
    enCurso.registrarFallo('rechazado', 'uno', AHORA);
    enCurso.registrarFallo('rechazado', 'dos', AHORA);
    enCurso.registrarFallo('rechazado', 'tres', AHORA);
    // Mientras se pedía, el dueño apagó el pedido y lo volvió a guardar.
    const guardo = new Date(AHORA.getTime() + 5_123);
    await configurar(300, 7, entorno.tenantId, false, guardo);

    await enElNegocio(() => pedidos.registrarVuelta(enCurso));

    expect(await fila()).toMatchObject({
      activo: false,
      fallos_seguidos: 0,
      proxima_revision: null,
      actualizado_en: guardo,
      ultimo_resultado: 'rechazado',
      ultimo_mensaje: 'tres',
      pidiendo_desde: null,
    });
  });

  it('guardar la configuración no borra el último intento ni suelta un candado tomado', async () => {
    await configurar();
    await enElNegocio(() => pedidos.reclamar(39, AHORA));
    const pedido = (await enElNegocio(() => pedidos.buscar(39)))!;
    pedido.registrarPedido({ desde: 1201, hasta: 1500 }, AHORA);
    await enElNegocio(() => pedidos.registrarVuelta(pedido));
    await enElNegocio(() => pedidos.reclamar(39, AHORA));

    await configurar(500, 30);

    expect(await enElNegocio(() => pedidos.buscar(39))).toMatchObject({
      cantidad: 500,
      cadaDias: 30,
      ultimoIntento: { resultado: 'pedido', desde: 1201, hasta: 1500, mensaje: null },
    });
    expect((await fila()).pidiendo_desde).not.toBeNull();
  });

  it('DOS VUELTAS A LA VEZ, CADA UNA POR SU CONEXIÓN, LE PIDEN AL SII UNA SOLA VEZ', async () => {
    await configurar();
    const sii = new SiiLento();
    const certificados = new InMemoryCertificadoRepository();
    await enElNegocio(() =>
      certificados.guardar(
        CertificadoDigital.crear({
          rutContribuyente: Rut.crear('76192083-9'),
          serie: '01',
          notValidAfter: new Date('2027-10-01T00:00:00.000Z'),
        }),
      ),
    );
    const publicados: DomainEvent[] = [];
    const vuelta = () => {
      const cafs = new InMemoryCafRepository();
      return new RevisarPedidosAutomaticosUseCase(
        new TypeOrmPedidoAutomaticoDeFoliosRepository(dataSource),
        cafs,
        new SinConsumo(),
        new EmisionEncendida(),
        certificados,
        new SolicitarCafUseCase(sii, cafs),
        {
          publish: (eventos) => {
            publicados.push(...eventos);
            return Promise.resolve();
          },
        },
      );
    };

    await Promise.all([enElNegocio(() => vuelta().execute(AHORA)), enElNegocio(() => vuelta().execute(AHORA))]);
    // Y otra más tarde el mismo día: ya no toca.
    await enElNegocio(() => vuelta().execute(new Date(AHORA.getTime() + 60 * 60 * 1000)));

    expect(sii.pedidos).toBe(1);
    expect(publicados.map((evento) => evento.eventName)).toEqual(['folios.pedidos_solos']);
    expect(await fila()).toMatchObject({ ultimo_resultado: 'pedido', pidiendo_desde: null });
  });

  it('UNA FILA ESCRITA CON now(): la vuelta que pospone deja guardada la revisión siguiente', async () => {
    await insertarAMano();
    const cafs = new InMemoryCafRepository();
    await enElNegocio(() =>
      cafs.guardar(
        Caf.crear({
          tipoDte: TipoDte.BOLETA,
          ambiente: AmbienteSii.CERTIFICACION,
          rango: RangoFolios.crear(1, 500),
          archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
          fechaAutorizacion: new Date('2026-10-01T00:00:00.000Z'),
        }),
      ),
    );

    const vuelta = await unaVuelta(new SiiQueRechaza(), cafs, AHORA);

    expect(vuelta).toEqual([{ tipoDte: 39, resultado: 'pospuesto', detalle: null }]);
    expect((await fila()).proxima_revision).toEqual(new Date('2026-10-18T15:40:00.000Z'));
  });

  it('UNA FILA ESCRITA CON now(): los fallos quedan guardados y al tercero deja de pedir', async () => {
    await insertarAMano();
    const sii = new SiiQueRechaza();
    const dia = (n: number) => new Date(AHORA.getTime() + n * 24 * 60 * 60 * 1000);

    await unaVuelta(sii, new InMemoryCafRepository(), dia(0));
    expect((await fila()).fallos_seguidos).toBe(1);

    for (const n of [1, 2, 3]) {
      await unaVuelta(sii, new InMemoryCafRepository(), dia(n));
    }

    expect(sii.pedidos).toBe(3);
    expect(await fila()).toMatchObject({ fallos_seguidos: 3, ultimo_resultado: 'rechazado' });
  });

  it('el proceso solo visita los negocios con algún pedido activo y no detenido', async () => {
    await configurar(300, 7, entorno.tenantId);
    await configurar(300, 7, OTRO_NEGOCIO, false);
    const tenants = new FiscalTenantsPendientesQuery(dataSource);

    expect(await tenants.conPedidoAutomaticoActivo()).toEqual([entorno.tenantId]);

    await dataSource.query(`UPDATE fiscal_pedido_automatico_folios SET fallos_seguidos = 3 WHERE tenant_id = $1`, [
      entorno.tenantId,
    ]);

    expect(await tenants.conPedidoAutomaticoActivo()).toEqual([]);
  });

  it('la base rechaza una cantidad o una frecuencia que el dominio no permite', async () => {
    const insertar = (cantidad: number, cadaDias: number) =>
      dataSource.query(
        `INSERT INTO fiscal_pedido_automatico_folios (tenant_id, tipo_dte, cantidad, cada_dias) VALUES ($1, 39, $2, $3)`,
        [entorno.tenantId, cantidad, cadaDias],
      );

    await expect(insertar(5001, 7)).rejects.toThrow(/CHK_fiscal_pedido_automatico_folios_cantidad/);
    await expect(insertar(300, 3)).rejects.toThrow(/CHK_fiscal_pedido_automatico_folios_cada_dias/);
  });

  it('la migración va y vuelve', async () => {
    const migracion = new ElPedidoAutomaticoDeFolios1785730000000();
    const conRunner = async (accion: (runner: QueryRunner) => Promise<void>): Promise<void> => {
      const runner = dataSource.createQueryRunner();
      try {
        await accion(runner);
      } finally {
        await runner.release();
      }
    };
    const existe = async () =>
      (await dataSource.query<Array<{ existe: string | null }>>(`SELECT to_regclass('fiscal_pedido_automatico_folios') AS existe`))[0]
        .existe !== null;

    await conRunner((runner) => migracion.down(runner));
    expect(await existe()).toBe(false);

    await conRunner((runner) => migracion.up(runner));
    expect(await existe()).toBe(true);
    await configurar();
    expect(await enElNegocio(() => pedidos.buscar(39))).not.toBeNull();
  });
});
