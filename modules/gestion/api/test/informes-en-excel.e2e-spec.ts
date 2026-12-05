import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ReportesVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/reportes-ventas.query';
import { DocumentosDelPeriodoQuery } from '../src/modules/soporte/informes/infrastructure/persistence/documentos-del-periodo.query';
import { InformesController } from '../src/modules/soporte/informes/infrastructure/http/informes.controller';

/** Lee el zip a mano, desde el directorio central: cada archivo con su contenido. */
function leerZip(buf: Buffer): Map<string, string> {
  const fin = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cuantos = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  const archivos = new Map<string, string>();
  for (let i = 0; i < cuantos; i++) {
    const comprimido = buf.readUInt32LE(p + 20);
    const largoNombre = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + largoNombre);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    archivos.set(nombre, inflateRawSync(buf.subarray(inicio, inicio + comprimido)).toString('utf8'));
    p += 46 + largoNombre;
  }
  return archivos;
}

/**
 * LAS VENTAS EN EXCEL, CON GRÁFICOS (19-10-2026).
 *
 * Dos boletas del 10 de julio (una pagada con débito) y una anulada. El Excel
 * dice lo mismo que Reportes, trae cada venta con su estado y su medio, lo
 * cobrado por medio, y en la versión de Reportes los productos con lo que
 * dejan. Los días van como días chilenos: la venta de las 22:30 del 10 de
 * julio en Chile (02:30 del 11 en UTC) es del 10.
 */
describe('las ventas en Excel', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  async function sembrarVenta(correlativo: number, fecha: Date, estado: string, lineas: Array<{ descripcion: string; cantidad: number; bruto: number; costo?: number }>): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, $5, $6, $7, $7, 'contado', '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), fecha, estado, correlativo],
    );
    for (const l of lineas) {
      await dataSource.query(
        `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva, costo_unitario)
         VALUES ($1, $2, 'comprobante', NULL, $3, $4, 'un', $5, $6, 0, '19', $7)`,
        [randomUUID(), id, l.descripcion, l.cantidad, Math.round(l.bruto / 1.19), l.bruto, l.costo ?? null],
      );
    }
    return id;
  }

  async function pagarConDebito(ventaId: string, monto: number): Promise<void> {
    const cobro = randomUUID();
    await dataSource.query(
      `INSERT INTO tesoreria_cobros (id, tenant_id, cliente_id, cuenta_destino_id, medio_pago, fecha, estado) VALUES ($1, $2, $3, $4, 'debito', now(), 'pagado')`,
      [cobro, TENANT_ID_PRUEBA, randomUUID(), randomUUID()],
    );
    await dataSource.query(`INSERT INTO tesoreria_imputaciones_cobro (id, cobro_id, venta_id, monto) VALUES ($1, $2, $3, $4)`, [randomUUID(), cobro, ventaId, monto]);
  }

  const comoElDueno = <T>(fn: () => Promise<T>): Promise<T> => TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.run({ tipo: 'consolidado' }, fn));

  beforeAll(async () => {
    app = (await crearAppDePruebas()).app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    const primera = await sembrarVenta(1, new Date('2026-07-10T15:00:00.000Z'), 'emitida', [
      { descripcion: 'Pan amasado', cantidad: 2, bruto: 1190, costo: 600 },
      { descripcion: 'Bebida', cantidad: 1, bruto: 2380 },
    ]);
    await pagarConDebito(primera, 4760);
    // 22:30 del 10 en Chile (invierno, UTC-4) = 02:30 del 11 en UTC.
    await sembrarVenta(2, new Date('2026-07-11T02:30:00.000Z'), 'congelada', [{ descripcion: 'Pan amasado', cantidad: 1, bruto: 1190, costo: 600 }]);
    await sembrarVenta(3, new Date('2026-07-10T16:00:00.000Z'), 'anulada', [{ descripcion: 'Bebida', cantidad: 5, bruto: 2380 }]);
  });

  it('cada venta del día chileno, con su estado y su medio, y lo cobrado por medio', async () => {
    const consultas = app.get(DocumentosDelPeriodoQuery);
    const desde = new Date('2026-07-10T04:00:00.000Z');
    const hasta = new Date('2026-07-11T03:59:59.999Z');
    const { documentos, porMedio, productos, totales } = await comoElDueno(async () => ({
      documentos: await consultas.documentos(desde, hasta),
      porMedio: await consultas.porMedio(desde, hasta),
      productos: await consultas.productos(desde, hasta),
      totales: await app.get(ReportesVentasQuery).totales(desde, hasta),
    }));
    expect(documentos.map((d) => [d.correlativo, d.dia, d.estado, d.total, d.medio])).toEqual([
      [1, '2026-07-10', 'emitida', 4760, 'debito'],
      [3, '2026-07-10', 'anulada', 11900, null],
      [2, '2026-07-10', 'congelada', 1190, null],
    ]);
    expect(documentos[2].hora).toBe('22:30');
    // Las válidas suman lo mismo que Reportes.
    expect(documentos.filter((d) => d.estado !== 'anulada').reduce((s, d) => s + d.total, 0)).toBe(totales.total);
    expect(porMedio).toEqual([{ medio: 'debito', monto: 4760, ventas: 1 }]);
    // El pan: 3 vendidos, con su costo congelado; la bebida sin costo.
    expect(productos.find((p) => p.descripcion === 'Pan amasado')).toMatchObject({ cantidad: 3, vendido: 3570, costo: 1800 });
    expect(productos.find((p) => p.descripcion === 'Bebida')).toMatchObject({ costo: null });
  });

  it('el archivo trae sus hojas y sus gráficos, y el de Reportes además los productos', async () => {
    const informes = app.get(InformesController);
    const leer = async (completo: boolean) => {
      const archivo = await comoElDueno(() => (completo ? informes.completo('2026-07-10', '2026-07-10') : informes.ventas('2026-07-10', '2026-07-10')));
      const partes: Buffer[] = [];
      for await (const parte of archivo.getStream()) partes.push(parte as Buffer);
      return leerZip(Buffer.concat(partes));
    };
    const ventas = await leer(false);
    expect(ventas.get('xl/workbook.xml')).toMatch(/name="Resumen".*name="Por día".*name="Medios de pago".*name="Ventas"/);
    expect(ventas.get('xl/workbook.xml')).not.toContain('Productos');
    expect([...ventas.keys()].filter((k) => k.startsWith('xl/charts/'))).toHaveLength(2);
    const reportes = await leer(true);
    expect(reportes.get('xl/workbook.xml')).toContain('name="Productos"');
    expect(reportes.get('xl/workbook.xml')).toContain('name="Vendedores"');
    const hojaVentas = [...reportes.entries()].find(([k, v]) => k.startsWith('xl/worksheets/') && v.includes('Consumidor Final'))?.[1] ?? '';
    expect(hojaVentas).toContain('Anulada');
    expect(hojaVentas).toContain('Débito');
  });

  it('la hoja para el contador suma boletas y notas con su IVA, y el IVA débito del período (también en el plan Inicio)', async () => {
    // Una nota de crédito de $1.190 sobre la primera venta, con folio 31.
    const [primera] = await dataSource.query<Array<{ id: string }>>(
      `SELECT id FROM comprobantes_venta WHERE tenant_id = $1 AND correlativo = 1`,
      [TENANT_ID_PRUEBA],
    );
    const nota = randomUUID();
    await dataSource.query(
      `INSERT INTO notas_credito (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado, correlativo, folio)
       VALUES ($1, $2, $3, $4, 'Devolución', 1, '2026-07-10T18:00:00Z', 'emitida', 1, 31)`,
      [nota, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, primera.id],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'nota_credito', NULL, 'Pan amasado', 1, 'un', 1000, 1190, 0, '19')`,
      [randomUUID(), nota],
    );
    // Una boleta exenta (41) de $500: va en su propia fila, sin IVA.
    const exenta = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, '2026-07-10T17:00:00Z', 'emitida', 4, 4, 'contado', '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [exenta, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID()],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Libro', 1, 'un', 500, 500, 0, '0')`,
      [randomUUID(), exenta],
    );
    // Un folio anulado ese día: el 77 de boleta, quemado al volver a mandar un documento que ahora tiene el 4.
    // En el ambiente en que emiten las pruebas (simulado es certificación): lo del otro no entra al libro.
    const dte = randomUUID();
    await dataSource.query(
      `INSERT INTO documentos_tributarios (id, tenant_id, tipo_dte, documento_origen_id, estado, folio, ambiente, datos_origen, timbrado_en)
       VALUES ($1, $2, 41, $3, 'aceptado', 4, 'certificacion', '{}'::jsonb, now())`,
      [dte, TENANT_ID_PRUEBA, exenta],
    );
    await dataSource.query(
      `INSERT INTO fiscal_folios_anulados (id, tenant_id, tipo_dte, folio, dia, motivo, dte_id, anulado_en)
       VALUES ($1, $2, 41, 77, '2026-07-10', 'reemision tras rechazado', $3, now())`,
      [randomUUID(), TENANT_ID_PRUEBA, dte],
    );
    // Y otra de $2.380 que tomó número pero no llegó a ser documento ante el SII: no resta.
    const sinFolio = randomUUID();
    await dataSource.query(
      `INSERT INTO notas_credito (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado, correlativo, folio)
       VALUES ($1, $2, $3, $4, 'Devolución', 1, '2026-07-10T19:00:00Z', 'emitida', 2, NULL)`,
      [sinFolio, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, primera.id],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'nota_credito', NULL, 'Bebida', 1, 'un', 2000, 2380, 0, '19')`,
      [randomUUID(), sinFolio],
    );
    const archivo = await comoElDueno(() => app.get(InformesController).ventas('2026-07-10', '2026-07-10'));
    const partes: Buffer[] = [];
    for await (const parte of archivo.getStream()) partes.push(parte as Buffer);
    const zip = leerZip(Buffer.concat(partes));

    expect(zip.get('xl/workbook.xml')).toMatch(/name="Medios de pago".*name="Para el contador".*name="Notas".*name="Ventas"/);
    const hoja = [...zip.entries()].find(([k, v]) => k.startsWith('xl/worksheets/') && v.includes('IVA débito del período'))?.[1] ?? '';
    // Boletas (39): las dos válidas (la anulada no cuenta), $5.950 con $950 de IVA.
    expect(hoja).toMatch(/r="B5"[^>]*><v>2<\/v>/);
    expect(hoja).toMatch(/r="E5"[^>]*><v>950<\/v>/);
    // La boleta exenta (41) va aparte, sin IVA.
    expect(hoja).toContain('Boletas exentas (41)');
    expect(hoja).toMatch(/r="B6"[^>]*><v>1<\/v>/);
    expect(hoja).toMatch(/r="D6"[^>]*><v>500<\/v>/);
    // La nota de crédito (61) resta.
    expect(hoja).toMatch(/r="C9"[^>]*><v>-1000<\/v>/);
    expect(hoja).toMatch(/r="E9"[^>]*><v>-190<\/v>/);
    // El IVA débito: 950 - 190.
    expect(hoja).toMatch(/r="E13"[^>]*><v>760<\/v>/);
    // Un día suelto no es el mes del F29: se dice.
    expect(hoja).toContain('Para el F29 baja el mes completo');
    // Los folios anulados, en su hoja: el 1 quemado por el reenvío, que ahora es el 4.
    expect(zip.get('xl/workbook.xml')).toContain('name="Folios anulados"');
    const anulados = [...zip.entries()].find(([k, v]) => k.startsWith('xl/worksheets/') && v.includes(': folios anulados'))?.[1] ?? '';
    expect(anulados).toContain('El SII no lo aceptó y el documento salió de nuevo con el folio 4');
    expect(anulados).toMatch(/<v>77<\/v>/);
    const notas = [...zip.entries()].find(([k, v]) => k.startsWith('xl/worksheets/') && v.includes('notas de crédito y débito'))?.[1] ?? '';
    expect(notas).toContain('Nota de crédito');
    expect(notas).toMatch(/<v>31<\/v>/);
    // La nota sin folio se ve, marcada, y el resumen avisa que no cuenta.
    expect(notas).toContain('Sin documento ante el SII');
    expect(hoja).toContain('Hay notas sin documento ante el SII');
  });

  it('parado en un local, el IVA débito de la hoja del contador es del negocio entero y lo dice (hallazgo F5.10)', async () => {
    // Otro local, con una boleta de $2.380 ($380 de IVA) el mismo día.
    const playa = randomUUID();
    await dataSource.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Playa', NULL, NULL, false, true)`,
      [playa, TENANT_ID_PRUEBA],
    );
    const venta = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, '2026-07-10T15:30:00Z', 'emitida', 9, 9, 'contado', '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [venta, TENANT_ID_PRUEBA, playa, randomUUID()],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Bebida', 1, 'un', 2000, 2380, 0, '19')`,
      [randomUUID(), venta],
    );
    const hojaDelContador = async (fijo: boolean) => {
      const archivo = await TenantContext.run(TENANT_ID_PRUEBA, () =>
        SucursalContext.run({ tipo: 'una', sucursalId: SUCURSAL_ID_PRUEBA, fijo }, () =>
          app.get(InformesController).ventas('2026-07-10', '2026-07-10'),
        ),
      );
      const partes: Buffer[] = [];
      for await (const parte of archivo.getStream()) partes.push(parte as Buffer);
      const zip = leerZip(Buffer.concat(partes));
      return [...zip.entries()].find(([k, v]) => k.startsWith('xl/worksheets/') && v.includes('resumen para el contador'))?.[1] ?? '';
    };

    const delDueno = await hojaDelContador(false);
    // La tabla es de la casa matriz: sus dos boletas, $950 de IVA.
    expect(delDueno).toMatch(/r="E5"[^>]*><v>950<\/v>/);
    // El IVA débito, de los dos locales: 950 + 380, y lo dice.
    expect(delDueno).toContain('IVA débito del período, todo el negocio');
    expect(delDueno).toMatch(/<v>1330<\/v>/);
    expect(delDueno).toContain('La tabla de arriba es solo de Casa matriz');

    // Quien está atado a su local no ve un IVA a medias como si fuera el del período.
    const delCajero = await hojaDelContador(true);
    expect(delCajero).not.toMatch(/<v>1330<\/v>/);
    expect(delCajero).toContain('lo baja quien ve todos los locales');
  });

  it('un período que no se entiende o de más de un año no se baja', async () => {
    const informes = app.get(InformesController);
    await expect(comoElDueno(() => informes.ventas('10-07-2026', '2026-07-10'))).rejects.toThrow('Elige el período');
    await expect(comoElDueno(() => informes.ventas('2025-01-01', '2026-07-10'))).rejects.toThrow('hasta un año');
  });
});
