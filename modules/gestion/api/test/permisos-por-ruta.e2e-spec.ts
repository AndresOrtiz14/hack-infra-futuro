/**
 * CADA RUTA PIDE EL PERMISO QUE DICE LA PANTALLA.
 *
 * El front y el servidor hablaban de cosas distintas. El front deja entrar a
 * Reportes con la clave `reportes` y a los libros del contador con `libro_iva`,
 * pero el servidor protegía TODO `/reportes` con `dashboard`, que es la clave
 * de la pantalla de inicio y la tiene cualquiera: un cajero con el Resumen se
 * bajaba por la API el margen de cada producto y los libros de compra y venta.
 * Lo mismo pasaba entre Pedidos, Rutas y las guías (los tres pedían `remitos`).
 *
 * Lo que se prueba acá es el token usado A MANO contra la API, que es el único
 * permiso de verdad: esconder el ítem del menú es comodidad, no seguridad.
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
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Permisos por ruta (ModuloGuard) — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    // `GET /configuracion` es una de las rutas que se prueban acá, y sin la
    // configuración sembrada contesta 404 aunque el permiso esté bien.
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /**
   * Un usuario REAL con esos módulos y nada más.
   *
   * Real y no un token firmado con permisos inventados: desde que la validación
   * lee los permisos de la base, un token inventado no prueba nada.
   */
  const comoUsuario = (modulos: string[]) => async (url: string) => {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos });
    // `getHttpServer()` devuelve `any`; se tipa acá para no dejar avisos nuevos.
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    return request(servidor)
      .get(url)
      .set('X-Tenant', entorno.tenantId)
      .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
      .set('Authorization', `Bearer ${token}`);
  };

  /** Un período cualquiera, del formato que manda el front. */
  const PERIODO = 'desde=2026-08-01T00:00:00.000Z&hasta=2026-08-31T23:59:59.999Z';

  describe('Reportes, el Resumen y los libros del contador', () => {
    it('el que solo tiene el Resumen NO se baja el libro de IVA', async () => {
      const respuesta = await comoUsuario(['dashboard'])(`/reportes/libros?${PERIODO}`);

      expect(respuesta.status).toBe(403);
      // El mensaje nombra el módulo COMO LO NOMBRA EL CATÁLOGO, que es como lo
      // ve el admin en Usuarios al otorgarlo. Con la clave del código
      // ("libro_iva") el cliente leía algo que no podía cruzar con ninguna
      // pantalla.
      const { message } = respuesta.body as { message?: string };
      expect(message).toContain('Para el contador');
      expect(message).not.toContain('libro_iva');
    });

    it('el que solo tiene el Resumen tampoco entra a Reportes', async () => {
      expect((await comoUsuario(['dashboard'])(`/reportes/ventas?${PERIODO}`)).status).toBe(403);
      expect((await comoUsuario(['dashboard'])(`/reportes/comisiones?${PERIODO}`)).status).toBe(403);
    });

    it('el que tiene Reportes entra a Reportes', async () => {
      expect((await comoUsuario(['reportes'])(`/reportes/ventas?${PERIODO}`)).status).toBe(200);
      expect((await comoUsuario(['reportes'])(`/reportes/comisiones?${PERIODO}`)).status).toBe(200);
    });

    /**
     * La lista completa de productos del período se baja a Excel desde la misma
     * pantalla, y trae lo vendido y el costo de cada cosa: pide la MISMA clave
     * que el reporte que la muestra. Es ruta nueva, y una ruta nueva que reparte
     * los números del negocio sin su guardia es justo la que nadie nota.
     */
    it('bajar todos los productos pide lo mismo que la pantalla que los muestra', async () => {
      expect((await comoUsuario(['reportes'])(`/reportes/ventas/productos?${PERIODO}`)).status).toBe(200);
      expect((await comoUsuario(['dashboard'])(`/reportes/ventas/productos?${PERIODO}`)).status).toBe(403);
    });

    /**
     * NADIE PIERDE EL CIERRE DE MES.
     *
     * El botón que baja los libros vive en la pantalla Reportes y el front lo
     * muestra mirando los módulos del NEGOCIO, no los de la persona. Si la ruta
     * pidiera `libro_iva` a secas, el que hoy se los manda al contador —que
     * tiene `reportes`, porque sin eso no entra a esa pantalla— apretaría un
     * botón a la vista y se comería un 403.
     */
    it('el que hoy baja los libros para el contador los sigue bajando', async () => {
      expect((await comoUsuario(['reportes'])(`/reportes/libros?${PERIODO}`)).status).toBe(200);
    });

    it('y el permiso fino sirve solo: con los libros no hace falta Reportes entero', async () => {
      expect((await comoUsuario(['libro_iva'])(`/reportes/libros?${PERIODO}`)).status).toBe(200);
      expect((await comoUsuario(['libro_iva'])(`/reportes/ventas?${PERIODO}`)).status).toBe(403);
    });

    it('el tablero lo llama el RESUMEN, pero es de Reportes, no del Resumen', async () => {
      // Con `dashboard`, que lo tiene todo el mundo, un cajero se bajaba la
      // comparación, el ranking de vendedores y los clientes dormidos. Desde el
      // 24-10-2026 el tablero es parte de Reportes.
      expect((await comoUsuario(['dashboard'])(`/reportes/avanzado?${PERIODO}`)).status).toBe(403);
      expect((await comoUsuario(['dashboard', 'reportes'])(`/reportes/avanzado?${PERIODO}`)).status).toBe(200);
    });

    it('quien tenía el Tablero avanzado guardado de antes entra con Reportes', async () => {
      // Una lista guardada antes de migrar, o por una réplica vieja: la clave
      // vieja se lee como la del módulo junto.
      expect((await comoUsuario(['dashboard_avanzado'])(`/reportes/avanzado?${PERIODO}`)).status).toBe(200);
    });
  });

  describe('Pedidos y reparto, y las guías', () => {
    it('las guías ya no traen puestos los pedidos ni el reparto', async () => {
      expect((await comoUsuario(['remitos'])('/pedidos')).status).toBe(403);
      expect((await comoUsuario(['remitos'])('/rutas?fecha=2026-08-01')).status).toBe(403);
    });

    it('los pedidos y las rutas son un solo módulo desde el 24-10-2026', async () => {
      expect((await comoUsuario(['pedidos'])('/pedidos')).status).toBe(200);
      expect((await comoUsuario(['pedidos'])('/rutas?fecha=2026-08-01')).status).toBe(200);
      // Y quien tenía guardado solo Rutas de reparto entra igual a los dos.
      expect((await comoUsuario(['rutas'])('/rutas?fecha=2026-08-01')).status).toBe(200);
      expect((await comoUsuario(['rutas'])('/pedidos')).status).toBe(200);
    });
  });

  describe('El salón del restaurant salió de HiGestio', () => {
    it('sus rutas ya no existen, ni para el administrador', async () => {
      // El restaurant es un sistema aparte desde el 19-10-2026. Que contesten
      // 404 y no 403 es lo que dice que se fueron, y no que quedaron cerradas.
      expect((await comoUsuario(['ventas'])('/salon/mesas')).status).toBe(404);
      expect((await comoUsuario(['ventas'])('/salon/menu')).status).toBe(404);
    });
  });

  /**
   * QUE LA CLAVE ANGOSTA ALCANCE PARA TRABAJAR.
   *
   * Que la pantalla abra no sirve de nada si lo que carga adentro rebota. El
   * que arma pedidos abría su pantalla y el panel de agregar quedaba vacío porque
   * el catálogo pedía `inventario` o `ventas`; el repartidor con `rutas` veía
   * "Cliente" en cada parada. Estas son las rutas COMPAÑERAS de cada pantalla.
   */
  describe('La pantalla que abre con la clave nueva puede trabajar', () => {
    it('el que toma pedidos elige cliente y producto', async () => {
      expect((await comoUsuario(['pedidos'])('/clientes')).status).toBe(200);
      expect((await comoUsuario(['pedidos'])('/productos')).status).toBe(200);
    });

    it('el que arma la hoja de ruta ve el nombre de cada parada', async () => {
      expect((await comoUsuario(['pedidos'])('/clientes')).status).toBe(200);
    });

    it('el panadero ve el catálogo', async () => {
      expect((await comoUsuario(['produccion'])('/productos')).status).toBe(200);
    });

    /**
     * Que la cáscara sea libre no abre el catálogo: lo que se soltó es la barra
     * de arriba, no las pantallas.
     */
    it('soltar la cáscara no le abre el catálogo a cualquiera', async () => {
      expect((await comoUsuario(['tesoreria'])('/productos')).status).toBe(403);
      expect((await comoUsuario(['tesoreria'])('/clientes')).status).toBe(403);
    });
  });

  describe('Cambiar precios y Producción', () => {
    it('cambiar precios es parte de Stock desde el 24-10-2026', async () => {
      expect((await comoUsuario(['ventas'])('/productos/precios')).status).toBe(403);
      expect((await comoUsuario(['inventario'])('/productos/precios')).status).toBe(200);
      // Quien tenía guardado el Precio del día no lo pierde.
      expect((await comoUsuario(['precio_dia'])('/productos/precios')).status).toBe(200);
    });

    it('la horneada del panadero tiene su propio módulo', async () => {
      expect((await comoUsuario(['inventario'])(`/inventario/produccion?${PERIODO}`)).status).toBe(403);
      expect((await comoUsuario(['produccion'])(`/inventario/produccion?${PERIODO}`)).status).toBe(200);
    });
  });
});
