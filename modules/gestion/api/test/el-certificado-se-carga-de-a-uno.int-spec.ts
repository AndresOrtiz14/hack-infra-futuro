/**
 * DOS CARGAS DEL CERTIFICADO A LA VEZ DEJAN UNO, CONTRA POSTGRES DE VERDAD
 * (hallazgo F2.6 del ciclo fiscal, 01-12-2026).
 *
 * Subir el certificado guarda su fila y al final borra "todas menos la mía".
 * Con dos cargas del mismo negocio cruzadas (un doble clic, dos pestañas), las
 * dos guardaban antes de borrar y cada una borraba a la otra: el negocio quedaba
 * sin ningún certificado y sin poder emitir. En memoria eso no se ve, porque el
 * cruce lo hacen dos conexiones distintas contra la misma tabla.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TypeOrmCertificadoRepository } from '@modules/fiscal/infrastructure/persistence/typeorm/typeorm-certificado.repository';
import { CertificadoDigital } from '@modules/fiscal/domain/entities/certificado-digital.entity';
import { CertificadoCargadoAlMismoTiempoException } from '@modules/fiscal/fiscal.exceptions';

const OTRO_NEGOCIO = '00000000-0000-4000-8000-000000000002';

describe('El certificado se carga de a uno (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let certificados: TypeOrmCertificadoRepository;

  const enElNegocio = <T>(accion: () => Promise<T>, negocio = entorno.tenantId): Promise<T> =>
    TenantContext.run(negocio, accion);

  const nuevo = (rut: string) =>
    CertificadoDigital.crear({
      rutContribuyente: Rut.crear(rut),
      serie: rut,
      notValidAfter: new Date('2027-12-31T00:00:00.000Z'),
    });

  const filas = async (negocio = entorno.tenantId) =>
    (
      await dataSource.query<Array<{ id: string }>>('SELECT id FROM certificados_digitales WHERE tenant_id = $1', [
        negocio,
      ])
    ).map((f) => f.id);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    certificados = new TypeOrmCertificadoRepository(dataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['certificados_digitales']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('dos cargas que guardaron antes de borrar dejan una, y la otra lo dice', async () => {
    const a = nuevo('76123456-0');
    const b = nuevo('12345678-5');
    await enElNegocio(() => certificados.guardar(a));
    await enElNegocio(() => certificados.guardar(b));

    const resultados = await Promise.allSettled([
      enElNegocio(() => certificados.descartarLosOtros(a.id.toString())),
      enElNegocio(() => certificados.descartarLosOtros(b.id.toString())),
    ]);

    const quedan = await filas();
    expect(quedan).toHaveLength(1);
    expect([a.id.toString(), b.id.toString()]).toContain(quedan[0]);
    const perdidas = resultados.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(perdidas).toHaveLength(1);
    expect(perdidas[0].reason).toBeInstanceOf(CertificadoCargadoAlMismoTiempoException);
  });

  it('una carga sola sigue botando las anteriores, y solo las de su negocio', async () => {
    const viejo = nuevo('76123456-0');
    const ajeno = nuevo('11111111-1');
    const renovado = nuevo('76123456-0');
    await enElNegocio(() => certificados.guardar(viejo));
    await enElNegocio(() => certificados.guardar(ajeno), OTRO_NEGOCIO);
    await enElNegocio(() => certificados.guardar(renovado));

    await enElNegocio(() => certificados.descartarLosOtros(renovado.id.toString()));

    expect(await filas()).toEqual([renovado.id.toString()]);
    expect(await filas(OTRO_NEGOCIO)).toEqual([ajeno.id.toString()]);
  });
});
