/**
 * "DEVOLVER CASCOS" EN CAJA (#31 de la lista del 29-11), de punta a punta: el
 * cliente trae los cascos sin comprar y se le paga la garantía desde el cajón,
 * como devolución de garantía y no como retiro suelto. Solo con Envases.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import { modulosDesdeFlagsLegado } from '@modules/tenancy/infrastructure/persistence/typeorm/modulos-desde-flags-legado';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Devolver cascos sin compra — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** El negocio Pyme con lo de siempre encendido, y Envases si se pide. */
  async function negocio(conEnvases: boolean): Promise<void> {
    await ds.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Botillería de pruebas', 'cascos-pruebas', 'botilleria', 'pyme', 'activo')
       ON CONFLICT (id) DO UPDATE SET plan = 'pyme'`,
      [TENANT_ID_PRUEBA],
    );
    await sembrarConfiguracionDePruebas(ds);
    const encendidos = modulosDesdeFlagsLegado({ stockActivo: true, emiteConSii: true });
    await ds.query(`UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`, [
      TENANT_ID_PRUEBA,
      JSON.stringify(conEnvases ? [...encendidos, 'envases_retornables'] : encendidos.filter((m) => m !== 'envases_retornables')),
    ]);
    app.get(VigenciaDelPlanCache).olvidarTodo();
  }

  /** Una caja con $10.000 y su turno abierto, y una cerveza con casco de $300. */
  async function cajaYCerveza(): Promise<{ caja: string; cerveza: string }> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja principal', tipo: 'caja', saldoInicial: 10_000 });
    expect(cuenta.status).toBe(201);
    const caja = (cuenta.body as { id: string }).id;
    expect((await http.post('/cierre-caja').send({ cuentaId: caja })).status).toBe(201);
    const producto = await http.post('/productos').send({ nombre: 'Cerveza 1 L', precio: 1990, tasaIva: '19' });
    expect(producto.status).toBe(201);
    const cerveza = (producto.body as { id: string }).id;
    await ds.query(`UPDATE catalogo_productos SET deposito_envase = 300 WHERE id = $1`, [cerveza]);
    return { caja, cerveza };
  }

  it('6 cascos sacan $1.800 de la caja, como devolución de garantía, y quedan en la bitácora', async () => {
    await negocio(true);
    const { caja, cerveza } = await cajaYCerveza();

    const r = await http
      .post(`/cuentas/${caja}/devoluciones-de-garantia`)
      .send({ productoId: cerveza, cantidad: 6, claveDeDevolucion: 'g-e2e' });

    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ monto: 1800, concepto: 'Devolución de garantía: 6 cascos de Cerveza 1 L' });
    const [fila]: Array<{ saldo: number }> = await ds.query(`SELECT saldo_actual AS saldo FROM tesoreria_cajas WHERE id = $1`, [caja]);
    expect(Number(fila.saldo)).toBe(8200);
    const filas: Array<{ detalle: string }> = await ds.query(
      `SELECT detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'caja.garantia-devuelta'`,
      [TENANT_ID_PRUEBA],
    );
    expect(filas).toHaveLength(1);
    expect(filas[0].detalle).toContain('$1.800');
  });

  it('con Envases apagado no se puede', async () => {
    await negocio(false);
    const { caja, cerveza } = await cajaYCerveza();

    const r = await http.post(`/cuentas/${caja}/devoluciones-de-garantia`).send({ productoId: cerveza, cantidad: 1 });

    expect((r.body as { code: string }).code).toBe('MODULO_APAGADO');
  });
});
