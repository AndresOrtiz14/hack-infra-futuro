/**
 * LOS FOLIOS ANULADOS SE SEPARAN POR AMBIENTE (hallazgo F1.7 del ciclo fiscal
 * del 01-12), contra Postgres de verdad.
 *
 * Los folios de certificación y los de producción son numeraciones distintas.
 * Con el único por (negocio, tipo, folio), el 5 anulado en pruebas hacía que
 * el 5 de producción no se pudiera anotar: la anulación de una caja lo saltaba
 * en silencio y el resumen diario de producción no lo declaraba.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AmbienteDeEmisionPort } from '@modules/fiscal/domain/ports/ambiente-de-emision.port';
import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
import { FolioAnuladoRepository } from '@modules/fiscal/domain/repositories/folio-anulado.repository';
import { FoliosDeLaCajaRepository } from '@modules/fiscal/domain/repositories/folios-de-la-caja.repository';
import { LosFoliosAnuladosSabenSuAmbiente1788171200000 } from '@shared/infrastructure/nest/migrations/1788171200000-LosFoliosAnuladosSabenSuAmbiente';

const DIA = '2026-12-01';
const AHORA = new Date('2026-12-01T15:00:00.000Z');

describe('Los folios anulados, por ambiente (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let db: DataSource;
  let anulados: FolioAnuladoRepository;
  let ambiente: AmbienteDeEmisionPort;

  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> =>
    TenantContext.run(entorno.tenantId, accion);
  const en = (cual: AmbienteSii) => jest.spyOn(ambiente, 'actual').mockReturnValue(cual);
  const anular = (folio: number) =>
    enElNegocio(() =>
      anulados.registrarUnaVez({ tipoDte: 39, folio, dia: DIA, motivo: 'prueba', anuladoEn: AHORA }),
    );

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    db = app.get(DataSource);
    anulados = app.get(FolioAnuladoRepository);
    ambiente = app.get(AmbienteDeEmisionPort);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['fiscal_folios_anulados', 'fiscal_folios_de_la_caja', 'cafs']);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('el mismo folio se anota en pruebas y en producción, y cada resumen diario ve solo el suyo', async () => {
    en(AmbienteSii.CERTIFICACION);
    expect(await anular(5)).toBe(true);

    en(AmbienteSii.PRODUCCION);
    expect(await anular(5)).toBe(true);
    // El reintento del mismo evento sigue sin duplicar.
    expect(await anular(5)).toBe(false);

    expect(await enElNegocio(() => anulados.delDiaChileno(DIA))).toHaveLength(1);
    const filas = await db.query<Array<{ ambiente: string }>>(
      `SELECT ambiente FROM fiscal_folios_anulados WHERE folio = 5 ORDER BY ambiente`,
    );
    expect(filas.map((f) => f.ambiente)).toEqual(['certificacion', 'produccion']);
  });

  it('anular la caja perdida en producción inscribe el folio aunque el mismo número esté anulado en pruebas', async () => {
    en(AmbienteSii.CERTIFICACION);
    await anular(7);

    en(AmbienteSii.PRODUCCION);
    const caja = randomUUID();
    await db.query(
      `INSERT INTO fiscal_folios_de_la_caja
         (id, tenant_id, reserva_id, sucursal_id, dispositivo_id, tipo_dte, ambiente, caf_id, folio, creada_en)
       VALUES ($1, $2, $3, $4, $5, 39, 'produccion', $6, 7, $7)`,
      [randomUUID(), entorno.tenantId, randomUUID(), SUCURSAL_ID_PRUEBA, caja, randomUUID(), AHORA],
    );

    const anuladosDeLaCaja = await enElNegocio(() =>
      app.get(FoliosDeLaCajaRepository).anularLosSinUsar({
        dispositivoId: caja,
        motivo: 'caja perdida',
        dia: DIA,
        anuladoEn: AHORA,
      }),
    );

    expect(anuladosDeLaCaja).toEqual([{ tipoDte: 39, folio: 7 }]);
    expect(await enElNegocio(() => anulados.delDiaChileno(DIA))).toEqual([
      expect.objectContaining({ folio: 7, motivo: 'caja perdida' }),
    ]);
  });

  /**
   * LA MIGRACIÓN, hacia atrás y hacia adelante, con filas de antes: cada una
   * queda con el ambiente que dicen su documento, su caja o su lote, y si nada
   * lo dice, sin ambiente (R1.8 del repaso fiscal, 02-12-2026).
   */
  it('la migración les pone ambiente a las filas que ya estaban, y se puede deshacer', async () => {
    const migracion = new LosFoliosAnuladosSabenSuAmbiente1788171200000();
    const runner = db.createQueryRunner();
    const tenant = entorno.tenantId;
    try {
      await migracion.down(runner);

      // 1. Con documento de producción.
      const dte = randomUUID();
      await db.query(
        `INSERT INTO documentos_tributarios (id, tenant_id, tipo_dte, documento_origen_id, estado, datos_origen, folio, ambiente)
         VALUES ($1, $2, 39, $3, 'rechazado', '{}'::jsonb, 11, 'produccion')`,
        [dte, tenant, randomUUID()],
      );
      // 2. De una caja de producción, sin documento.
      await db.query(
        `INSERT INTO fiscal_folios_de_la_caja
           (id, tenant_id, reserva_id, sucursal_id, dispositivo_id, tipo_dte, ambiente, caf_id, folio, creada_en, anulado_en)
         VALUES ($1, $2, $3, $4, $5, 39, 'produccion', $6, 12, $7, $7)`,
        [randomUUID(), tenant, randomUUID(), SUCURSAL_ID_PRUEBA, randomUUID(), randomUUID(), AHORA],
      );
      // 3. Del rango de un lote de producción.
      await db.query(
        `INSERT INTO cafs (id, tenant_id, tipo_dte, rango_desde, rango_hasta, archivo_xml, fecha_autorizacion, ambiente)
         VALUES ($1, $2, 39, 100, 200, '<AUTORIZACION/>', $3, 'produccion')`,
        [randomUUID(), tenant, AHORA],
      );
      const viejo = (folio: number, dteId: string | null) =>
        db.query(
          `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en)
           VALUES ($1, $2, 39, $3, $4, 'de antes', $5, $6)`,
          [randomUUID(), tenant, folio, DIA, dteId, AHORA],
        );
      await viejo(11, dte);
      await viejo(12, null);
      await viejo(150, null);
      // 4. Nada lo dice.
      await viejo(999, null);

      await migracion.up(runner);

      const filas = await db.query<Array<{ folio: number; ambiente: string }>>(
        `SELECT folio, ambiente FROM fiscal_folios_anulados ORDER BY folio`,
      );
      expect(filas).toEqual([
        { folio: 11, ambiente: 'produccion' },
        { folio: 12, ambiente: 'produccion' },
        { folio: 150, ambiente: 'produccion' },
        // R1.8: lo que nada dice queda sin ambiente, no supuesto de pruebas.
        { folio: 999, ambiente: null },
      ]);

      // El sin ambiente entra en el resumen diario de los dos ambientes.
      for (const cual of [AmbienteSii.CERTIFICACION, AmbienteSii.PRODUCCION]) {
        en(cual);
        const delDia = await enElNegocio(() => anulados.delDiaChileno(DIA));
        expect(delDia.map((a) => a.folio)).toContain(999);
      }
      // Y no choca con el único: el mismo número se anota igual en producción.
      en(AmbienteSii.PRODUCCION);
      expect(await anular(999)).toBe(true);
      // Pero el resumen diario lo declara UNA vez, el de producción (hallazgo
      // R2.9 del ciclo fiscal, 02-12-2026): antes salían las dos filas.
      const conLosDos = await enElNegocio(() => anulados.delDiaChileno(DIA));
      expect(conLosDos.filter((a) => a.folio === 999)).toEqual([
        expect.objectContaining({ tipoDte: 39, folio: 999, motivo: 'prueba', dia: DIA }),
      ]);
      // El servidor de antes inserta sin la columna: queda sin ambiente, no de pruebas.
      await viejo(1000, null);
      const [nuevaDelViejo] = await db.query<Array<{ ambiente: string | null }>>(
        `SELECT ambiente FROM fiscal_folios_anulados WHERE folio = 1000`,
      );
      expect(nuevaDelViejo.ambiente).toBeNull();
      await db.query(
        `DELETE FROM fiscal_folios_anulados WHERE tenant_id = $1 AND ((folio = 999 AND ambiente = 'produccion') OR folio = 1000)`,
        [tenant],
      );

      // Con el mismo número en los dos ambientes, volver atrás se niega sin borrar nada.
      en(AmbienteSii.CERTIFICACION);
      await anular(11);
      await expect(migracion.down(runner)).rejects.toThrow(/hay folios anulados en los dos ambientes/);
      const [{ cuantos }] = await db.query<Array<{ cuantos: number }>>(
        `SELECT COUNT(*)::int AS cuantos FROM fiscal_folios_anulados`,
      );
      expect(cuantos).toBe(5);
    } finally {
      // Si algo falló a la mitad, la base de pruebas no queda sin la migración.
      const [columna] = await db.query<unknown[]>(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'fiscal_folios_anulados' AND column_name = 'ambiente'`,
      );
      if (columna === undefined) await migracion.up(runner);
      await runner.release();
      await db.query(`DELETE FROM documentos_tributarios WHERE tenant_id = $1`, [tenant]);
    }
  });
});
