/**
 * LOS MISMOS FOLIOS NO SE CARGAN EN DOS NEGOCIOS (01-12-2026, hallazgo F1.2 del
 * ciclo fiscal).
 *
 * El SII numera por RUT. Dos negocios de HiGestio con el mismo RUT que cargan
 * el mismo archivo reparten los mismos folios, y el SII rechaza los repetidos.
 * Se prueba contra Postgres de verdad la única consulta del módulo que mira
 * fuera del negocio activo, con un lote nuevo (que guarda su RUT) y con uno de
 * antes de la migración (sin RUT en la fila, el archivo cifrado).
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { cifrarComoTexto } from '@shared/infrastructure/crypto/cofre';
import { TypeOrmCafRepository } from '@modules/fiscal/infrastructure/persistence/typeorm/typeorm-caf.repository';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';

const OTRO_NEGOCIO = '22222222-2222-4222-8222-222222222222';
const RUT = '76.192.083-9';

function xmlDe(rut: string, desde: number, hasta: number): string {
  return (
    `<AUTORIZACION><CAF version="1.0"><DA><RE>${rut}</RE><RS>X</RS><TD>39</TD>` +
    `<RNG><D>${desde}</D><H>${hasta}</H></RNG><FA>2026-11-01</FA><IDK>300</IDK></DA></CAF></AUTORIZACION>`
  );
}

function lote(rut: string, desde: number, hasta: number, ambiente = AmbienteSii.PRODUCCION): Caf {
  return Caf.crear({
    tipoDte: TipoDte.BOLETA,
    ambiente,
    rango: RangoFolios.crear(desde, hasta),
    archivo: ArchivoCaf.crear({ contenidoXml: xmlDe(rut, desde, hasta) }),
    fechaAutorizacion: new Date('2026-11-01T00:00:00.000Z'),
  });
}

describe('Los mismos folios en dos negocios (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let cafs: TypeOrmCafRepository;
  const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.PRODUCCION };
  const enNegocio = <T>(tenant: string, accion: () => Promise<T>): Promise<T> => TenantContext.run(tenant, accion);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    cafs = new TypeOrmCafRepository(dataSource, ambiente);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['cafs', 'outbox_events']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('el lote nuevo guarda el RUT del archivo, sin puntos', async () => {
    const caf = lote(RUT, 1, 50);
    await enNegocio(OTRO_NEGOCIO, () => cafs.guardarNuevo(caf));
    const [fila] = await dataSource.query<Array<{ rut_emisor: string }>>(`SELECT rut_emisor FROM cafs WHERE id = $1`, [
      caf.id.toString(),
    ]);
    expect(fila.rut_emisor).toBe('76192083-9');
  });

  it('otro negocio con el mismo RUT y un rango que se cruza: lo encuentra; otro RUT, otro ambiente o el mismo negocio, no', async () => {
    await enNegocio(OTRO_NEGOCIO, () => cafs.guardarNuevo(lote(RUT, 1, 50)));

    await expect(enNegocio(entorno.tenantId, () => cafs.loteDeOtroNegocio(lote(RUT, 1, 50), RUT))).resolves.toEqual({
      desde: 1,
      hasta: 50,
    });
    await expect(enNegocio(entorno.tenantId, () => cafs.loteDeOtroNegocio(lote(RUT, 41, 90), '76192083-9'))).resolves.toEqual({
      desde: 1,
      hasta: 50,
    });
    await expect(enNegocio(entorno.tenantId, () => cafs.loteDeOtroNegocio(lote(RUT, 51, 90), RUT))).resolves.toBeNull();
    await expect(
      enNegocio(entorno.tenantId, () => cafs.loteDeOtroNegocio(lote('10932507-4', 1, 50), '10932507-4')),
    ).resolves.toBeNull();
    await expect(
      enNegocio(entorno.tenantId, () =>
        cafs.loteDeOtroNegocio(lote(RUT, 1, 50, AmbienteSii.CERTIFICACION), RUT),
      ),
    ).resolves.toBeNull();
    await expect(enNegocio(OTRO_NEGOCIO, () => cafs.loteDeOtroNegocio(lote(RUT, 1, 50), RUT))).resolves.toBeNull();
  });

  it('un lote de antes de la migración (sin RUT en la fila, archivo cifrado) se reconoce abriendo el archivo', async () => {
    const insertarViejo = (tenant: string, rut: string) =>
      dataSource.query(
        `INSERT INTO cafs (id, tenant_id, tipo_dte, ambiente, rango_desde, rango_hasta, archivo_xml, fecha_autorizacion)
         VALUES ($1, $2, 39, 'produccion', 1, 50, $3, $4)`,
        [UniqueEntityId.crear().toString(), tenant, cifrarComoTexto(xmlDe(rut, 1, 50)), new Date('2026-09-01T00:00:00Z')],
      );
    await insertarViejo(OTRO_NEGOCIO, '10932507-4');
    await expect(enNegocio(entorno.tenantId, () => cafs.loteDeOtroNegocio(lote(RUT, 1, 50), RUT))).resolves.toBeNull();
    await insertarViejo('33333333-3333-4333-8333-333333333333', RUT);
    await expect(enNegocio(entorno.tenantId, () => cafs.loteDeOtroNegocio(lote(RUT, 1, 50), RUT))).resolves.toEqual({
      desde: 1,
      hasta: 50,
    });
  });
});
