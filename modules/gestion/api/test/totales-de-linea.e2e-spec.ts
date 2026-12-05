import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta } from '@modules/ventas/domain/entities/linea-venta.entity';
import { TotalesComprobante } from '@modules/ventas/domain/value-objects/totales-comprobante.vo';
import { ReportesVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/reportes-ventas.query';
import { LibroVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/libro-ventas.query';
import { DashboardAvanzadoQuery } from '@modules/ventas/infrastructure/persistence/typeorm/dashboard-avanzado.query';
import { ArqueoDeCajaQuery } from '@modules/tesoreria/infrastructure/persistence/typeorm/arqueo-de-caja.query';

/**
 * LA MISMA VENTA TIENE QUE DAR EL MISMO NÚMERO EN TODAS LAS PANTALLAS.
 *
 * Los comprobantes no guardan totales: cada consulta rehace la cuenta en SQL.
 * Hasta acá cada una la escribía a su manera —los reportes y el libro
 * multiplicaban precio por cantidad sin redondear la línea y reconstruían el
 * bruto de las líneas netas unidad por unidad; el arqueo de caja replicaba la
 * cuenta del dominio— y las dos daban lo mismo solo porque en la base no hay
 * todavía ninguna venta por peso, con descuento ni cargada en modo neto.
 *
 * Este spec siembra justo esas tres, y le exige a las CUATRO consultas el mismo
 * número que da `TotalesComprobante`, que es el que el cliente ve impreso en la
 * boleta y el que se le declara al SII. Con la fórmula vieja da distinto: en el
 * escenario de abajo, 17 pesos menos en el total del día y un peso menos en el
 * neto del libro de ventas.
 */
describe('el total de cada línea es UNO SOLO, el del dominio', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  /** Todo el escenario cae dentro de este rango. */
  const DESDE = new Date('2026-07-01T00:00:00.000Z');
  const HASTA = new Date('2026-07-31T23:59:59.000Z');
  const FECHA_VENTA = new Date('2026-07-10T14:00:00.000Z');

  interface LineaDePrueba {
    descripcion: string;
    cantidad: number;
    /** Precio SIN IVA. En modo bruto es informativo, igual que en el dominio. */
    precioUnitario: number;
    /** Precio de góndola (IVA incluido). `null` = línea cargada en modo neto. */
    precioUnitarioBruto: number | null;
    tasaIva: '19' | '0';
    descuento?: number;
  }

  /**
   * LAS TRES FORMAS DE LÍNEA QUE HOY NO EXISTEN EN LA BASE.
   *
   * Una balanza (cantidad con decimales), una rebaja en pesos sobre la línea, y
   * el modo neto legacy, donde el IVA no es de la línea sino del documento.
   */
  const VENTA_CON_BALANZA: LineaDePrueba[] = [
    // 1,235 kg de queso: 8.990 × 1,235 = 11.102,65, que redondea por línea.
    { descripcion: 'Queso mantecoso', cantidad: 1.235, precioUnitario: 7555, precioUnitarioBruto: 8990, tasaIva: '19' },
    // Media rebanada de jamón y $500 de rebaja encima.
    { descripcion: 'Jamón pierna', cantidad: 0.755, precioUnitario: 10916, precioUnitarioBruto: 12990, tasaIva: '19', descuento: 500 },
    // El diario es exento y también se vende fraccionado.
    { descripcion: 'Diario', cantidad: 2.5, precioUnitario: 1500, precioUnitarioBruto: 1500, tasaIva: '0' },
  ];

  const VENTA_EN_MODO_NETO: LineaDePrueba[] = [
    // Modo neto legacy: el IVA de estas líneas lo calcula el DOCUMENTO, no la
    // línea. Reconstruirlo unidad por unidad es lo que daba distinto.
    { descripcion: 'Flete', cantidad: 37, precioUnitario: 1234, precioUnitarioBruto: null, tasaIva: '19' },
    { descripcion: 'Envases', cantidad: 13, precioUnitario: 777, precioUnitarioBruto: null, tasaIva: '19' },
    { descripcion: 'Seguro', cantidad: 1, precioUnitario: 4500, precioUnitarioBruto: null, tasaIva: '0' },
  ];

  /** La cuenta del dominio: la que el cliente ve en el papel. */
  function totalesDelDominio(lineas: LineaDePrueba[]): TotalesComprobante {
    return TotalesComprobante.desdeItems(
      lineas.map((l) =>
        LineaVenta.crear({
          descripcion: l.descripcion,
          cantidad: l.cantidad,
          precioUnitario: Money.desdePesos(l.precioUnitario),
          precioUnitarioBruto:
            l.precioUnitarioBruto === null ? null : Money.desdePesos(l.precioUnitarioBruto),
          tasaIva: TasaIva.desdeCodigo(l.tasaIva),
          descuento: Money.desdePesos(l.descuento ?? 0),
        }),
      ),
    );
  }

  /** Siembra el comprobante y sus líneas tal cual quedan en la base al emitir. */
  async function sembrarVenta(lineas: LineaDePrueba[], correlativo: number): Promise<string> {
    const documentoId = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta
         (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado,
          correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, $5, 'emitida', $6, $6, 'contado',
               '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [documentoId, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), FECHA_VENTA, correlativo],
    );
    for (const linea of lineas) {
      await dataSource.query(
        `INSERT INTO lineas_venta
           (id, documento_id, documento_tipo, producto_id, descripcion, cantidad,
            unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
         VALUES ($1, $2, 'comprobante', NULL, $3, $4, 'un', $5, $6, $7, $8)`,
        [
          randomUUID(),
          documentoId,
          linea.descripcion,
          linea.cantidad,
          linea.precioUnitario,
          linea.precioUnitarioBruto,
          linea.descuento ?? 0,
          linea.tasaIva,
        ],
      );
    }
    return documentoId;
  }

  /** Corre `fn` como lo hace una request del dueño mirando el negocio entero. */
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
    await sembrarVenta(VENTA_CON_BALANZA, 1);
    await sembrarVenta(VENTA_EN_MODO_NETO, 2);
  });

  /** Lo que las dos ventas suman según el dominio. */
  function totalDelDia(): number {
    return (
      totalesDelDominio(VENTA_CON_BALANZA).total.pesos +
      totalesDelDominio(VENTA_EN_MODO_NETO).total.pesos
    );
  }

  it('el libro de ventas declara el neto, el exento y el IVA de cada documento igual que el dominio', async () => {
    // Es EL documento que el contador presenta: si el IVA débito de acá no es
    // el de las boletas emitidas, el negocio declara de más o de menos.
    const filas = await comoElDueno(() => app.get(LibroVentasQuery).filas(DESDE, HASTA));

    expect(filas).toHaveLength(2);
    const porNumero = new Map(filas.map((f) => [f.numero, f]));
    for (const [numero, lineas] of [
      [1, VENTA_CON_BALANZA],
      [2, VENTA_EN_MODO_NETO],
    ] as Array<[number, LineaDePrueba[]]>) {
      const esperado = totalesDelDominio(lineas);
      expect(porNumero.get(numero)).toMatchObject({
        neto: esperado.netoGravado.pesos,
        exento: esperado.exento.pesos,
        iva: esperado.iva.pesos,
        total: esperado.total.pesos,
      });
      // Y el libro cierra consigo mismo, que es lo primero que se revisa.
      const fila = porNumero.get(numero)!;
      expect(fila.neto + fila.exento + fila.iva).toBe(fila.total);
    }
  });

  it('los reportes del dueño suman lo mismo que las boletas', async () => {
    const reportes = app.get(ReportesVentasQuery);
    const balanza = totalesDelDominio(VENTA_CON_BALANZA);
    const modoNeto = totalesDelDominio(VENTA_EN_MODO_NETO);

    const { totales, porDia } = await comoElDueno(async () => ({
      totales: await reportes.totales(DESDE, HASTA),
      porDia: await reportes.porDia(DESDE, HASTA),
    }));

    expect(totales.total).toBe(totalDelDia());
    // El "neto" del reporte es la base entera: gravada más exenta.
    expect(totales.neto).toBe(
      balanza.netoGravado.pesos + balanza.exento.pesos + modoNeto.netoGravado.pesos + modoNeto.exento.pesos,
    );
    expect(totales.iva).toBe(balanza.iva.pesos + modoNeto.iva.pesos);
    expect(porDia.reduce((suma, dia) => suma + dia.total, 0)).toBe(totalDelDia());
  });

  it('el tablero del dueño muestra el mismo día que los reportes', async () => {
    const dashboard = app.get(DashboardAvanzadoQuery);

    const { comparacion, porHora, porVendedor } = await comoElDueno(async () => ({
      comparacion: await dashboard.comparacion(DESDE, HASTA),
      porHora: await dashboard.porHora(DESDE, HASTA),
      porVendedor: await dashboard.porVendedor(DESDE, HASTA),
    }));

    expect(comparacion.actual).toBe(totalDelDia());
    expect(porHora.reduce((suma, hora) => suma + hora.total, 0)).toBe(totalDelDia());
    expect(porVendedor.reduce((suma, v) => suma + v.total, 0)).toBe(totalDelDia());
  });

  it('el arqueo de caja cuenta las mismas ventas que los reportes', async () => {
    // Es el número contra el que el cajero cuadra el cajón al cerrar el turno.
    const arqueo = await comoElDueno(() =>
      app.get(ArqueoDeCajaQuery).calcular(randomUUID(), DESDE, HASTA),
    );

    expect(arqueo.ventasDelDia).toBe(totalDelDia());
  });
});
