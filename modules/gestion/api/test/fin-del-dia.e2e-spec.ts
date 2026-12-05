import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { cerrarApp, crearAppDePruebas, limpiarTablas, sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { FinDelDiaDelNegocio } from '@shared/infrastructure/nest/fin-del-dia-del-negocio';
import { ReportesVentasQuery } from '@modules/ventas/infrastructure/persistence/typeorm/reportes-ventas.query';
import { DashboardAvanzadoQuery } from '@modules/ventas/infrastructure/persistence/typeorm/dashboard-avanzado.query';
import { ConfiguracionController } from '../src/modules/soporte/tenancy/infrastructure/http/configuracion.controller';
import { ConsultarConfiguracionUseCase } from '../src/modules/soporte/tenancy/application/configuracion/consultar-configuracion.use-case';

/**
 * LA HORA EN QUE TERMINA EL DÍA (24-10-2026).
 *
 * Una botillería que cierra a las 2: vende el viernes 10 de julio a las 22:30
 * y a la 01:30 del sábado (hora de Chile, invierno, UTC−4), y el sábado a las
 * 11:00. Con el día terminando a medianoche, la venta de la 01:30 cae en el
 * sábado; con el día terminando a las 05:00, es del viernes.
 */
describe('la hora en que termina el día del negocio', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  async function sembrarVenta(correlativo: number, fecha: string, bruto: number): Promise<void> {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, correlativo, folio, forma_pago, receptor)
       VALUES ($1, $2, $3, 'boleta', $4, $5, 'emitida', $6, $6, 'contado', '{"rut":"66.666.666-6","razonSocial":"Consumidor Final"}'::jsonb)`,
      [id, TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA, randomUUID(), new Date(fecha), correlativo],
    );
    await dataSource.query(
      `INSERT INTO lineas_venta (id, documento_id, documento_tipo, producto_id, descripcion, cantidad, unidad_medida, precio_unitario, precio_unitario_bruto, descuento, tasa_iva)
       VALUES ($1, $2, 'comprobante', NULL, 'Pisco', 1, 'un', $3, $4, 0, '19')`,
      [randomUUID(), id, Math.round(bruto / 1.19), bruto],
    );
  }

  const comoElDueno = <T>(fn: () => Promise<T>): Promise<T> =>
    TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.run({ tipo: 'consolidado' }, fn));

  beforeAll(async () => {
    app = (await crearAppDePruebas()).app;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(dataSource);
    await sembrarVenta(1, '2026-07-11T02:30:00.000Z', 10000); // viernes 22:30
    await sembrarVenta(2, '2026-07-11T05:30:00.000Z', 5000); // sábado 01:30
    await sembrarVenta(3, '2026-07-11T15:00:00.000Z', 2000); // sábado 11:00
  });

  const delPeriodo = async () =>
    comoElDueno(async () => {
      const { desde, hasta } = await app.get(FinDelDiaDelNegocio).limites('2026-07-10', '2026-07-11');
      return app.get(ReportesVentasQuery).porDia(desde, hasta);
    });

  it('sin elegir, el día termina a medianoche: la venta de la 01:30 es del sábado', async () => {
    const porDia = await delPeriodo();
    expect(porDia.map((d) => [d.dia, d.total])).toEqual([
      ['2026-07-10', 10000],
      ['2026-07-11', 7000],
    ]);
  });

  it('con el día terminando a las 05:00, la noche del viernes queda entera en el viernes', async () => {
    await comoElDueno(() => app.get(ConfiguracionController).definirFinDelDiaDelNegocio({ hora: '05:00' }));

    const config = await app.get(ConsultarConfiguracionUseCase).execute({ tenantId: TENANT_ID_PRUEBA });
    expect(config?.horaFinDelDia).toBe('05:00');

    const porDia = await delPeriodo();
    expect(porDia.map((d) => [d.dia, d.total])).toEqual([
      ['2026-07-10', 15000],
      ['2026-07-11', 2000],
    ]);
    // El día de la semana también: el viernes (5) se lleva la madrugada.
    const porDiaSemana = await comoElDueno(async () => {
      const { desde, hasta } = await app.get(FinDelDiaDelNegocio).limites('2026-07-10', '2026-07-11');
      return app.get(DashboardAvanzadoQuery).porDiaSemana(desde, hasta);
    });
    expect(porDiaSemana.map((d) => [d.dia, d.total])).toEqual([
      [5, 15000],
      [6, 2000],
    ]);
    // Y el día del negocio arranca a las 05:00 de Chile.
    const { desde } = await comoElDueno(() => app.get(FinDelDiaDelNegocio).limites('2026-07-11', '2026-07-11'));
    expect(desde.toISOString()).toBe('2026-07-11T09:00:00.000Z');
  });

  it('una hora fuera de la madrugada o la mañana no se guarda', async () => {
    await expect(
      comoElDueno(() => app.get(ConfiguracionController).definirFinDelDiaDelNegocio({ hora: '18:00' })),
    ).rejects.toMatchObject({ code: 'FIN_DEL_DIA_INVALIDO' });
  });
});
