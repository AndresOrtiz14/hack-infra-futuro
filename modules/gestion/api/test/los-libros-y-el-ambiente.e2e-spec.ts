import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { LibroVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/libro-ventas.query';
import { DocumentoTributarioRepository } from '@modules/fiscal/domain/repositories/documento-tributario.repository';
import { DocumentosDelPeriodoQuery } from '../src/modules/soporte/informes/infrastructure/persistence/documentos-del-periodo.query';

/**
 * LO DEL OTRO SII NO ENTRA A LOS LIBROS (hallazgo F5.7 del ciclo fiscal).
 *
 * Pruebas y producción numeran por separado, y un documento timbrado en el SII
 * de pruebas no existe para el de verdad. El libro de ventas, los folios
 * anulados del Excel y el resumen diario (RCOF) los juntaban: el contador
 * declaraba IVA de documentos que el SII no tiene, y el RCOF le informaba al
 * SII folios de la otra numeración.
 *
 * Las pruebas corren en simulado, que emite como certificación: ese es el
 * ambiente activo, y 'produccion' es "el otro". Lo que no tiene ambiente
 * guardado (de antes de la columna) sigue entrando: sacarlo haría declarar IVA
 * de menos.
 */
describe('los libros cuentan solo el ambiente en que se emite', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  const DESDE = new Date('2026-07-01T04:00:00.000Z');
  const HASTA = new Date('2026-08-01T03:59:59.999Z');

  async function boletaConDocumento(correlativo: number, folio: number, ambiente: string | null): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta
         (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado,
          correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, '2026-07-10T14:00:00Z', 'emitida', $5, $6, 'contado',
               '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), correlativo, folio],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta
         (id, documento_id, documento_tipo, producto_id, descripcion, cantidad,
          unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Pan', 1, 'un', 840, 1000, 0, '19')`,
      [randomUUID(), id],
    );
    await dataSource.query(
      `INSERT INTO documentos_tributarios
         (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen)
       VALUES (gen_random_uuid(), $1, 39, $2, 'aceptado', $3, $4,
               '{"fechaEmision":"2026-07-10T14:00:00.000Z"}'::jsonb)`,
      [TENANT_ID_PRUEBA, id, folio, ambiente],
    );
    return id;
  }

  function comoElDueno<T>(fn: () => Promise<T>): Promise<T> {
    return TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.run({ tipo: 'consolidado' }, fn));
  }

  beforeAll(async () => {
    const pruebas = await crearAppDePruebas();
    app = pruebas.app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  it('el libro de ventas deja fuera la boleta timbrada en el otro ambiente', async () => {
    await boletaConDocumento(1, 801, 'certificacion');
    await boletaConDocumento(2, 1, 'produccion');
    await boletaConDocumento(3, 802, null);

    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas.map((f) => f.folio)).toEqual([801, 802]);
  });

  it('la nota de crédito del otro ambiente tampoco resta en el libro', async () => {
    const venta = await boletaConDocumento(1, 801, 'certificacion');
    const nota = randomUUID();
    await dataSource.query(
      `INSERT INTO notas_credito (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado, correlativo, folio)
       VALUES ($1, $2, $3, $4, 'Devolución', 1, '2026-07-10T18:00:00Z', 'emitida', 1, 5)`,
      [nota, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, venta],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'nota_credito', NULL, 'Pan', 1, 'un', 840, 1000, 0, '19')`,
      [randomUUID(), nota],
    );
    await dataSource.query(
      `INSERT INTO documentos_tributarios (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen)
       VALUES (gen_random_uuid(), $1, 61, $2, 'aceptado', 5, 'produccion', '{}'::jsonb)`,
      [TENANT_ID_PRUEBA, nota],
    );

    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas.map((f) => f.tipoDocumento)).toEqual(['boleta']);
  });

  it('el Excel no lista los folios anulados del otro ambiente', async () => {
    const delActivo = randomUUID();
    const delOtro = randomUUID();
    for (const [id, folio, ambiente] of [
      [delActivo, 4, 'certificacion'],
      [delOtro, 9, 'produccion'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO documentos_tributarios (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen)
         VALUES ($1, $2, 39, gen_random_uuid(), 'aceptado', $3, $4, '{}'::jsonb)`,
        [id, TENANT_ID_PRUEBA, folio, ambiente],
      );
    }
    // El 79 y el 80 son de una caja perdida (sin documento): el registro dice su ambiente.
    for (const [folio, dte, ambiente] of [
      [77, delActivo, 'certificacion'],
      [78, delOtro, 'produccion'],
      [79, null, 'certificacion'],
      [80, null, 'produccion'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en, ambiente)
         VALUES ($1, $2, 39, $3, '2026-07-10', 'prueba', $4, now(), $5)`,
        [randomUUID(), TENANT_ID_PRUEBA, folio, dte, ambiente],
      );
    }

    const anulados = await comoElDueno(() =>
      app.get(DocumentosDelPeriodoQuery).foliosAnulados('2026-07-01', '2026-07-31'),
    );

    expect(anulados.map((a) => a.folio)).toEqual([77, 79]);
  });

  /**
   * R1.8 del repaso fiscal (02-12-2026): el anulado viejo cuyo ambiente no se
   * pudo deducir queda sin ambiente (NULL) y el Excel lo lista, igual que al
   * documento sin ambiente. Antes la migración lo dejaba de pruebas y, si era
   * de producción, desaparecía del Excel del contador.
   */
  it('el Excel lista el folio anulado viejo que no sabe su ambiente', async () => {
    // La columna acepta NULL desde R1.8 (la migración de
    // fix/los-folios-anulados-se-separan-por-ambiente). Con esa rama ya está
    // así; en esta sola, se deja como queda con ella.
    await dataSource.query(`ALTER TABLE fiscal_folios_anulados ALTER COLUMN ambiente DROP NOT NULL`);
    for (const [folio, ambiente] of [
      [81, null],
      [82, 'produccion'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en, ambiente)
         VALUES ($1, $2, 39, $3, '2026-07-10', 'de antes', NULL, now(), $4)`,
        [randomUUID(), TENANT_ID_PRUEBA, folio, ambiente],
      );
    }

    const anulados = await comoElDueno(() =>
      app.get(DocumentosDelPeriodoQuery).foliosAnulados('2026-07-01', '2026-07-31'),
    );

    expect(anulados.map((a) => a.folio)).toEqual([81]);
  });

  /**
   * R2.9 del repaso fiscal (02-12-2026): el viejo sin ambiente y el del
   * ambiente activo con el mismo número salían las dos veces. Sale una, la
   * que sabe su ambiente.
   */
  it('el folio anulado con y sin ambiente sale una sola vez en el Excel', async () => {
    await dataSource.query(`ALTER TABLE fiscal_folios_anulados ALTER COLUMN ambiente DROP NOT NULL`);
    for (const [motivo, ambiente] of [
      ['de antes', null],
      ['caja perdida', 'certificacion'],
    ] as const) {
      await dataSource.query(
        `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en, ambiente)
         VALUES ($1, $2, 39, 83, '2026-07-10', $3, NULL, now(), $4)`,
        [randomUUID(), TENANT_ID_PRUEBA, motivo, ambiente],
      );
    }

    const anulados = await comoElDueno(() =>
      app.get(DocumentosDelPeriodoQuery).foliosAnulados('2026-07-01', '2026-07-31'),
    );

    expect(anulados).toEqual([expect.objectContaining({ folio: 83, motivo: 'caja perdida' })]);
  });

  it('el resumen diario (RCOF) solo toma los documentos del ambiente en que se emite', async () => {
    await boletaConDocumento(1, 801, 'certificacion');
    await boletaConDocumento(2, 1, 'produccion');
    await boletaConDocumento(3, 802, null);

    const documentos = await comoElDueno(() =>
      app.get(DocumentoTributarioRepository).conFolioDelDiaChileno('2026-07-10'),
    );

    expect(documentos.map((d) => d.folio?.valor)).toEqual([801, 802]);
  });
});
