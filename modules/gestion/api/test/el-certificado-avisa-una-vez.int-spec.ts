/**
 * EL AVISO DE "TU CERTIFICADO VENCE PRONTO" LLEGA UNA VEZ POR PELDAÑO, CONTRA
 * POSTGRES DE VERDAD (hallazgo F2.7 del ciclo fiscal, 01-12-2026).
 *
 * El peldaño ya avisado vivía solo en memoria. La revisión diaria lee los
 * certificados de la base cada vez, así que lo encontraba siempre en blanco y
 * mandaba el mismo aviso todos los días, unos 58 días seguidos. En memoria no se
 * ve: el repositorio de memoria devuelve el mismo objeto y el peldaño "queda".
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEvent } from '@shared/domain/domain-event';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ElCertificadoRecuerdaSuUltimoAviso1788182300000 } from '@shared/infrastructure/nest/migrations/1788182300000-ElCertificadoRecuerdaSuUltimoAviso';
import { TypeOrmCertificadoRepository } from '@modules/fiscal/infrastructure/persistence/typeorm/typeorm-certificado.repository';
import { InMemoryCafRepository } from '@modules/fiscal/infrastructure/persistence/in-memory/in-memory-caf.repository';
import { CertificadoDigital } from '@modules/fiscal/domain/entities/certificado-digital.entity';
import { EvaluarVencimientosUseCase } from '@modules/fiscal/application/caf/evaluar-vencimientos.use-case';

const UN_DIA = 24 * 60 * 60 * 1000;
const HOY = new Date('2026-12-01T12:00:00.000Z');

describe('El aviso de vencimiento del certificado, una vez por peldaño (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let certificados: TypeOrmCertificadoRepository;
  let publicados: DomainEvent[];

  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> => TenantContext.run(entorno.tenantId, accion);

  const revisar = (hoy: Date) =>
    enElNegocio(() =>
      new EvaluarVencimientosUseCase(
        new InMemoryCafRepository(),
        certificados,
        {
          publish: (eventos: DomainEvent[]) => {
            publicados.push(...eventos);
            return Promise.resolve();
          },
        },
        { estaEncendida: () => Promise.resolve(true) },
      ).execute(hoy),
    );

  const nombres = () => publicados.map((e) => e.eventName);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    certificados = new TypeOrmCertificadoRepository(dataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['certificados_digitales']);
    publicados = [];
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('el mismo peldaño no se vuelve a avisar al día siguiente, el que sigue sí', async () => {
    const cert = CertificadoDigital.crear({
      rutContribuyente: Rut.crear('76123456-0'),
      serie: 'A1',
      notValidAfter: new Date(HOY.getTime() + 50 * UN_DIA),
    });
    await enElNegocio(() => certificados.guardar(cert));

    await revisar(HOY); // faltan 50 días: peldaño 60
    await revisar(new Date(HOY.getTime() + UN_DIA)); // 49: sigue en 60
    await revisar(new Date(HOY.getTime() + 2 * UN_DIA)); // 48: sigue en 60
    await revisar(new Date(HOY.getTime() + 25 * UN_DIA)); // 25: peldaño 30

    expect(nombres()).toEqual(['certificado.por_vencer', 'certificado.por_vencer']);
    const [fila] = await dataSource.query<Array<{ ultimo_nivel_notificado: number | null }>>(
      'SELECT ultimo_nivel_notificado FROM certificados_digitales WHERE id = $1',
      [cert.id.toString()],
    );
    expect(fila.ultimo_nivel_notificado).toBe(30);
  });

  it('guardar el aviso no revive un certificado que el dueño cambió mientras tanto', async () => {
    const viejo = CertificadoDigital.crear({
      rutContribuyente: Rut.crear('76123456-0'),
      serie: 'VIEJO',
      notValidAfter: new Date(HOY.getTime() + 20 * UN_DIA),
    });
    await enElNegocio(() => certificados.guardar(viejo));
    const [foto] = await enElNegocio(() => certificados.listar());
    await dataSource.query('DELETE FROM certificados_digitales WHERE id = $1', [viejo.id.toString()]);

    foto.evaluarAlertaVencimiento(HOY);
    await enElNegocio(() => certificados.guardarAlertaVencimiento(foto));

    expect(await enElNegocio(() => certificados.listar())).toEqual([]);
  });

  it('la migración va y vuelve', async () => {
    const migracion = new ElCertificadoRecuerdaSuUltimoAviso1788182300000();
    const conRunner = async (accion: (runner: QueryRunner) => Promise<void>): Promise<void> => {
      const runner = dataSource.createQueryRunner();
      try {
        await accion(runner);
      } finally {
        await runner.release();
      }
    };
    const columnas = async () =>
      (
        await dataSource.query<Array<{ column_name: string }>>(
          `SELECT column_name FROM information_schema.columns WHERE table_name = 'certificados_digitales'`,
        )
      ).map((c) => c.column_name);

    await conRunner((runner) => migracion.down(runner));
    expect(await columnas()).not.toContain('ultimo_nivel_notificado');

    await conRunner((runner) => migracion.up(runner));
    expect(await columnas()).toContain('ultimo_nivel_notificado');
  });
});
