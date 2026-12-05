/**
 * Pruebas 13 y 14 del informe de concurrencia (sección 6) más la red P7 de la
 * sección 3.3: los folios y los correlativos, contra Postgres real.
 *
 * - P7 (migración 1785425000000): la base sabe que un folio se usa UNA vez.
 *   Se prueba con SQL crudo, salteándose los casos de uso a propósito — igual
 *   que el test del índice de origen en `fiscal.e2e-spec.ts` — porque la
 *   gracia del índice es atrapar al camino que NO pasa por las guardas.
 * - Prueba 13: subir dos veces el mismo archivo CAF deja UN solo lote y el
 *   segundo intento devuelve el que ya estaba (no otro con el contador en 0).
 * - Prueba 14: evaluar vencimientos corriendo mientras se asignan folios no
 *   rebobina el contador de ningún CAF.
 *
 * Estilo `test/utils/app-de-pruebas.ts`: app Nest real, base propia.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from '../utils/app-de-pruebas';

// La prueba 14 necesita disparar asignaciones de folio EN PARALELO sobre el
// MISMO CAF mientras corre el proceso de vencimientos — no hay endpoint HTTP
// que aísle esa sección crítica (cada venta pasa por su propia transacción
// entera), así que se usa acceso directo al repositorio real, igual que la
// invariante de folio atómico de `fiscal.e2e-spec.ts`.
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CafRepository } from '@modules/fiscal/domain/repositories/caf.repository';
import { Caf } from '@modules/fiscal/domain/entities/caf.entity';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '@modules/fiscal/domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '@modules/fiscal/domain/value-objects/archivo-caf.vo';
import { AmbienteSii } from '@modules/fiscal/domain/value-objects/ambiente-sii.vo';
import { EvaluarVencimientosUseCase } from '@modules/fiscal/application/caf/evaluar-vencimientos.use-case';

describe('Concurrencia D (pruebas 13 y 14 + red P7): folios y correlativos', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // ---------------------------------------------------------------------
  // P7: la base rechaza el folio y el correlativo repetidos (SQL crudo).
  // ---------------------------------------------------------------------

  describe('la base no acepta dos filas con el mismo folio o correlativo (índices de 1785425000000)', () => {
    // El ambiente va SIEMPRE, igual que en la app: el único es
    // (tenant, tipo, folio, ambiente) porque la numeración de certificación y
    // la de producción son independientes, y `timbrarYGuardarAtomico` lo
    // estampa en la misma transacción que el folio. Una fila sin ambiente
    // (las anteriores a la columna) queda fuera del único a propósito: para
    // Postgres NULL es distinto de NULL — está documentado en la entidad ORM.
    const insertarDteConFolio = (tenantId: string, folio: number, ambiente = 'certificacion') =>
      app.get(DataSource).query(
        `INSERT INTO documentos_tributarios
           (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen)
         VALUES ($1, $2, 39, $3, 'timbrado', $4, $5, '{}'::jsonb)`,
        [randomUUID(), tenantId, randomUUID(), folio, ambiente],
      );

    it('el mismo folio del mismo tipo no entra dos veces en el mismo tenant', async () => {
      await insertarDteConFolio(entorno.tenantId, 7);

      await expect(insertarDteConFolio(entorno.tenantId, 7)).rejects.toThrow(
        /duplicate key|UQ_dte_un_folio_una_vez/i,
      );
    });

    it('pero el mismo folio en otro tenant sí entra (el índice no rompe el aislamiento)', async () => {
      // El otro negocio es un uuid, no una cadena cualquiera: desde que
      // `tenant_id` es `uuid` la columna exige la forma, que es justamente lo
      // que se buscaba al unificar el tipo.
      const otroNegocio = randomUUID();
      await insertarDteConFolio(entorno.tenantId, 7);

      await expect(insertarDteConFolio(otroNegocio, 7)).resolves.toBeDefined();
    });

    it('el mismo folio en el OTRO ambiente sí entra: son numeraciones distintas', async () => {
      await insertarDteConFolio(entorno.tenantId, 7, 'certificacion');

      await expect(insertarDteConFolio(entorno.tenantId, 7, 'produccion')).resolves.toBeDefined();
    });

    const insertarComprobante = (tenantId: string, correlativo: number | null) =>
      app.get(DataSource).query(
        `INSERT INTO comprobantes_venta
           (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, forma_pago, estado, correlativo)
         VALUES ($1, $2, '00000000-0000-4000-8000-0000000000b1', 'boleta', $3, NOW(), 'contado', $4, $5)`,
        [randomUUID(), tenantId, randomUUID(), correlativo === null ? 'borrador' : 'emitida', correlativo],
      );

    it('el mismo correlativo de boleta no entra dos veces; dos borradores sin numero conviven', async () => {
      await insertarComprobante(entorno.tenantId, 1);

      await expect(insertarComprobante(entorno.tenantId, 1)).rejects.toThrow(
        /duplicate key|UQ_comprobantes_venta_correlativo/i,
      );
      // El índice es parcial: los borradores (correlativo null) no chocan.
      await expect(insertarComprobante(entorno.tenantId, null)).resolves.toBeDefined();
      await expect(insertarComprobante(entorno.tenantId, null)).resolves.toBeDefined();
    });
  });

  // ---------------------------------------------------------------------
  // Prueba 13: el mismo archivo CAF subido dos veces deja UN solo lote.
  // ---------------------------------------------------------------------

  describe('prueba 13: subir dos veces el mismo CAF deja un solo lote', () => {
    // La forma real del archivo del SII (mismo fixture que fiscal.e2e-spec).
    // Autorizado hace un mes: desde el 24-10-2026 un archivo vencido no se carga.
    // Del RUT del emisor simulado (`EmisorFijoAdapter`): desde el 01-12-2026 el
    // RUT del archivo se compara con el del emisor, el que va en la boleta.
    const AUTORIZADO = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const XML_CAF =
      '<AUTORIZACION><CAF version="1.0"><DA><RE>76123456-7</RE><RS>Emisor</RS><TD>39</TD>' +
      `<RNG><D>1</D><H>50</H></RNG><FA>${AUTORIZADO}</FA></DA></CAF></AUTORIZACION>`;

    const contarCafs = async (): Promise<number> => {
      const filas: Array<{ cuenta: string }> = await app
        .get(DataSource)
        .query(`SELECT COUNT(*)::text AS cuenta FROM cafs WHERE tenant_id = $1`, [entorno.tenantId]);
      return Number(filas[0].cuenta);
    };

    it('dos POST del mismo archivo EN PARALELO (el doble clic) dejan una sola fila', async () => {
      const [primera, segunda] = await Promise.all([
        http.post('/fiscal/cafs/cargar').send({ xml: XML_CAF, tipoDte: 39 }),
        http.post('/fiscal/cafs/cargar').send({ xml: XML_CAF, tipoDte: 39 }),
      ]);

      // Para el comerciante las dos cargas "salieron bien": el reintento es un
      // no-op, no un error que lo mande a revisar qué pasó.
      expect(primera.status).toBe(201);
      expect(segunda.status).toBe(201);
      expect(await contarCafs()).toBe(1);
    });

    it('la recarga NO resetea el contador: el lote que ya entregó folios sigue donde estaba', async () => {
      const carga = await http.post('/fiscal/cafs/cargar').send({ xml: XML_CAF, tipoDte: 39 });
      expect(carga.status).toBe(201);

      // El lote ya entregó 10 folios (como si el local hubiera vendido).
      await app
        .get(DataSource)
        .query(`UPDATE cafs SET ultimo_folio_asignado = 10 WHERE tenant_id = $1`, [entorno.tenantId]);

      const recarga = await http.post('/fiscal/cafs/cargar').send({ xml: XML_CAF, tipoDte: 39 });
      expect(recarga.status).toBe(201);

      // Antes: quedaban dos lotes idénticos y el nuevo arrancaba a repartir
      // desde el folio 1 — cada folio del rango en dos documentos ante el SII.
      expect(await contarCafs()).toBe(1);
      const filas: Array<{ ultimo: number }> = await app
        .get(DataSource)
        .query(`SELECT ultimo_folio_asignado AS ultimo FROM cafs WHERE tenant_id = $1`, [entorno.tenantId]);
      expect(filas[0].ultimo).toBe(10);
    });
  });

  // ---------------------------------------------------------------------
  // Prueba 14: evaluar vencimientos no rebobina el contador de folios.
  // ---------------------------------------------------------------------

  describe('prueba 14: evaluar vencimientos concurrente con la venta no rebobina ningún contador', () => {
    it('20 folios asignados con 3 evaluaciones en el medio: sin repetidos, sin huecos y con la alerta anotada', async () => {
      const cafRepo = app.get(CafRepository);
      const evaluar = app.get(EvaluarVencimientosUseCase);

      // Autorizado el 01-07: vence el 01-01-2027, así que al 20-12 faltan 12
      // días → peldaño de alerta 15 (RN-11). La evaluación TIENE que tener
      // algo que escribir, porque el defecto era justamente su escritura.
      const caf = Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(1, 100),
        archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>prueba-14</AUTORIZACION>' }),
        fechaAutorizacion: new Date('2026-07-01T00:00:00.000Z'),
      });
      const hoy = new Date('2026-12-20T12:00:00.000Z');
      const N = 20;

      const folios = await TenantContext.run(entorno.tenantId, async () => {
        await cafRepo.guardar(caf);
        // Asignaciones y evaluaciones DISPARADAS JUNTAS: antes, la evaluación
        // guardaba el CAF entero desde su foto y pisaba el contador con un
        // valor viejo — la asignación siguiente repetía un folio ya entregado.
        const trabajos: Array<Promise<unknown>> = [];
        for (let i = 0; i < N; i += 1) {
          trabajos.push(cafRepo.asignarFolioAtomico(TipoDte.BOLETA, hoy));
          if (i % 7 === 0) {
            trabajos.push(evaluar.execute(hoy));
          }
        }
        const resultados = await Promise.all(trabajos);
        return resultados
          .filter((r): r is { folio: { valor: number } } => r != null && typeof r === 'object' && 'folio' in r)
          .map((r) => r.folio.valor);
      });

      expect(new Set(folios).size).toBe(N);
      expect(new Set(folios)).toEqual(new Set(Array.from({ length: N }, (_, i) => i + 1)));

      const filas: Array<{ ultimo: number; nivel: number | null }> = await app
        .get(DataSource)
        .query(
          `SELECT ultimo_folio_asignado AS ultimo, ultimo_nivel_notificado AS nivel FROM cafs WHERE tenant_id = $1`,
          [entorno.tenantId],
        );
      expect(filas).toHaveLength(1);
      // El contador quedó donde lo dejó la ÚLTIMA venta, no donde lo leyó la
      // evaluación. Rebobinado = folios repetidos ante el SII.
      expect(filas[0].ultimo).toBe(N);
      // Y la alerta sí se anotó: la evaluación siguió haciendo su trabajo.
      expect(filas[0].nivel).toBe(15);
    });
  });
});
