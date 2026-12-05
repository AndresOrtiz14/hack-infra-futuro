import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { DocumentosDelPeriodoQuery } from '../src/modules/soporte/informes/infrastructure/persistence/documentos-del-periodo.query';

import { ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

/**
 * LO VENDIDO RESTA LAS DEVOLUCIONES EN TODAS PARTES (28-11-2026).
 *
 * En la prueba del día completo, "vendido" daba $37.229 en el Resumen y Mis
 * ventas (que restan lo devuelto de cada venta) y $40.909 en Reportes y en las
 * tarjetas del tablero ("Cómo vienes", "Quién vende", "Qué días"). El IVA no
 * restaba las notas de crédito y "Lo más vendido" contaba el arroz que se
 * devolvió entero.
 *
 * Acá: dos ventas por $10.550 y una nota de crédito por $3.580 (una Coca y el
 * arroz). Un borrador de nota no devolvió nada y no cuenta.
 */
describe('lo vendido resta las devoluciones', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let dataSource: DataSource;
  let correlativo = 0;
  const PERIODO = { desde: '2026-07-01T04:00:00.000Z', hasta: '2026-08-01T03:59:59.999Z' };

  async function documento(
    tabla: 'comprobante' | 'nota_credito',
    id: string,
    lineas: Array<{ descripcion: string; cantidad: number; bruto: number; costo?: number }>,
  ): Promise<void> {
    for (const l of lineas) {
      await dataSource.query(
        `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva, costo_unitario)
         VALUES ($1, $2, $3, NULL, $4, $5, 'un', $6, $7, 0, '19', $8)`,
        [randomUUID(), id, tabla, l.descripcion, l.cantidad, Math.round(l.bruto / 1.19), l.bruto, l.costo ?? null],
      );
    }
  }

  async function venta(fecha: string, lineas: Parameters<typeof documento>[2]): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, $5, 'emitida', $6, $6, 'contado', '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), new Date(fecha), ++correlativo],
    );
    await documento('comprobante', id, lineas);
    return id;
  }

  async function nota(ventaId: string, estado: string, lineas: Parameters<typeof documento>[2]): Promise<void> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO notas_credito (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado)
       VALUES ($1, $2, $3, $4, 'Devolución', 1, $5, $6)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, ventaId, new Date('2026-07-10T21:00:00.000Z'), estado],
    );
    await documento('nota_credito', id, lineas);
  }

  beforeAll(async () => {
    const entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    const conArroz = await venta('2026-07-10T15:00:00.000Z', [
      { descripcion: 'Coca-Cola 1,5 L', cantidad: 4, bruto: 1990, costo: 1267 },
      { descripcion: 'Arroz grado 1', cantidad: 1, bruto: 1590, costo: 1100 },
    ]);
    const conPan = await venta('2026-07-10T16:00:00.000Z', [{ descripcion: 'Pan amasado', cantidad: 1, bruto: 1000 }]);
    // Se devolvió una Coca y el arroz entero: 1.990 + 1.590 = 3.580.
    await nota(conArroz, 'emitida', [
      { descripcion: 'Coca-Cola 1,5 L', cantidad: 1, bruto: 1990, costo: 1267 },
      { descripcion: 'Arroz grado 1', cantidad: 1, bruto: 1590, costo: 1100 },
    ]);
    // Un borrador no le devolvió nada a nadie.
    await nota(conPan, 'borrador', [{ descripcion: 'Pan amasado', cantidad: 1, bruto: 1000 }]);
  });

  it('Reportes da lo devuelto con su IVA, para que el IVA del período reste las notas', async () => {
    const { totales } = (await http.get('/reportes/ventas').query(PERIODO)).body as {
      totales: { total: number; iva: number; devuelto: number; ivaDevuelto: number };
    };
    // Vendido antes de devoluciones: 7.960 + 1.590 + 1.000 = 10.550, IVA 1.685.
    // Devuelto 3.580: neto 1.672 + 1.336 = 3.008, IVA 572.
    expect(totales).toEqual(expect.objectContaining({ total: 10550, iva: 1685, devuelto: 3580, ivaDevuelto: 572 }));
    expect(totales.total - totales.devuelto).toBe(6970);
    expect(totales.iva - totales.ivaDevuelto).toBe(1113);
  });

  it('el día a día y cada local restan lo devuelto de cada venta', async () => {
    const { porDia, porLocal } = (await http.get('/reportes/ventas').query(PERIODO)).body as {
      porDia: Array<{ total: number; documentos: number }>;
      porLocal: Array<{ total: number }>;
    };
    expect(porDia).toEqual([expect.objectContaining({ total: 6970, documentos: 2 })]);
    expect(porLocal.reduce((s, l) => s + l.total, 0)).toBe(6970);
  });

  it('lo más vendido no cuenta lo devuelto: tres Cocas, y el arroz devuelto entero no aparece', async () => {
    const { porProducto, productosDistintos } = (await http.get('/reportes/ventas').query(PERIODO)).body as {
      porProducto: Array<{ descripcion: string; cantidad: number; vendido: number; costo: number | null }>;
      productosDistintos: number;
    };
    expect(porProducto).toEqual([
      expect.objectContaining({ descripcion: 'Coca-Cola 1,5 L', cantidad: 3, vendido: 5970, costo: 3801 }),
      expect.objectContaining({ descripcion: 'Pan amasado', cantidad: 1, vendido: 1000, costo: null }),
    ]);
    expect(productosDistintos).toBe(2);
  });

  it('el Excel de Reportes dice lo mismo en su hoja de productos', async () => {
    const productos = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      SucursalContext.run({ tipo: 'consolidado' }, () =>
        app.get(DocumentosDelPeriodoQuery).productos(new Date(PERIODO.desde), new Date(PERIODO.hasta)),
      ),
    );
    expect(productos).toEqual([
      expect.objectContaining({ descripcion: 'Coca-Cola 1,5 L', cantidad: 3, vendido: 5970, costo: 3801 }),
      expect.objectContaining({ descripcion: 'Pan amasado', cantidad: 1, vendido: 1000 }),
    ]);
  });

  it('las tarjetas del tablero (cómo vienes, a qué hora, qué días, quién vende) restan lo devuelto', async () => {
    const avanzado = (await http.get('/reportes/avanzado').query(PERIODO)).body as {
      comparacion: { actual: number; documentosActual: number };
      porHora: Array<{ total: number }>;
      porDiaSemana: Array<{ total: number }>;
      porVendedor: Array<{ total: number }>;
    };
    expect(avanzado.comparacion).toEqual(expect.objectContaining({ actual: 6970, documentosActual: 2 }));
    const suma = (filas: Array<{ total: number }>) => filas.reduce((s, f) => s + f.total, 0);
    expect(suma(avanzado.porHora)).toBe(6970);
    expect(suma(avanzado.porDiaSemana)).toBe(6970);
    expect(suma(avanzado.porVendedor)).toBe(6970);
  });

  it('y dicen lo mismo que Mis ventas', async () => {
    const resumen = (await http.get('/ventas/resumen').query(PERIODO)).body as { monto: number };
    expect(resumen.monto).toBe(6970);
  });
});
