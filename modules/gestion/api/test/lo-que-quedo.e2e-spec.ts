import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { inflateRawSync } from 'node:zlib';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { InformesController } from '../src/modules/soporte/informes/infrastructure/http/informes.controller';

import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import {
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

/**
 * LO QUE QUEDÓ DEL PERÍODO (auditoría 19-10-2026).
 *
 * El Resumen decía "ventas menos gastos" y avisaba que no restaba lo que se
 * pagó por la mercadería. Ahora el servidor hace la cuenta completa: ventas
 * netas menos el costo de lo vendido menos los gastos, y dice cuántos
 * productos vendidos no tienen costo. Y los gastos se piden por período.
 */
describe('lo que quedó del período', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let dataSource: DataSource;
  let correlativo = 0;

  async function sembrarVenta(
    fecha: Date,
    estado: string,
    lineas: Array<{ descripcion: string; cantidad: number; bruto: number; costo?: number }>,
  ): Promise<string> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, $5, $6, $7, $7, 'contado', '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), fecha, estado, ++correlativo],
    );
    await sembrarLineas(id, 'comprobante', lineas);
    return id;
  }

  async function sembrarLineas(
    documentoId: string,
    tipo: 'comprobante' | 'nota_credito',
    lineas: Array<{ descripcion: string; cantidad: number; bruto: number; costo?: number }>,
  ): Promise<void> {
    for (const l of lineas) {
      await dataSource.query(
        `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva, costo_unitario)
         VALUES ($1, $2, $3, NULL, $4, $5, 'un', $6, $7, 0, '19', $8)`,
        [randomUUID(), documentoId, tipo, l.descripcion, l.cantidad, Math.round(l.bruto / 1.19), l.bruto, l.costo ?? null],
      );
    }
  }

  async function sembrarGasto(fecha: string, monto: number, estado = 'registrado'): Promise<void> {
    await dataSource.query(
      `INSERT INTO compras_gastos (id, tenant_id, categoria_id, descripcion, fecha, monto_total, estado, cuenta_id, medio_pago, sucursal_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'efectivo', $9)`,
      [randomUUID(), TENANT_ID_PRUEBA, randomUUID(), `Gasto del ${fecha}`, fecha, monto, estado, randomUUID(), SUCURSAL_ID_PRUEBA],
    );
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
    // Julio: pan con costo (2 x $1.190, costo $600 c/u), una bebida sin costo,
    // y una venta anulada que no cuenta.
    const conPan = await sembrarVenta(new Date('2026-07-10T15:00:00.000Z'), 'emitida', [
      { descripcion: 'Pan amasado', cantidad: 2, bruto: 1190, costo: 600 },
      { descripcion: 'Bebida', cantidad: 1, bruto: 2380 },
    ]);
    await sembrarVenta(new Date('2026-07-12T15:00:00.000Z'), 'anulada', [{ descripcion: 'Bebida', cantidad: 5, bruto: 2380 }]);
    // Se devolvió un pan con nota de crédito.
    const nota = randomUUID();
    await dataSource.query(
      `INSERT INTO notas_credito (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado)
       VALUES ($1, $2, $3, $4, 'Devolución', 3, $5, 'emitida')`,
      [nota, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, conPan, new Date('2026-07-15T15:00:00.000Z')],
    );
    await sembrarLineas(nota, 'nota_credito', [{ descripcion: 'Pan amasado', cantidad: 1, bruto: 1190, costo: 600 }]);
    await sembrarGasto('2026-07-05', 1000);
    await sembrarGasto('2026-07-06', 9999, 'anulado');
    await sembrarGasto('2026-08-01', 5000);
  });

  it('ventas netas menos el costo de lo vendido menos los gastos, y cuántos productos no tienen costo', async () => {
    const respuesta = await http.get('/informes/lo-que-quedo').query({ desde: '2026-07-01', hasta: '2026-07-31' });

    expect(respuesta.status).toBe(200);
    // Neto vendido: 2.000 (pan) + 2.000 (bebida) = 4.000; devuelto 1.000 → 3.000.
    // Costo: 1.200 del pan menos 600 del que volvió → 600. La bebida no tiene
    // costo: no se resta y se avisa. Gastos de julio registrados: 1.000.
    expect(respuesta.body).toEqual(
      expect.objectContaining({
        desde: '2026-07-01',
        hasta: '2026-07-31',
        ventasNetas: 3000,
        costoDeLoVendido: 600,
        gastos: 1000,
        loQueQuedo: 1400,
        productosSinCosto: 1,
        vendidoSinCosto: 2000,
      }),
    );
  });

  /**
   * LA GARANTÍA DEL CASCO NO ES UNA VENTA (28-11-2026). La línea "Envase en
   * garantía" se le devuelve al cliente cuando trae el casco: contarla inflaba
   * lo vendido y avisaba de un producto sin costo que no existe.
   */
  it('la garantía del casco no cuenta como venta, ni vendida ni devuelta', async () => {
    const venta = await sembrarVenta(new Date('2026-07-11T15:00:00.000Z'), 'emitida', [
      { descripcion: 'Bebida retornable', cantidad: 2, bruto: 1190, costo: 500 },
    ]);
    const casco = async (documentoId: string, tipo: 'comprobante' | 'nota_credito', cantidad: number): Promise<void> => {
      await dataSource.query(
        `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva, costo_unitario, garantia_envase)
         VALUES ($1, $2, $3, NULL, 'Envase en garantía (Bebida retornable)', $4, 'un', 300, 300, 0, '0', NULL, true)`,
        [randomUUID(), documentoId, tipo, cantidad],
      );
    };
    await casco(venta, 'comprobante', 2);
    // Devolvió un casco con nota de crédito: tampoco resta de lo vendido.
    const nota = randomUUID();
    await dataSource.query(
      `INSERT INTO notas_credito (id, tenant_id, sucursal_id, comprobante_id, motivo, cod_ref, fecha, estado)
       VALUES ($1, $2, $3, $4, 'Trajo el casco', 3, $5, 'emitida')`,
      [nota, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, venta, new Date('2026-07-16T15:00:00.000Z')],
    );
    await casco(nota, 'nota_credito', 1);

    const respuesta = await http.get('/informes/lo-que-quedo').query({ desde: '2026-07-01', hasta: '2026-07-31' });

    // Lo de siempre (3.000 netos, 600 de costo) más dos bebidas: 2.000 netos y
    // 1.000 de costo. Los $600 de garantía y el casco devuelto no cuentan, y
    // el único sin costo sigue siendo la bebida suelta.
    expect(respuesta.body).toEqual(
      expect.objectContaining({ ventasNetas: 5000, costoDeLoVendido: 1600, productosSinCosto: 1, vendidoSinCosto: 2000, loQueQuedo: 2400 }),
    );

    // Y Reportes la informa aparte (#30 de la lista del 29-11): los $600 de los
    // dos cascos van dentro del total, y el casco devuelto dentro de lo devuelto.
    const reportes = await http
      .get('/reportes/ventas')
      .query({ desde: '2026-07-01T00:00:00.000Z', hasta: '2026-07-31T23:59:59.000Z' });
    expect((reportes.body as { totales: unknown }).totales).toEqual(expect.objectContaining({ garantiaEnvases: 600, garantiaDevuelta: 300 }));
  });

  it('sin cascos, Reportes dice garantía 0', async () => {
    await sembrarVenta(new Date('2026-07-11T15:00:00.000Z'), 'emitida', [
      { descripcion: 'Bebida', cantidad: 1, bruto: 1190, costo: 500 },
    ]);

    const reportes = await http
      .get('/reportes/ventas')
      .query({ desde: '2026-07-01T00:00:00.000Z', hasta: '2026-07-31T23:59:59.000Z' });

    expect((reportes.body as { totales: unknown }).totales).toEqual(expect.objectContaining({ garantiaEnvases: 0, garantiaDevuelta: 0 }));
  });

  /**
   * EL GASTO CON FACTURA SE RESTA SIN IVA (24-10-2026): el IVA de la factura se
   * recupera como crédito fiscal, y las ventas ya se cuentan sin IVA. El gasto
   * sin factura (y todos los de antes) se resta entero.
   */
  it('el gasto con factura se resta sin su IVA; el de antes, entero', async () => {
    await dataSource.query(
      `INSERT INTO compras_gastos (id, tenant_id, categoria_id, descripcion, fecha, monto_total, estado, cuenta_id, medio_pago, sucursal_id, iva_factura)
       VALUES ($1, $2, $3, 'Luz con factura', '2026-07-20', 11900, 'registrado', $4, 'transferencia', $5, 1900)`,
      [randomUUID(), TENANT_ID_PRUEBA, randomUUID(), randomUUID(), SUCURSAL_ID_PRUEBA],
    );
    const respuesta = await http.get('/informes/lo-que-quedo').query({ desde: '2026-07-01', hasta: '2026-07-31' });
    // 1.000 del gasto sin factura + 10.000 netos de la luz.
    expect(respuesta.body).toEqual(expect.objectContaining({ gastos: 11000, loQueQuedo: 3000 - 600 - 11000 }));
    const julio = await http.get('/gastos').query({ desde: '2026-07-01', hasta: '2026-07-31' });
    const luz = (julio.body as Array<{ descripcion: string; ivaFactura: number | null }>).find((g) => g.descripcion === 'Luz con factura');
    expect(luz?.ivaFactura).toBe(1900);
  });

  /**
   * LA MERCADERÍA ANOTADA EN GASTOS NO SE RESTA DOS VECES (28-11-2026). La
   * pantalla de Gastos invitaba a anotar "la mercadería que pagaste", y lo que
   * quedó ya resta lo que costó lo vendido: el pan del proveedor salía restado
   * dos veces. El flete sí es un gasto y se sigue restando.
   */
  it('la mercadería pagada en Gastos se dice aparte y no se resta; el flete sí', async () => {
    const categoria = async (nombre: string): Promise<string> => {
      const id = randomUUID();
      await dataSource.query(
        `INSERT INTO compras_categorias_gasto (id, tenant_id, nombre, activa) VALUES ($1, $2, $3, true)`,
        [id, TENANT_ID_PRUEBA, nombre],
      );
      return id;
    };
    const gasto = async (categoriaId: string, descripcion: string, monto: number): Promise<void> => {
      await dataSource.query(
        `INSERT INTO compras_gastos (id, tenant_id, categoria_id, descripcion, fecha, monto_total, estado, cuenta_id, medio_pago, sucursal_id)
         VALUES ($1, $2, $3, $4, '2026-07-08', $5, 'registrado', $6, 'efectivo', $7)`,
        [randomUUID(), TENANT_ID_PRUEBA, categoriaId, descripcion, monto, randomUUID(), SUCURSAL_ID_PRUEBA],
      );
    };
    await gasto(await categoria('Mercadería'), 'Pan del proveedor', 40000);
    await gasto(await categoria('mercaderias '), 'Bebidas', 5000);
    await gasto(await categoria('Transporte de mercadería'), 'Flete', 2000);

    const respuesta = await http.get('/informes/lo-que-quedo').query({ desde: '2026-07-01', hasta: '2026-07-31' });

    // Gastos que se restan: 1.000 de siempre + 2.000 del flete. La mercadería
    // (40.000 + 5.000) va aparte. 3.000 - 600 - 3.000 = -600.
    expect(respuesta.body).toEqual(
      expect.objectContaining({ ventasNetas: 3000, costoDeLoVendido: 600, gastos: 3000, gastosDeMercaderia: 45000, loQueQuedo: -600 }),
    );
  });

  it('quien no ve las ventas no se las lleva por acá, aunque anote gastos', async () => {
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: false, modulos: ['gastos'] });
    const respuesta = await http
      .get('/informes/lo-que-quedo')
      .query({ desde: '2026-07-01', hasta: '2026-07-31' })
      .set('Authorization', `Bearer ${token}`);
    expect(respuesta.status).toBe(403);
  });

  /**
   * LO QUE QUEDÓ SIN EL MÓDULO DE GASTOS (28-11-2026). Pedía Gastos encendido:
   * el negocio que no anota gastos no sabía si ganó, aunque el Excel de
   * Reportes sí lo traía.
   */
  describe('con el módulo de Gastos apagado', () => {
    beforeEach(async () => {
      await dataSource.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
         VALUES ($1, 'Almacén sin gastos', 'sin-gastos-pruebas', 'generico', 'inicio', 'activo')
         ON CONFLICT (id) DO NOTHING`,
        [TENANT_ID_PRUEBA],
      );
      await sembrarConfiguracionDePruebas(dataSource);
      await dataSource.query(`UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`, [
        TENANT_ID_PRUEBA,
        JSON.stringify(['dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'reportes', 'config']),
      ]);
      app.get(VigenciaDelPlanCache).olvidarTodo();
    });

    const pedirComo = async (permisos: { esAdmin?: boolean; modulos?: string[] }) =>
      http
        .get('/informes/lo-que-quedo')
        .query({ desde: '2026-07-01', hasta: '2026-07-31' })
        .set('Authorization', `Bearer ${await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, permisos)}`);

    it('el dueño lo ve igual, con la cuenta completa', async () => {
      const respuesta = await pedirComo({ esAdmin: true });
      expect(respuesta.status).toBe(200);
      // 3.000 - 600 - 1.000 del gasto que se anotó antes de apagarlo.
      expect(respuesta.body).toEqual(expect.objectContaining({ ventasNetas: 3000, costoDeLoVendido: 600, gastos: 1000, loQueQuedo: 1400 }));
    });

    it('el que tiene Reportes también', async () => {
      expect((await pedirComo({ modulos: ['ventas', 'reportes'] })).status).toBe(200);
    });

    it('el cajero, que solo vende, no', async () => {
      expect((await pedirComo({ modulos: ['ventas', 'tesoreria', 'clientes'] })).status).toBe(403);
    });
  });

  it('los gastos se piden por período', async () => {
    const julio = await http.get('/gastos').query({ desde: '2026-07-01', hasta: '2026-07-31' });
    expect(julio.status).toBe(200);
    expect((julio.body as Array<{ descripcion: string }>).map((g) => g.descripcion).sort()).toEqual([
      'Gasto del 2026-07-05',
      'Gasto del 2026-07-06',
    ]);
    const todos = await http.get('/gastos');
    expect(todos.body).toHaveLength(3);
  });

  it('el Excel de Reportes lleva lo que quedó y los gastos del período', async () => {
    const archivo = await TenantContext.run(TENANT_ID_PRUEBA, () =>
      SucursalContext.run({ tipo: 'consolidado' }, () => app.get(InformesController).completo('2026-07-01', '2026-07-31')),
    );
    const partes: Buffer[] = [];
    for await (const parte of archivo.getStream()) partes.push(parte as Buffer);
    const libro = leerZip(Buffer.concat(partes));
    expect(libro.get('xl/workbook.xml')).toContain('name="Lo que quedó"');
    expect(libro.get('xl/workbook.xml')).toContain('name="Gastos"');
    const textos = libro.get('xl/sharedStrings.xml') ?? [...libro.values()].join('');
    expect(textos + [...libro.values()].join('')).toContain('Gasto del 2026-07-05');
  });

  /**
   * LO QUE SE PERDIÓ Y LAS RECARGAS (28-11-2026). En la prueba del 28-11 el
   * conteo encontró $2.197 de faltantes, Reportes dijo "No registraste merma"
   * y "Lo que quedó" no los restaba. Tampoco sumaba la comisión de las
   * recargas, que es lo único de esa plata que es del negocio.
   */
  it('resta la merma y lo que faltó al contar, al costo, y suma la comisión de las recargas', async () => {
    const producto = async (nombre: string, costo: number | null): Promise<string> => {
      const id = randomUUID();
      await dataSource.query(
        `INSERT INTO catalogo_productos (id, tenant_id, nombre, precio, tasa_iva_default, costo) VALUES ($1, $2, $3, 1000, '19', $4)`,
        [id, TENANT_ID_PRUEBA, nombre, costo],
      );
      return id;
    };
    const movimiento = async (
      productoId: string,
      cuando: string,
      tipo: 'entrada' | 'salida' | 'ajuste',
      motivo: string,
      cantidad: number,
      quedo: number,
      referencia: string | null,
    ): Promise<void> => {
      await dataSource.query(
        `INSERT INTO inventario_movimientos (id, tenant_id, producto_id, sucursal_id, tipo, cantidad, motivo, cantidad_resultante, fecha, referencia_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [randomUUID(), TENANT_ID_PRUEBA, productoId, SUCURSAL_ID_PRUEBA, tipo, cantidad, motivo, quedo, new Date(cuando), referencia],
      );
    };
    const conteo = () => `conteo:${randomUUID()}:x`;
    const recontar = () => `ajuste-manual:${randomUUID()}`;

    // Merma: 2 yogures vencidos a $500 = 1.000. El pan sin costo no se puede valorizar.
    const yogur = await producto('Yogur', 500);
    await movimiento(yogur, '2026-07-01T12:00:00Z', 'entrada', 'compra', 10, 10, null);
    await movimiento(yogur, '2026-07-09T12:00:00Z', 'salida', 'merma', 2, 8, null);
    const pan = await producto('Pan', null);
    await movimiento(pan, '2026-07-09T12:00:00Z', 'salida', 'merma', 3, -3, null);
    // El conteo: faltó una Coca de $1.267, y 0,15 kg de jamón con Recontar ($930).
    const coca = await producto('Coca-Cola 1,5 L', 1267);
    await movimiento(coca, '2026-07-01T12:00:00Z', 'entrada', 'inicial', 24, 24, null);
    await movimiento(coca, '2026-07-10T12:00:00Z', 'salida', 'venta', 2, 22, null);
    await movimiento(coca, '2026-07-20T12:00:00Z', 'ajuste', 'conteo', 1, 21, conteo());
    const jamon = await producto('Jamón', 6200);
    await movimiento(jamon, '2026-07-01T12:00:00Z', 'entrada', 'compra', 2.75, 2.75, null);
    await movimiento(jamon, '2026-07-20T12:05:00Z', 'ajuste', 'ajuste_manual', 0.15, 2.6, recontar());
    // Un dedazo corregido al rato: contó 0 cervezas y recontó 48. No se perdió nada.
    const cerveza = await producto('Cerveza', 700);
    await movimiento(cerveza, '2026-07-01T12:00:00Z', 'entrada', 'inicial', 48, 48, null);
    await movimiento(cerveza, '2026-07-20T12:10:00Z', 'ajuste', 'conteo', 48, 0, conteo());
    await movimiento(cerveza, '2026-07-20T12:15:00Z', 'ajuste', 'ajuste_manual', 48, 48, recontar());
    // Lo que sobra no es ganancia: casi siempre entró sin anotarse.
    const leche = await producto('Leche', 855);
    await movimiento(leche, '2026-07-01T12:00:00Z', 'entrada', 'inicial', 10, 10, null);
    await movimiento(leche, '2026-07-20T12:20:00Z', 'ajuste', 'conteo', 2, 12, conteo());
    // La ficha que pasó a receta se cierra en cero sin clave: no es una pérdida.
    const lomo = await producto('Lomo', 9000);
    await movimiento(lomo, '2026-07-01T12:00:00Z', 'entrada', 'inicial', 6, 6, null);
    await movimiento(lomo, '2026-07-21T12:00:00Z', 'ajuste', 'ajuste_manual', 6, 0, null);
    // Fuera del período: no cuenta.
    await movimiento(coca, '2026-08-02T12:00:00Z', 'ajuste', 'conteo', 5, 16, conteo());

    // Recargas: $300 de comisión vigente; la anulada no suma.
    const recarga = async (comision: number, anulada: boolean): Promise<void> => {
      await dataSource.query(
        `INSERT INTO tesoreria_operaciones_servicio (id, tenant_id, sucursal_id, servicio_id, nombre_servicio, recibido, comision, cuenta_id, medio_pago, fecha, anulada_en)
         VALUES ($1, $2, $3, $4, 'Recarga', 5000, $5, $6, 'efectivo', '2026-07-15T15:00:00Z', $7)`,
        [randomUUID(), TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), comision, randomUUID(), anulada ? new Date('2026-07-15T16:00:00Z') : null],
      );
    };
    await recarga(300, false);
    await recarga(999, true);

    const respuesta = await http.get('/informes/lo-que-quedo').query({ desde: '2026-07-01', hasta: '2026-07-31' });

    // 3.000 de ventas + 300 de comisión - 600 de costo - 1.000 de merma
    // - 2.197 que faltó (1.267 + 930) - 1.000 de gastos = -1.497.
    expect(respuesta.body).toEqual(
      expect.objectContaining({
        ventasNetas: 3000,
        costoDeLoVendido: 600,
        merma: 1000,
        faltoAlContar: 2197,
        comisionDeServicios: 300,
        gastos: 1000,
        loQueQuedo: -1497,
      }),
    );
    // La merma dice lo mismo que "Lo que se perdió" de Reportes.
    const perdido = await http
      .get('/inventario/merma')
      .query({ desde: '2026-07-01T04:00:00.000Z', hasta: '2026-08-01T03:59:59.999Z' });
    expect((perdido.body as { costoTotal: number }).costoTotal).toBe(1000);
  });
});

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
