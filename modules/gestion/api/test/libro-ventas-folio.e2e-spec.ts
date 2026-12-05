import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { LibroVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/libro-ventas.query';

/**
 * EL FOLIO DEL LIBRO ES EL DEL PAPEL.
 *
 * Fiscal asigna el folio al emitir y con ese número sale la boleta impresa. La
 * venta recién lo guarda cuando el SII acepta, así que una boleta todavía sin
 * veredicto tiene `folio` en null. El libro caía entonces al número interno, y
 * el contador leía folio 1, 2, 3 donde la boleta del cliente dice 801, 802.
 */
describe('el libro de ventas y el folio asignado', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  const DESDE = new Date('2026-07-01T00:00:00.000Z');
  const HASTA = new Date('2026-07-31T23:59:59.000Z');

  async function sembrarBoleta(correlativo: number, folioDeLaVenta: number | null): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta
         (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado,
          correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, '2026-07-10T14:00:00Z', 'emitida', $5, $6, 'contado',
               '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), correlativo, folioDeLaVenta],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta
         (id, documento_id, documento_tipo, producto_id, descripcion, cantidad,
          unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Pan', 1, 'un', 840, 1000, 0, '19')`,
      [randomUUID(), id],
    );
    return id;
  }

  async function asignarFolio(origenId: string, folio: number): Promise<void> {
    await dataSource.query(
      `INSERT INTO documentos_tributarios
         (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, datos_origen)
       VALUES (gen_random_uuid(), $1, 39, $2, 'timbrado', $3, '{}'::jsonb)`,
      [TENANT_ID_PRUEBA, origenId, folio],
    );
  }

  function comoElDueno<T>(fn: () => Promise<T>): Promise<T> {
    return TenantContext.run(TENANT_ID_PRUEBA, () =>
      SucursalContext.run({ tipo: 'consolidado' }, fn),
    );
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

  it('una boleta sin veredicto del SII va con el folio que fiscal le asignó, no con el número interno', async () => {
    await asignarFolio(await sembrarBoleta(1, null), 801);
    await asignarFolio(await sembrarBoleta(2, null), 802);

    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas.map((f) => [f.numero, f.folio])).toEqual([
      [1, 801],
      [2, 802],
    ]);
  });

  it('una boleta ya aceptada conserva su folio, y una sin documento no inventa ninguno', async () => {
    await asignarFolio(await sembrarBoleta(1, 801), 801);
    await sembrarBoleta(2, null);

    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas.map((f) => [f.numero, f.folio])).toEqual([
      [1, 801],
      [2, null],
    ]);
  });
});

/**
 * LAS NOTAS VAN EN EL LIBRO. Antes el libro traía solo las ventas: la boleta
 * devuelta con una nota de crédito seguía sumando su IVA entero, y el negocio
 * le declaraba al contador IVA débito de más.
 */
describe('el libro de ventas y las notas de crédito y débito', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  const DESDE = new Date('2026-07-01T00:00:00.000Z');
  const HASTA = new Date('2026-07-31T23:59:59.000Z');

  async function sembrarBoleta(correlativo: number): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta
         (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado,
          correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, '2026-07-10T14:00:00Z', 'emitida', $5, NULL, 'contado',
               '{"rut":"11.111.111-1","razonSocial":"Juana Pérez"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), correlativo],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta
         (id, documento_id, documento_tipo, producto_id, descripcion, cantidad,
          unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Pan', 1, 'un', 1681, 2000, 0, '19')`,
      [randomUUID(), id],
    );
    return id;
  }

  async function sembrarNota(
    tabla: 'notas_credito' | 'notas_debito',
    ventaId: string,
    opciones: { correlativo: number | null; estado: string; bruto: number; dia?: string; folioAsignado?: number },
  ): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO ${tabla} (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado, correlativo, folio)
       VALUES ($1, $2, $3, $4, 'Devolución', 1, $5, $6, $7, NULL)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, ventaId, opciones.dia ?? '2026-07-12T15:00:00Z', opciones.estado, opciones.correlativo],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta
         (id, documento_id, documento_tipo, producto_id, descripcion, cantidad,
          unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, $3, NULL, 'Pan', 1, 'un', 0, $4, 0, '19')`,
      [randomUUID(), id, tabla === 'notas_credito' ? 'nota_credito' : 'nota_debito', opciones.bruto],
    );
    if (opciones.folioAsignado !== undefined) {
      await dataSource.query(
        `INSERT INTO documentos_tributarios
           (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, datos_origen)
         VALUES (gen_random_uuid(), $1, $2, $3, 'timbrado', $4, '{}'::jsonb)`,
        [TENANT_ID_PRUEBA, tabla === 'notas_credito' ? 61 : 56, id, opciones.folioAsignado],
      );
    }
    return id;
  }

  const comoElDueno = <T>(fn: () => Promise<T>): Promise<T> =>
    TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.run({ tipo: 'consolidado' }, fn));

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

  it('la nota de crédito resta con su folio y la de débito suma, con el RUT de la venta', async () => {
    const venta = await sembrarBoleta(1);
    await sembrarNota('notas_credito', venta, { correlativo: 1, estado: 'emitida', bruto: 2000, folioAsignado: 31 });
    await sembrarNota('notas_debito', venta, { correlativo: 1, estado: 'emitida', bruto: 1190, folioAsignado: 7 });

    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas.map((f) => [f.tipoDocumento, f.folio, f.rutReceptor, f.neto, f.iva, f.total])).toEqual([
      ['boleta', null, '11.111.111-1', 1681, 319, 2000],
      ['nota_credito', 31, '11.111.111-1', -1681, -319, -2000],
      ['nota_debito', 7, '11.111.111-1', 1000, 190, 1190],
    ]);
  });

  it('el borrador de una nota no entra, y una nota fuera del período tampoco', async () => {
    const venta = await sembrarBoleta(1);
    await sembrarNota('notas_credito', venta, { correlativo: null, estado: 'borrador', bruto: 2000 });
    await sembrarNota('notas_credito', venta, { correlativo: 2, estado: 'emitida', bruto: 2000, dia: '2026-08-02T15:00:00Z' });

    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas.map((f) => f.tipoDocumento)).toEqual(['boleta']);
  });
});
