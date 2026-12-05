/**
 * VARIOS LOCALES, DE PUNTA A PUNTA (24-10-2026).
 *
 * Lo que tiene que ser cierto cuando un negocio trabaja en más de un local:
 *
 *  - reabrir un local le abre la ficha a lo que se creó mientras estuvo
 *    cerrado;
 *  - el código SII del local lo cambia un administrador o con su clave;
 *  - los cierres de caja se ven por local, y el administrador en "Todos los
 *    locales" los ve todos con el nombre de cada uno;
 *  - y lo que se fue sumando después (ver cada `describe`).
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

interface Rechazo {
  code: string;
  message: string;
}

const cuerpo = <T>(r: request.Response): T => r.body as T;

describe('Varios locales — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let base: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(base);
    await base.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
       VALUES ($1, 'Almacén de pruebas', 'pruebas-varios-locales', 'botilleria', 'inicio', 'activo', 9)
       ON CONFLICT (id) DO UPDATE SET plan = 'inicio', estado = 'activo', sucursales_adicionales = 9`,
      [TENANT_ID_PRUEBA],
    );
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];

  /** Un pedido con el token y el local que se digan (sin local = como venga en el token). */
  const como = (token: string, local?: string) => {
    const armar = (r: request.Test) => {
      const conToken = r.set('X-Tenant', TENANT_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
      return local === undefined ? conToken : conToken.set('X-Sucursal', local);
    };
    return {
      get: (url: string) => armar(request(servidor()).get(url)),
      post: (url: string) => armar(request(servidor()).post(url)),
      patch: (url: string) => armar(request(servidor()).patch(url)),
      put: (url: string) => armar(request(servidor()).put(url)),
    };
  };

  /** El administrador parado en un local, o en "Todos los locales". */
  const admin = (local: string) => como(firmarTokenDePruebas(TENANT_ID_PRUEBA), local);

  async function abrirLocal(nombre: string): Promise<string> {
    const r = await http.post('/sucursales').send({ nombre });
    expect(r.status).toBe(201);
    return cuerpo<{ id: string }>(r).id;
  }

  async function crearProducto(nombre: string): Promise<string> {
    const r = await http.post('/productos').send({ nombre, precio: 1000, tasaIva: '19' });
    expect(r.status).toBe(201);
    return cuerpo<{ id: string }>(r).id;
  }

  const fichasEn = async (local: string): Promise<Array<{ productoId: string; cantidad: number }>> =>
    cuerpo<Array<{ productoId: string; cantidad: number }>>(await admin(local).get('/inventario/stock'));

  describe('reabrir un local', () => {
    it('le abre la ficha en 0 a lo que se creó mientras estuvo cerrado, sin tocar lo que ya tenía', async () => {
      const norte = await abrirLocal('Norte');
      const viejo = await crearProducto('Coca 1,5');
      expect((await admin(norte).post(`/inventario/stock/${viejo}/entrada`).send({ cantidad: 6, motivo: 'compra' })).status).toBe(201);
      expect((await http.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true })).status).toBe(200);

      const nuevo = await crearProducto('Fanta 1,5');
      const antes: unknown[] = await base.query(
        `SELECT 1 FROM inventario_stocks WHERE sucursal_id = $1 AND producto_id = $2`,
        [norte, nuevo],
      );
      expect(antes).toHaveLength(0);

      expect((await http.patch(`/sucursales/${norte}/abrir`).send({})).status).toBe(200);

      const fichas = await fichasEn(norte);
      expect(fichas.find((f) => f.productoId === nuevo)?.cantidad).toBe(0);
      expect(fichas.find((f) => f.productoId === viejo)?.cantidad).toBe(6);
    });
  });

  describe('el código SII del local', () => {
    it('quien tiene Configuración sin ser administrador no lo cambia sin la clave de uno, y con ella queda en la bitácora', async () => {
      await conClaveDeAdminE2E(app);
      const norte = await abrirLocal('Norte');
      const encargado = como(await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['config'] }), SUCURSAL_ID_PRUEBA);

      const sinClave = await encargado.patch(`/sucursales/${norte}`).send({ codigoSii: '81234567' });
      expect(sinClave.status).toBe(409);
      expect(cuerpo<Rechazo>(sinClave).code).toBe('CODIGO_SII_PIDE_CLAVE');

      const malaClave = await encargado.patch(`/sucursales/${norte}`).send({ codigoSii: '81234567', claveAdmin: 'no-es' });
      expect(cuerpo<Rechazo>(malaClave).code).toBe('CLAVE_INCORRECTA');

      // El nombre sí lo corrige sin clave.
      expect((await encargado.patch(`/sucursales/${norte}`).send({ nombre: 'Norte Plaza' })).status).toBe(200);

      const conClave = await encargado
        .patch(`/sucursales/${norte}`)
        .send({ codigoSii: '81234567', claveAdmin: CLAVE_DE_ADMIN_E2E });
      expect(conClave.status).toBe(200);

      const [fila]: Array<{ codigo_sii: string }> = await base.query(
        `SELECT codigo_sii FROM tenancy_sucursales WHERE id = $1`,
        [norte],
      );
      expect(fila.codigo_sii).toBe('81234567');
      const bitacora: Array<{ detalle: string }> = await base.query(
        `SELECT detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'local.corregido' ORDER BY occurred_on`,
        [TENANT_ID_PRUEBA],
      );
      expect(bitacora.map((b) => b.detalle).pop()).toContain('con clave de administrador');
    });
  });

  describe('los cierres de caja', () => {
    async function cajaDe(local: string): Promise<string> {
      const cuentas = cuerpo<Array<{ id: string; tipo: string; sucursalId: string | null }>>(
        await admin(local).get('/cuentas'),
      );
      const caja = cuentas.find((c) => c.tipo === 'caja' && c.sucursalId === local);
      if (caja !== undefined) return caja.id;
      // La casa matriz de pruebas no pasa por el alta del negocio, que es la
      // que le siembra su caja: se le crea una.
      const nueva = await admin(local).post('/cuentas').send({ nombre: 'Caja', tipo: 'caja' });
      expect(nueva.status).toBe(201);
      return cuerpo<{ id: string }>(nueva).id;
    }

    it('quien tiene Caja ve los de su local; el administrador en "Todos los locales" los ve todos, con el nombre del local', async () => {
      const norte = await abrirLocal('Norte');
      for (const local of [SUCURSAL_ID_PRUEBA, norte]) {
        const r = await admin(local).post('/cierre-caja').send({ cuentaId: await cajaDe(local) });
        expect(r.status).toBe(201);
      }
      const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['tesoreria'] });
      await base.query(`UPDATE identidad_usuarios SET sucursal_id = $1 WHERE id = (
        SELECT id FROM identidad_usuarios WHERE tenant_id = $2 AND es_admin = false ORDER BY username LIMIT 1)`, [
        SUCURSAL_ID_PRUEBA,
        TENANT_ID_PRUEBA,
      ]);
      // El token del cajero no trae local: el middleware lo deja en la casa
      // matriz (no es administrador), aunque pida Norte.
      const delCajero = cuerpo<Array<{ sucursalId: string }>>(await como(cajero, norte).get('/cierre-caja'));
      expect(delCajero.map((c) => c.sucursalId)).toEqual([SUCURSAL_ID_PRUEBA]);

      const todos = cuerpo<Array<{ sucursalId: string; local: string | null }>>(
        await admin('consolidado').get('/cierre-caja'),
      );
      expect(todos).toHaveLength(2);
      expect(todos.map((c) => c.local).sort()).toEqual(['Casa matriz', 'Norte'].sort());

      // El detalle de un cierre de otro local tampoco se lee.
      const deNorte = todos.find((c) => c.sucursalId === norte) as unknown as { id: string };
      expect((await como(cajero, norte).get(`/cierre-caja/${deNorte.id}`)).status).toBe(404);
    });
  });
  describe('apagar un producto en un local', () => {
    it('no aparece en el mostrador ni en el conteo de ese local, su stock se conserva y se vuelve a prender', async () => {
      const norte = await abrirLocal('Norte');
      const coca = await crearProducto('Coca 1,5');
      expect((await admin(norte).post(`/inventario/stock/${coca}/entrada`).send({ cantidad: 9, motivo: 'compra' })).status).toBe(201);

      const apagar = await http.put(`/inventario/donde-se-vende/${coca}`).send({ sucursalId: norte, seVende: false });
      expect(apagar.status).toBe(200);

      const cajeroNorte = como(await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { esAdmin: true }), norte);
      expect(cuerpo<{ productoIds: string[] }>(await cajeroNorte.get('/inventario/donde-se-vende/apagados-aqui')).productoIds).toEqual([coca]);
      expect(cuerpo<{ productoIds: string[] }>(await http.get('/inventario/donde-se-vende/apagados-aqui')).productoIds).toEqual([]);

      const locales = cuerpo<Array<{ sucursalId: string; seVende: boolean; cantidad: number | null }>>(
        await http.get(`/inventario/donde-se-vende/${coca}`),
      );
      expect(locales.find((l) => l.sucursalId === norte)).toMatchObject({ seVende: false, cantidad: 9 });
      expect(locales.find((l) => l.sucursalId === SUCURSAL_ID_PRUEBA)).toMatchObject({ seVende: true });

      // Un movimiento de stock en Norte no lo vuelve a prender.
      expect((await admin(norte).post(`/inventario/stock/${coca}/entrada`).send({ cantidad: 1, motivo: 'compra' })).status).toBe(201);
      expect(cuerpo<{ productoIds: string[] }>(await cajeroNorte.get('/inventario/donde-se-vende/apagados-aqui')).productoIds).toEqual([coca]);

      expect((await http.put(`/inventario/donde-se-vende/${coca}`).send({ sucursalId: norte, seVende: true })).status).toBe(200);
      expect(cuerpo<{ productoIds: string[] }>(await cajeroNorte.get('/inventario/donde-se-vende/apagados-aqui')).productoIds).toEqual([]);
      expect((await fichasEn(norte)).find((f) => f.productoId === coca)?.cantidad).toBe(10);

      const bitacora: Array<{ detalle: string }> = await base.query(
        `SELECT detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'producto.locales' ORDER BY occurred_on`,
        [TENANT_ID_PRUEBA],
      );
      expect(bitacora.map((b) => b.detalle)).toEqual(['Dejó de vender el producto en Norte', 'Volvió a vender el producto en Norte']);
    });
  });
  describe('lo apagado en un local, en el servidor (revisión del 24-10)', () => {
    async function boletaCon(local: string, productoId: string) {
      const quien = admin(local);
      const cliente = cuerpo<{ id: string }>(await quien.post('/clientes').send({ nombre: 'Cliente de mostrador' })).id;
      const borrador = await quien
        .post('/ventas')
        .send({ tipoDocumento: 'boleta', clienteId: cliente, fecha: '2026-10-20T12:00:00.000Z', formaPago: 'contado' });
      expect(borrador.status).toBe(201);
      const ventaId = cuerpo<{ id: string }>(borrador).id;
      const linea = await quien
        .post(`/ventas/${ventaId}/lineas`)
        .send({ linea: { productoId, descripcion: 'Coca 1,5', cantidad: 1, precioUnitario: 1000, tasaIva: '19' } });
      expect(linea.status).toBe(201);
      return quien.post(`/ventas/${ventaId}/emitir`);
    }

    it('no deja vender lo apagado en ese local, y en los demás sí', async () => {
      const norte = await abrirLocal('Norte');
      const coca = await crearProducto('Coca 1,5');
      expect((await http.put(`/inventario/donde-se-vende/${coca}`).send({ sucursalId: norte, seVende: false })).status).toBe(200);

      const enNorte = await boletaCon(norte, coca);
      expect(enNorte.status).toBe(409);
      expect(cuerpo<Rechazo>(enNorte)).toMatchObject({ code: 'PRODUCTO_APAGADO_EN_ESTE_LOCAL' });
      expect(cuerpo<{ message: string }>(enNorte).message).toContain('Coca 1,5 no se vende en este local');

      expect((await boletaCon(SUCURSAL_ID_PRUEBA, coca)).status).toBe(201);
    });
  });

  describe('una persona en más de un local', () => {
    const CLAVE = 'pz7vk2qa-mesón';
    const entrar = async (username: string) => {
      const r = await request(servidor()).post('/auth/login').set('X-Tenant', TENANT_ID_PRUEBA).send({ username, password: CLAVE });
      expect(r.status).toBe(200);
      return cuerpo<{ accessToken: string }>(r).accessToken;
    };

    it('elige en cuál trabaja con el selector, sin volver a entrar, y no ve "Todos los locales"', async () => {
      const norte = await abrirLocal('Norte');
      const sur = await abrirLocal('Sur');
      const alta = await http
        .post('/usuarios')
        .send({ username: 'maria', password: CLAVE, modulos: ['ventas'], sucursalId: SUCURSAL_ID_PRUEBA, otrosLocales: [norte] });
      expect(alta.status).toBe(201);
      const token = await entrar('maria');

      const enElPrincipal = cuerpo<{ sucursalId: string; puedeElegir: boolean; puedeVerTodos: boolean; disponibles: Array<{ id: string }> }>(
        await como(token).get('/sucursales/activa'),
      );
      expect(enElPrincipal).toMatchObject({ sucursalId: SUCURSAL_ID_PRUEBA, puedeElegir: true, puedeVerTodos: false });
      expect(enElPrincipal.disponibles.map((d) => d.id).sort()).toEqual([SUCURSAL_ID_PRUEBA, norte].sort());

      expect(cuerpo<{ sucursalId: string }>(await como(token, norte).get('/sucursales/activa')).sucursalId).toBe(norte);
      // Sur no es suyo, y "Todos los locales" tampoco: queda en el principal.
      expect(cuerpo<{ sucursalId: string }>(await como(token, sur).get('/sucursales/activa')).sucursalId).toBe(SUCURSAL_ID_PRUEBA);
      expect(cuerpo<{ alcance: string }>(await como(token, 'consolidado').get('/sucursales/activa')).alcance).toBe('una');
    });

    it('sumarle un local no le cierra la sesión; quitárselo sí', async () => {
      const norte = await abrirLocal('Norte');
      const alta = await http.post('/usuarios').send({ username: 'maria', password: CLAVE, modulos: ['ventas'], sucursalId: SUCURSAL_ID_PRUEBA });
      const id = cuerpo<{ id: string }>(alta).id;
      const token = await entrar('maria');
      await new Promise((listo) => setTimeout(listo, 1100));

      expect((await http.patch(`/usuarios/${id}`).send({ otrosLocales: [norte] })).status).toBe(200);
      expect((await como(token).get('/auth/me')).status).toBe(200);
      const lista = cuerpo<Array<{ id: string; otrosLocales: string[] }>>(await http.get('/usuarios'));
      expect(lista.find((u) => u.id === id)?.otrosLocales).toEqual([norte]);

      // Al volver a entrar ya puede pasar a Norte.
      const nueva = await entrar('maria');
      expect(cuerpo<{ sucursalId: string }>(await como(nueva, norte).get('/sucursales/activa')).sucursalId).toBe(norte);

      await new Promise((listo) => setTimeout(listo, 1100));
      expect((await http.patch(`/usuarios/${id}`).send({ otrosLocales: [] })).status).toBe(200);
      expect((await como(nueva).get('/auth/me')).status).toBe(401);
    });

    it('no se cierra un local donde alguien lo tiene como uno de sus otros locales', async () => {
      const norte = await abrirLocal('Norte');
      await http.post('/usuarios').send({ username: 'maria', password: CLAVE, sucursalId: SUCURSAL_ID_PRUEBA, otrosLocales: [norte] });

      const cerrar = await http.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true });
      expect(cerrar.status).toBe(409);
      expect(cuerpo<Rechazo>(cerrar).code).toBe('SUCURSAL_CON_PERSONAS_ASIGNADAS');
    });
  });

  describe('las personas ya no se cuentan por local (08-11-2026)', () => {
    it('todas las personas del negocio pueden trabajar en un mismo local, hasta el tope del negocio', async () => {
      await base.query(`UPDATE tenancy_tenants SET sucursales_adicionales = 1, usuarios_adicionales = 5 WHERE id = $1`, [TENANT_ID_PRUEBA]);
      const norte = await abrirLocal('Norte');
      // 2 del plan, 2 de la sucursal adicional y 5 sueltas: 9, y el usuario de las pruebas ya ocupa una.
      for (let i = 0; i < 8; i++) {
        const r = await http.post('/usuarios').send({ username: `norte${i}`, password: 'pz7vk2qa-mesón', sucursalId: norte });
        expect(r.status).toBe(201);
      }
      const otra = await http.post('/usuarios').send({ username: 'norte8', password: 'pz7vk2qa-mesón', sucursalId: norte });
      expect(otra.status).toBe(409);
      expect(cuerpo<Rechazo>(otra).code).toBe('LIMITE_DE_PLAN_ALCANZADO');
    });

    it('quitar los adicionales no obliga a cerrar nada: lo abierto sigue abierto', async () => {
      await abrirLocal('Norte');
      await base.query(`UPDATE tenancy_tenants SET sucursales_adicionales = 0 WHERE id = $1`, [TENANT_ID_PRUEBA]);

      const locales = cuerpo<Array<{ activa: boolean }>>(await http.get('/sucursales'));
      expect(locales.filter((l) => l.activa)).toHaveLength(2);
    });
  });
  describe('llevar plata de un local a otro', () => {
    async function cajaDelLocal(local: string): Promise<string> {
      const cuentas = cuerpo<Array<{ id: string; tipo: string; sucursalId: string | null }>>(await admin(local).get('/cuentas'));
      const caja = cuentas.find((c) => c.tipo === 'caja' && c.sucursalId === local);
      if (caja !== undefined) return caja.id;
      const nueva = await admin(local).post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
      return cuerpo<{ id: string }>(nueva).id;
    }

    it('es un solo movimiento con el local de cada lado, pide la clave de un administrador y queda en la bitácora', async () => {
      await conClaveDeAdminE2E(app);
      const norte = await abrirLocal('Norte');
      const centro = await cajaDelLocal(SUCURSAL_ID_PRUEBA);
      const cajaNorte = await cajaDelLocal(norte);
      await base.query(`UPDATE tesoreria_cajas SET saldo_actual = 80000 WHERE id = $1`, [centro]);
      const cajero = como(await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['tesoreria'] }), SUCURSAL_ID_PRUEBA);
      const pedido = { origenId: centro, destinoId: cajaNorte, monto: 30000, motivo: 'Sencillo para el Norte' };

      const otras = cuerpo<Array<{ id: string; local: string }>>(await cajero.get('/cuentas/cajas-de-otros-locales'));
      expect(otras.map((c) => [c.id, c.local])).toEqual([[cajaNorte, 'Norte']]);

      const sinClave = await cajero.post('/cuentas/entre-locales').send({ ...pedido, claveAdmin: '' });
      expect(cuerpo<Rechazo>(sinClave).code).toBe('PLATA_ENTRE_LOCALES_PIDE_CLAVE');
      const mala = await cajero.post('/cuentas/entre-locales').send({ ...pedido, claveAdmin: 'no-es' });
      expect(cuerpo<Rechazo>(mala).code).toBe('CLAVE_INCORRECTA');
      // Parado en el Centro no se saca de la caja del Norte.
      const alReves = await cajero
        .post('/cuentas/entre-locales')
        .send({ ...pedido, origenId: cajaNorte, destinoId: centro, claveAdmin: CLAVE_DE_ADMIN_E2E });
      expect(cuerpo<Rechazo>(alReves).code).toBe('PLATA_ENTRE_LOCALES_INVALIDA');

      const hecho = await cajero.post('/cuentas/entre-locales').send({ ...pedido, claveAdmin: CLAVE_DE_ADMIN_E2E });
      expect(hecho.status).toBe(201);
      // A ciegas para quien no es administrador.
      expect(cuerpo<{ saldoOrigen: number | null }>(hecho).saldoOrigen).toBeNull();

      const movimientos: Array<{ cuenta_id: string; delta: number; sucursal_id: string; medio_pago: string }> = await base.query(
        `SELECT cuenta_id, delta, sucursal_id, medio_pago FROM tesoreria_movimientos_caja
          WHERE tenant_id = $1 AND referencia_id LIKE 'entre-locales:%' ORDER BY delta`,
        [TENANT_ID_PRUEBA],
      );
      expect(movimientos).toEqual([
        { cuenta_id: centro, delta: -30000, sucursal_id: SUCURSAL_ID_PRUEBA, medio_pago: 'efectivo' },
        { cuenta_id: cajaNorte, delta: 30000, sucursal_id: norte, medio_pago: 'efectivo' },
      ]);
      const [bitacora]: Array<{ detalle: string }> = await base.query(
        `SELECT detalle FROM identidad_auditoria WHERE tenant_id = $1 AND que = 'caja.entre-locales'`,
        [TENANT_ID_PRUEBA],
      );
      expect(bitacora.detalle).toBe('Llevó $30.000 de Casa matriz a Norte con clave de administrador: Sencillo para el Norte');
    });

    it('la transferencia general hecha desde "Todos los locales" queda con el local de cada caja', async () => {
      const norte = await abrirLocal('Norte');
      const centro = await cajaDelLocal(SUCURSAL_ID_PRUEBA);
      const cajaNorte = await cajaDelLocal(norte);
      await base.query(`UPDATE tesoreria_cajas SET saldo_actual = 5000 WHERE id = $1`, [centro]);

      const r = await admin('consolidado')
        .post('/cuentas/transferencias')
        .send({ origenId: centro, destinoId: cajaNorte, monto: 1000, motivo: 'Prueba de traspaso' });
      expect(r.status).toBe(201);

      const filas: Array<{ sucursal_id: string | null }> = await base.query(
        `SELECT sucursal_id FROM tesoreria_movimientos_caja WHERE tenant_id = $1 AND referencia_id LIKE 'levantada:%' ORDER BY delta`,
        [TENANT_ID_PRUEBA],
      );
      expect(filas.map((f) => f.sucursal_id)).toEqual([SUCURSAL_ID_PRUEBA, norte]);
    });
  });

  describe('compras y fiado con su local', () => {
    it('la compra guarda el local donde se cargó y Compras se ve por local', async () => {
      const norte = await abrirLocal('Norte');
      const coca = await crearProducto('Coca 1,5');
      const proveedor = cuerpo<{ id: string }>(
        await http.post('/proveedores').send({ nombre: 'Distribuidora Sur', rut: '76.111.111-6' }),
      ).id;
      const factura = (numero: string) => ({
        proveedorId: proveedor,
        fecha: '2026-10-20',
        numeroDocumento: numero,
        tipoDocumento: 'factura',
        items: [{ productoId: coca, descripcion: 'Coca 1,5', cantidad: 6, precioUnitario: 800, tasaIva: '19' }],
      });
      const enNorte = await admin(norte).post('/facturas-compra').send(factura('100'));
      expect(enNorte.status).toBe(201);
      const enCentro = await admin(SUCURSAL_ID_PRUEBA).post('/facturas-compra').send(factura('101'));
      expect(enCentro.status).toBe(201);

      const filas: Array<{ numero_documento: string; sucursal_id: string }> = await base.query(
        `SELECT numero_documento, sucursal_id FROM compras_facturas WHERE tenant_id = $1 ORDER BY numero_documento`,
        [TENANT_ID_PRUEBA],
      );
      expect(filas).toEqual([
        { numero_documento: '100', sucursal_id: norte },
        { numero_documento: '101', sucursal_id: SUCURSAL_ID_PRUEBA },
      ]);
      const numeros = async (local: string) =>
        cuerpo<Array<{ numeroDocumento: string }>>(await admin(local).get(`/facturas-compra?proveedorId=${proveedor}`))
          .map((f) => f.numeroDocumento)
          .sort();
      expect(await numeros(norte)).toEqual(['100']);
      expect(await numeros('consolidado')).toEqual(['100', '101']);
    });
    it('cada movimiento del fiado guarda su local, y la lista de deudores se ve por local', async () => {
      await conClaveDeAdminE2E(app);
      const norte = await abrirLocal('Norte');
      const cliente = async (nombre: string) => cuerpo<{ id: string }>(await http.post('/clientes').send({ nombre })).id;
      const rosa = await cliente('Rosa');
      const pedro = await cliente('Pedro');
      const fiar = (local: string, clienteId: string) =>
        admin(local).post(`/cuentas-corrientes/${clienteId}/cargos`).send({ monto: 5000, clave: CLAVE_DE_ADMIN_E2E });
      expect((await fiar(norte, rosa)).status).toBe(201);
      expect((await fiar(SUCURSAL_ID_PRUEBA, pedro)).status).toBe(201);

      const filas: Array<{ sucursal_id: string }> = await base.query(
        `SELECT m.sucursal_id FROM tesoreria_movimientos_cta_cte m
           JOIN tesoreria_cuentas_corrientes cc ON cc.id = m.cuenta_corriente_id
          WHERE cc.cliente_id = $1`,
        [rosa],
      );
      expect(filas.map((f) => f.sucursal_id)).toEqual([norte]);

      const deudores = async (local: string) =>
        cuerpo<{ deudores: Array<{ clienteId: string; fiadoEn: string[] }> }>(
          await admin(local).get('/cuentas-corrientes/deudores'),
        ).deudores;
      expect((await deudores(norte)).map((d) => d.clienteId)).toEqual([rosa]);
      const todos = await deudores('consolidado');
      expect(todos.map((d) => d.clienteId).sort()).toEqual([rosa, pedro].sort());
      expect(todos.find((d) => d.clienteId === rosa)?.fiadoEn).toEqual([norte]);
    });
  });
});
