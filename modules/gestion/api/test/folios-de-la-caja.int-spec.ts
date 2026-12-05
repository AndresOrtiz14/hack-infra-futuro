/**
 * LOS FOLIOS DE LA CAJA CONTRA POSTGRES DE VERDAD: lo que en memoria no se
 * puede probar, que el candado separa a la caja del mostrador cuando llegan a
 * la vez por conexiones distintas.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CafRepository } from '@modules/fiscal/domain/repositories/caf.repository';
import {
  FoliosDeLaCajaRepository,
  ReservaDeFoliosDeLaCaja,
  TopesDeFoliosSinUsar,
} from '@modules/fiscal/domain/repositories/folios-de-la-caja.repository';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';

const HOY = new Date();

describe('Los folios de la caja en la base (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let cafs: CafRepository;
  let folios: FoliosDeLaCajaRepository;

  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> =>
    TenantContext.run(entorno.tenantId, accion);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    cafs = app.get(CafRepository);
    folios = app.get(FoliosDeLaCajaRepository);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['cafs', 'fiscal_folios_de_la_caja', 'outbox_events']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function cargarLote(desde: number, hasta: number): Promise<Caf> {
    const caf = Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente: app.get(AmbienteDeEmisionPort).actual(),
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>prueba</AUTORIZACION>' }),
      fechaAutorizacion: new Date(HOY.getTime() - 30 * 24 * 3600 * 1000),
    });
    await enElNegocio(() => cafs.guardar(caf));
    return caf;
  }

  const apartarConTopes = (
    cantidad: number,
    dispositivoId: string,
    topes?: TopesDeFoliosSinUsar,
    clave: string | null = null,
  ) =>
    enElNegocio(() =>
      folios.apartar({
        dispositivoId,
        sucursalId: SUCURSAL_ID_PRUEBA,
        tipoDte: TipoDte.BOLETA,
        cantidad,
        claveIdempotencia: clave,
        hoy: HOY,
        topes,
      }),
    );

  /** Sin topes nunca contesta un tope: el bloque, o `null` si no hay lote. */
  const apartar = (cantidad: number, clave: string | null = null, dispositivoId = randomUUID()) =>
    apartarConTopes(cantidad, dispositivoId, undefined, clave) as Promise<{
      reserva: ReservaDeFoliosDeLaCaja;
      yaExistia: boolean;
    } | null>;

  it('cajas y mostrador a la vez: ningún folio sale dos veces y no queda ninguno saltado', async () => {
    await cargarLote(1, 1000);

    // Cinco cajas pidiendo diez cada una, cruzadas con veinte ventas en línea.
    const pedidos = Array.from({ length: 5 }, () => apartar(10));
    const ventas = Array.from({ length: 20 }, () =>
      enElNegocio(() => cafs.asignarFolioAtomico(TipoDte.BOLETA, HOY)),
    );
    const [bloques, asignados] = await Promise.all([Promise.all(pedidos), Promise.all(ventas)]);

    const deLasCajas = bloques.flatMap((b) => {
      const { desde, hasta } = b!.reserva;
      expect(hasta - desde + 1).toBe(10);
      return Array.from({ length: 10 }, (_, i) => desde + i);
    });
    const enLinea = asignados.map((a) => a!.folio.valor);
    const todos = [...deLasCajas, ...enLinea].sort((a, b) => a - b);
    expect(todos).toEqual(Array.from({ length: 70 }, (_, i) => i + 1));

    const [lote] = await app
      .get(DataSource)
      .query<Array<{ ultimo_folio_asignado: number }>>(`SELECT ultimo_folio_asignado FROM cafs`);
    expect(lote.ultimo_folio_asignado).toBe(70);
  });

  it('el mismo pedido repetido a la vez aparta UN solo bloque', async () => {
    await cargarLote(1, 1000);
    const caja = randomUUID();

    const [uno, otro] = await Promise.all([
      apartar(5, 'pedido-1', caja),
      apartar(5, 'pedido-1', caja),
    ]);

    expect(uno!.reserva.reservaId).toBe(otro!.reserva.reservaId);
    expect([uno!.yaExistia, otro!.yaExistia].sort()).toEqual([false, true]);
    const [{ cuantos }] = await app
      .get(DataSource)
      .query<Array<{ cuantos: number }>>(
        `SELECT COUNT(*)::int AS cuantos FROM fiscal_folios_de_la_caja`,
      );
    expect(cuantos).toBe(5);
  });

  /**
   * EL TOPE BAJO EL CANDADO (hallazgo F1.4 del ciclo fiscal del 01-12): los
   * pedidos que llegan a la vez se ordenan en el candado del lote y el que
   * entra segundo ya cuenta lo que se llevó el primero.
   */
  it('cinco pedidos a la vez de la misma caja no pasan juntos el tope de la caja', async () => {
    await cargarLote(1, 1000);
    const caja = randomUUID();
    const topes = { porCaja: 60, porNegocio: 300 };

    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => apartarConTopes(30, caja, topes)),
    );

    const apartados = resultados
      .filter((r) => r !== null && 'reserva' in r)
      .reduce((s, r) => s + (r.reserva.hasta - r.reserva.desde + 1), 0);
    expect(apartados).toBe(60);
    expect(resultados.filter((r) => r !== null && 'tope' in r)).toHaveLength(3);
  });

  it('veinticinco pedidos de 200 con cajas inventadas no se llevan el lote: el negocio queda en su tope', async () => {
    const caf = await cargarLote(1, 5000);
    const topes = { porCaja: 60, porNegocio: 300 };

    await Promise.all(Array.from({ length: 25 }, () => apartarConTopes(200, randomUUID(), topes)));

    const [{ sin_usar }] = await app
      .get(DataSource)
      .query<Array<{ sin_usar: number }>>(
        `SELECT COUNT(*)::int AS sin_usar FROM fiscal_folios_de_la_caja WHERE venta_id IS NULL`,
      );
    expect(sin_usar).toBe(300);
    const [lote] = await app
      .get(DataSource)
      .query<Array<{ ultimo_folio_asignado: number }>>(
        `SELECT ultimo_folio_asignado FROM cafs WHERE id = $1`,
        [caf.id.toString()],
      );
    expect(lote.ultimo_folio_asignado).toBe(300);
  });

  it('un bloque no se arma con dos lotes: si el viejo no alcanza, entrega lo que le queda', async () => {
    await cargarLote(1, 3);
    await cargarLote(1001, 2000);

    const resultado = await apartar(5);

    expect(resultado!.reserva).toMatchObject({ desde: 1, hasta: 3 });
  });

  it('la base no deja el mismo folio en dos bloques, ni dos folios de la caja en una venta', async () => {
    const caf = await cargarLote(1, 1000);
    const insertar = (folio: number, ventaId: string | null) =>
      app.get(DataSource).query(
        `INSERT INTO fiscal_folios_de_la_caja
           (id, tenant_id, reserva_id, sucursal_id, dispositivo_id, tipo_dte, ambiente, caf_id, folio, creada_en, venta_id)
         VALUES (gen_random_uuid(), $1, gen_random_uuid(), $2, gen_random_uuid(), 39, 'certificacion', $3, $4, now(), $5)`,
        [entorno.tenantId, SUCURSAL_ID_PRUEBA, caf.id.toString(), folio, ventaId],
      );
    const venta = randomUUID();
    await insertar(7, venta);

    await expect(insertar(7, null)).rejects.toThrow(/UQ_folio_de_la_caja_una_vez/);
    await expect(insertar(8, venta)).rejects.toThrow(/UQ_venta_con_un_folio_de_la_caja/);
  });
});
