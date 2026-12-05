/**
 * LAS VENTAS NO TOMAN FOLIOS DE UN LOTE DE OTRO RUT (flujos del 02-12-2026).
 *
 * El candado de los folios tomaba el lote más viejo con saldo sin mirar su RUT.
 * Un lote de otro RUT cargado antes de que la carga lo revisara (F1.1) se
 * gastaba en documentos que el SII no acepta, y F2.5 los dejaba frenados al
 * timbrar. Se prueba contra Postgres de verdad, con un lote nuevo (que guarda
 * su RUT) y con uno de antes de la migración (sin RUT en la fila, el archivo
 * cifrado).
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { cifrarComoTexto } from '@shared/infrastructure/crypto/cofre';
import {
  TypeOrmCafRepository,
  asignarFolioDentroDeTransaccion,
  tomarCafVigenteConCandado,
} from '@modules/fiscal/infrastructure/persistence/typeorm/typeorm-caf.repository';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';

const RUT_DEL_EMISOR = '76.192.083-9';
const OTRO_RUT = '10932507-4';
const HOY = new Date('2026-12-02T15:00:00.000Z');

function xmlDe(rut: string, desde: number, hasta: number): string {
  return (
    `<AUTORIZACION><CAF version="1.0"><DA><RE>${rut}</RE><RS>X</RS><TD>39</TD>` +
    `<RNG><D>${desde}</D><H>${hasta}</H></RNG><FA>2026-11-01</FA><IDK>300</IDK></DA></CAF></AUTORIZACION>`
  );
}

function lote(rut: string, desde: number, hasta: number, autorizado: string): Caf {
  return Caf.crear({
    tipoDte: TipoDte.BOLETA,
    ambiente: AmbienteSii.PRODUCCION,
    rango: RangoFolios.crear(desde, hasta),
    archivo: ArchivoCaf.crear({ contenidoXml: xmlDe(rut, desde, hasta) }),
    fechaAutorizacion: new Date(autorizado),
  });
}

describe('Las ventas no toman folios de otro RUT (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let cafs: TypeOrmCafRepository;
  const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.PRODUCCION };

  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> => TenantContext.run(entorno.tenantId, accion);
  const asignar = (rut: string | null) =>
    dataSource.transaction((manager) =>
      asignarFolioDentroDeTransaccion(manager, entorno.tenantId, 'produccion', TipoDte.BOLETA, HOY, rut),
    );
  const loteDeLaCaja = (rut: string | null) =>
    dataSource.transaction((manager) =>
      tomarCafVigenteConCandado(manager, entorno.tenantId, 'produccion', TipoDte.BOLETA, HOY, rut),
    );
  const insertarViejo = (rut: string, desde: number, hasta: number) =>
    dataSource.query(
      `INSERT INTO cafs (id, tenant_id, tipo_dte, ambiente, rango_desde, rango_hasta, archivo_xml, fecha_autorizacion)
       VALUES ($1, $2, 39, 'produccion', $3, $4, $5, $6)`,
      [
        UniqueEntityId.crear().toString(),
        entorno.tenantId,
        desde,
        hasta,
        cifrarComoTexto(xmlDe(rut, desde, hasta)),
        new Date('2026-08-01T00:00:00Z'),
      ],
    );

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

  it('un lote más viejo de otro RUT no se usa: el folio sale del lote del emisor', async () => {
    await enElNegocio(() => cafs.guardarNuevo(lote(OTRO_RUT, 1, 50, '2026-09-01T00:00:00Z')));
    const bueno = lote(RUT_DEL_EMISOR, 101, 150, '2026-11-01T00:00:00Z');
    await enElNegocio(() => cafs.guardarNuevo(bueno));

    const asignacion = await asignar(RUT_DEL_EMISOR);

    expect(asignacion?.caf.id.toString()).toBe(bueno.id.toString());
    expect(asignacion?.folio.valor).toBe(101);
    expect((await loteDeLaCaja(RUT_DEL_EMISOR))?.id.toString()).toBe(bueno.id.toString());
  });

  it('un lote de antes de la migración (sin RUT en la fila) se reconoce abriendo su archivo', async () => {
    await insertarViejo(OTRO_RUT, 1, 50);
    const bueno = lote(RUT_DEL_EMISOR, 101, 150, '2026-11-01T00:00:00Z');
    await enElNegocio(() => cafs.guardarNuevo(bueno));

    expect((await asignar(RUT_DEL_EMISOR))?.folio.valor).toBe(101);

    // El viejo del mismo RUT sí se usa, y primero, por ser el más viejo.
    await insertarViejo(RUT_DEL_EMISOR, 201, 250);
    expect((await asignar('76192083-9'))?.folio.valor).toBe(201);
  });

  it('si solo queda el lote de otro RUT, no hay folio; sin RUT del emisor se elige como antes', async () => {
    await enElNegocio(() => cafs.guardarNuevo(lote(OTRO_RUT, 1, 50, '2026-09-01T00:00:00Z')));

    expect(await asignar(RUT_DEL_EMISOR)).toBeNull();
    expect(await loteDeLaCaja(RUT_DEL_EMISOR)).toBeNull();
    expect((await asignar(null))?.folio.valor).toBe(1);
  });
});
