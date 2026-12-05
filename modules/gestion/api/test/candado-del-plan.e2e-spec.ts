/**
 * EL SERVIDOR HACE VALER EL PLAN Y LOS MÓDULOS ENCENDIDOS, contra Postgres real.
 *
 * Hasta el 24-10-2026 el `ModuloGuard` decidía solo con lo otorgado a la
 * persona: un módulo de Pyme otorgado a mano en un negocio Inicio entraba, uno
 * apagado en Configuración también, y el admin entraba a todo. El plan solo se
 * miraba al ENCENDER un módulo. Lo que se prueba acá es el token usado a mano
 * contra la API, con el negocio sembrado en `tenancy_tenants` con su plan y la
 * lista de módulos escrita directo en la base, que es justo lo que el guard de
 * antes no miraba.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';

/** Lo que tiene encendido cualquier negocio, más lo que pida cada caso. */
const NUCLEO = ['dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'gastos', 'config'];

/** El historial de una venta cualquiera, que es lo que pide cada ficha. */
const HISTORIAL = '/auditoria/venta/00000000-0000-4000-8000-00000000f001';

const PERIODO = 'desde=2026-08-01T00:00:00.000Z&hasta=2026-08-31T23:59:59.999Z';

interface CuerpoDeError {
  code?: string;
  message?: string;
  modulo?: string;
  planQueLoTrae?: string;
}

describe('El candado del plan (ModuloGuard) — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let ds: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    ds = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(ds);
    // El guard recuerda el plan y los módulos medio minuto, y acá se cambian
    // por SQL entre un test y otro.
    app.get(VigenciaDelPlanCache).olvidarTodo();
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** El negocio de las pruebas, con su plan y lo que tiene encendido. */
  async function negocio(plan: 'inicio' | 'raro', encendidos: string[]): Promise<void> {
    await ds.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado)
       VALUES ($1, 'Almacén de Pruebas', 'candado-pruebas', 'generico', $2, 'activo')
       ON CONFLICT (id) DO UPDATE SET plan = EXCLUDED.plan`,
      [TENANT_ID_PRUEBA, plan],
    );
    await ds.query(`UPDATE tenancy_configuraciones SET jsonb_modulos_activos = $2::jsonb WHERE tenant_id = $1`, [
      TENANT_ID_PRUEBA,
      JSON.stringify(encendidos),
    ]);
    app.get(VigenciaDelPlanCache).olvidarTodo();
  }

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];

  /** Una persona REAL con esos permisos: los del token no deciden, deciden los de la base. */
  async function como(permisos: { esAdmin?: boolean; modulos?: string[] }) {
    const token = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, permisos);
    const conCabeceras = (pedido: request.Test) =>
      pedido
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => conCabeceras(request(servidor()).get(url)),
      put: (url: string) => conCabeceras(request(servidor()).put(url)),
      post: (url: string) => conCabeceras(request(servidor()).post(url)),
    };
  }

  const error = (respuesta: { body: unknown }) => respuesta.body as CuerpoDeError;

  describe('el plan único trae todo el catálogo', () => {
    it('lo que antes era de Pyme, otorgado a la persona y encendido, entra', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes']);
      const encargado = await como({ modulos: ['ventas', 'reportes'] });

      expect((await encargado.get(`/reportes/ventas?${PERIODO}`)).status).toBe(200);
    });

    it('al admin le entra todo lo que el negocio tiene encendido', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes', 'pedidos', 'clientes', 'promociones']);
      const admin = await como({ esAdmin: true });

      for (const url of [`/reportes/ventas?${PERIODO}`, '/pedidos', '/promociones', '/productos', '/clientes', '/cuentas', '/gastos', '/inventario/stock', '/promociones/vigentes']) {
        expect({ url, status: (await admin.get(url)).status }).toEqual({ url, status: 200 });
      }
    });

    it('un plan que no se conoce no habilita nada: responde el error de plan', async () => {
      await negocio('raro', [...NUCLEO, 'reportes']);
      const admin = await como({ esAdmin: true });

      const respuesta = await admin.get(`/reportes/ventas?${PERIODO}`);

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_FUERA_DEL_PLAN');
    });
  });

  describe('lo que el negocio apagó en Configuración', () => {
    it('con el módulo apagado y otorgado a la persona: responde el error de apagado', async () => {
      await negocio('inicio', NUCLEO);
      const encargado = await como({ modulos: ['ventas', 'reportes'] });

      const respuesta = await encargado.get(`/reportes/ventas?${PERIODO}`);

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_APAGADO');
      expect(error(respuesta).message).toContain('El módulo Reportes está apagado en tu negocio');
      expect(error(respuesta).modulo).toBe('reportes');
    });

    it('el admin tampoco entra a lo apagado', async () => {
      await negocio('inicio', NUCLEO.filter((m) => m !== 'gastos'));
      const admin = await como({ esAdmin: true });

      const respuesta = await admin.get('/gastos');

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_APAGADO');
    });

    it('encendido, en el plan y otorgado: entra', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes']);
      const encargado = await como({ modulos: ['ventas', 'reportes'] });

      expect((await encargado.get(`/reportes/ventas?${PERIODO}`)).status).toBe(200);
    });

    it('apagarlo en Configuración se nota en el pedido siguiente, sin esperar el medio minuto', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes']);
      const admin = await como({ esAdmin: true });
      expect((await admin.get(`/reportes/ventas?${PERIODO}`)).status).toBe(200);

      const apagado = await admin.put('/configuracion/modulos').send({ claves: NUCLEO });
      expect(apagado.status).toBe(200);

      const despues = await admin.get(`/reportes/ventas?${PERIODO}`);
      expect(despues.status).toBe(403);
      expect(error(despues).code).toBe('MODULO_APAGADO');
    });

    it('la bitácora viene con el plan y no se apaga (24-10-2026)', async () => {
      await negocio('inicio', NUCLEO);
      const admin = await como({ esAdmin: true });
      expect((await admin.get('/auditoria')).status).toBe(200);

      await admin.put('/configuracion/modulos').send({ claves: NUCLEO });
      expect((await admin.get('/auditoria')).status).toBe(200);

      const encargado = await como({ modulos: ['ventas', 'auditoria'] });
      expect((await encargado.get(HISTORIAL)).status).toBe(200);
    });

    it('lo del contador entra en el plan único', async () => {
      await negocio('inicio', [...NUCLEO, 'libro_iva']);
      const admin = await como({ esAdmin: true });

      expect((await admin.get(`/reportes/libros?${PERIODO}`)).status).toBe(200);
    });
  });

  describe('lo que no se le dio a la persona', () => {
    it('encendido y en el plan, pero no otorgado: el error de siempre, con su código', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes']);
      const cajero = await como({ modulos: ['ventas'] });

      const respuesta = await cajero.get(`/reportes/ventas?${PERIODO}`);

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_NO_OTORGADO');
      expect(error(respuesta).message).toContain('Pídeselo al administrador');
    });
  });

  describe('el tablero del Resumen, que es de Reportes (/reportes/avanzado)', () => {
    it('un cajero con solo el Resumen ya no se lo baja', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes']);
      const cajero = await como({ modulos: ['dashboard', 'ventas'] });

      const respuesta = await cajero.get(`/reportes/avanzado?${PERIODO}`);

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_NO_OTORGADO');
      expect(error(respuesta).message).toContain('Reportes');
    });

    it('el administrador de un negocio con el tablero encendido sí', async () => {
      await negocio('inicio', [...NUCLEO, 'reportes']);
      const admin = await como({ esAdmin: true });

      const respuesta = await admin.get(`/reportes/avanzado?${PERIODO}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveProperty('clientesDormidos');
    });

  });

  describe('los productos de un negocio que apagó Stock', () => {
    const SIN_STOCK = NUCLEO.filter((m) => m !== 'inventario');
    const PRODUCTO = { nombre: 'Café de grano', precio: 3500, tasaIva: '19' };

    it('el administrador sigue cargando el producto nuevo desde Vender', async () => {
      // El catálogo es con lo que se vende, no el stock. Antes le andaba porque
      // el guard dejaba pasar al admin a todo; pidiendo solo Stock, el negocio
      // que lo apagó se quedaba sin poder crear ni corregir un producto.
      await negocio('inicio', SIN_STOCK);
      const admin = await como({ esAdmin: true });

      const creado = await admin.post('/productos').send(PRODUCTO);

      expect(creado.status).toBe(201);
    });

    it('y el cajero sin Stock otorgado sigue sin tocar el catálogo, como antes', async () => {
      await negocio('inicio', NUCLEO);
      const cajero = await como({ modulos: ['ventas', 'tesoreria', 'clientes'] });

      const respuesta = await cajero.post('/productos').send(PRODUCTO);

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_NO_OTORGADO');
    });

    it('lo del stock sí queda cerrado: con Stock apagado no hay stock que mirar', async () => {
      await negocio('inicio', SIN_STOCK);
      const admin = await como({ esAdmin: true });

      const respuesta = await admin.get('/inventario/stock');

      expect(respuesta.status).toBe(403);
      expect(error(respuesta).code).toBe('MODULO_APAGADO');
    });
  });
});
