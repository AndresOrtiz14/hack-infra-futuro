/**
 * TRASPASO ENTRE LOCALES (punto 4b), de punta a punta, con dos locales.
 *
 * Lo que se prueba es lo que el comerciante tiene que poder creer:
 *  - lo enviado sale del origen y queda "en camino", visible en "Todos los
 *    locales", hasta que se recibe;
 *  - lo que no llegó queda como merma del destino ("faltó en el traspaso"),
 *    con aviso al administrador y en la bitácora;
 *  - anular antes de recibir devuelve la mercadería al origen;
 *  - recibir dos veces (o a la vez) no duplica;
 *
 * y las cuatro trampas de la nota, cada una con su prueba:
 *  1. escribir con el local del request (el admin parado en un tercer local o
 *     en "Todos los locales");
 *  2. recibir dos veces;
 *  3. producto sin ficha en el destino;
 *  4. token viejo después de cambiar el local de la persona.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  CLAVE_DE_ADMIN_E2E,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { RegistrarEntradaStockUseCase } from '@modules/inventario/application/registrar-entrada-stock.use-case';

const CENTRO = SUCURSAL_ID_PRUEBA;

interface LineaLeida {
  numeroLinea: number;
  productoId: string;
  enviada: number;
  recibida: number | null;
}
interface TraspasoLeido {
  id: string;
  numero: number;
  estado: string;
  origen: { id: string; nombre: string | null };
  destino: { id: string; nombre: string | null };
  lineas: LineaLeida[];
}
interface Respuesta {
  resultado: 'hecho' | 'ya-estaba';
  traspaso: TraspasoLeido;
}

const cuerpo = <T>(r: request.Response): T => r.body as T;

describe('Traspaso entre locales — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let base: DataSource;
  let norte: string;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await base.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
       VALUES ($1, 'Almacén de pruebas', 'pruebas-traspasos', 'botilleria', 'inicio', 'activo', 9)
       ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
      [TENANT_ID_PRUEBA],
    );
    const abierto = await http.post('/sucursales').send({ nombre: 'Norte' });
    expect(abierto.status).toBe(201);
    norte = cuerpo<{ id: string }>(abierto).id;
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];

  /** El administrador de pruebas parado en otro local, o en "Todos los locales". */
  function adminEn(sucursal: string) {
    const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
    const con = (r: request.Test) =>
      r.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', sucursal).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => con(request(servidor()).get(url)),
      post: (url: string) => con(request(servidor()).post(url)),
    };
  }

  /** Una persona de verdad (no admin), con su local, que entra con su clave. */
  async function persona(username: string, sucursalId: string): Promise<{ id: string; token: string }> {
    const alta = await http
      .post('/usuarios')
      .send({ username, password: 'pz7vk2qa-mesón', modulos: ['inventario'], sucursalId });
    expect(alta.status).toBe(201);
    const sesion = await request(servidor())
      .post('/auth/login')
      .set('X-Tenant', TENANT_ID_PRUEBA)
      .send({ username, password: 'pz7vk2qa-mesón' });
    expect(sesion.status).toBe(200);
    return { id: cuerpo<{ id: string }>(alta).id, token: cuerpo<{ accessToken: string }>(sesion).accessToken };
  }

  function con(token: string) {
    const c = (r: request.Test) => r.set('X-Tenant', TENANT_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => c(request(servidor()).get(url)),
      post: (url: string) => c(request(servidor()).post(url)),
    };
  }

  async function productoConStockEnElCentro(cantidad: number, costo = 1000, nombre = 'Coca 1,5 L'): Promise<string> {
    const creado = await http.post('/productos').send({ nombre, precio: 1990, tasaIva: '19', costo });
    expect(creado.status).toBe(201);
    const id = cuerpo<{ id: string }>(creado).id;
    const entrada = await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad, motivo: 'compra' });
    expect(entrada.status).toBe(201);
    return id;
  }

  async function stockEn(sucursal: string, productoId: string): Promise<number | null> {
    const r = await adminEn(sucursal).get(`/inventario/stock/${productoId}`);
    expect(r.status).toBe(200);
    const leido = r.body as { cantidad?: number } | '';
    return leido === '' || leido.cantidad === undefined ? null : Number(leido.cantidad);
  }

  async function armar(productoId: string, cantidad: number, desde = adminEn(CENTRO)): Promise<TraspasoLeido> {
    const r = await desde.post('/traspasos').send({ destinoId: norte, lineas: [{ productoId, cantidad }] });
    expect(r.status).toBe(201);
    return cuerpo<Respuesta>(r).traspaso;
  }

  it('enviar saca del origen, y mientras viaja se ve "en camino" en «Todos los locales»', async () => {
    const coca = await productoConStockEnElCentro(20);
    const t = await armar(coca, 8);
    expect(t).toMatchObject({ numero: 1, estado: 'borrador', origen: { id: CENTRO }, destino: { nombre: 'Norte' } });
    // Armarlo no mueve nada.
    expect(await stockEn(CENTRO, coca)).toBe(20);

    const enviado = await http.post(`/traspasos/${t.id}/enviar`);
    expect(enviado.status).toBe(201);
    expect(cuerpo<Respuesta>(enviado).traspaso.estado).toBe('enviado');

    expect(await stockEn(CENTRO, coca)).toBe(12);
    expect(await stockEn(norte, coca)).toBe(0);
    const todos = adminEn('consolidado');
    const fichas = cuerpo<Array<{ productoId: string; cantidad: number }>>(await todos.get('/inventario/stock'));
    expect(fichas.find((f) => f.productoId === coca)?.cantidad).toBe(12);
    const enCamino = cuerpo<Array<{ productoId: string; cantidad: number }>>(await todos.get('/traspasos/en-camino'));
    expect(enCamino).toEqual([{ productoId: coca, cantidad: 8, traspasos: 1 }]);
    // Y en Norte, lo que viene hacia acá.
    expect(cuerpo<{ cantidad: number }>(await adminEn(norte).get('/traspasos/por-recibir/cuantos')).cantidad).toBe(1);
    expect(cuerpo<{ cantidad: number }>(await adminEn(CENTRO).get('/traspasos/por-recibir/cuantos')).cantidad).toBe(0);

    // El kardex del origen lo dice con su motivo.
    const kardex = cuerpo<Array<{ motivo: string; referenciaId: string }>>(await http.get(`/inventario/movimientos/${coca}`));
    expect(kardex[0]).toMatchObject({ motivo: 'traspaso_salida', referenciaId: `traspaso:${t.id}:1:sale` });
  });

  it('no se manda lo que el origen no tiene: el traspaso queda en borrador y el stock intacto', async () => {
    const coca = await productoConStockEnElCentro(5);
    const t = await armar(coca, 8);

    const r = await http.post(`/traspasos/${t.id}/enviar`);

    expect(r.status).toBe(409);
    expect(cuerpo<{ code: string; message: string }>(r)).toMatchObject({ code: 'TRASPASO_SIN_STOCK' });
    expect(cuerpo<{ message: string }>(r).message).toContain('Coca 1,5 L');
    expect(await stockEn(CENTRO, coca)).toBe(5);
    expect(cuerpo<TraspasoLeido>(await http.get(`/traspasos/${t.id}`)).estado).toBe('borrador');
  });

  it('recibir con diferencia: entra lo que llegó y lo que faltó queda como merma del destino, con aviso y bitácora', async () => {
    const coca = await productoConStockEnElCentro(20, 1000);
    const t = await armar(coca, 10);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);
    const pedro = await persona('pedro', norte);

    const r = await con(pedro.token).post(`/traspasos/${t.id}/recibir`).send({ lineas: [{ numeroLinea: 1, recibida: 7 }] });

    expect(r.status).toBe(201);
    expect(cuerpo<Respuesta>(r).traspaso).toMatchObject({
      estado: 'recibido_con_diferencias',
      lineas: [expect.objectContaining({ enviada: 10, recibida: 7 })],
    });
    expect(await stockEn(norte, coca)).toBe(7);
    expect(await stockEn(CENTRO, coca)).toBe(10);
    // La merma del período en Norte: 3 unidades a $1.000.
    const merma = await adminEn(norte).get('/inventario/merma?desde=2026-01-01T00:00:00Z&hasta=2030-01-01T00:00:00Z');
    expect(merma.body).toMatchObject({ costoTotal: 3000, detalle: [expect.objectContaining({ productoId: coca, cantidad: 3 })] });
    // Nada queda en camino.
    expect(cuerpo<unknown[]>(await adminEn('consolidado').get('/traspasos/en-camino'))).toEqual([]);

    const avisos: Array<{ tipo: string; solo_administradores: boolean }> = await base.query(
      `SELECT tipo, solo_administradores FROM notificaciones_notificaciones WHERE tenant_id = $1 AND tipo = 'traspaso_con_faltante'`,
      [TENANT_ID_PRUEBA],
    );
    expect(avisos).toEqual([{ tipo: 'traspaso_con_faltante', solo_administradores: true }]);

    const bitacora = cuerpo<Array<{ que: string; usuarioId: string | null }>>(await http.get(`/auditoria/traspaso/${t.id}`));
    expect(bitacora.map((b) => b.que).sort()).toEqual(['stock.merma', 'traspaso.enviado', 'traspaso.recibido']);
    expect(bitacora.find((b) => b.que === 'traspaso.recibido')?.usuarioId).toBe(pedro.id);
  });

  it('recibir dos veces no duplica, ni de a una ni a la vez', async () => {
    const coca = await productoConStockEnElCentro(20);
    const t = await armar(coca, 10);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);
    const enNorte = adminEn(norte);

    const [a, b] = await Promise.all([
      enNorte.post(`/traspasos/${t.id}/recibir`).send({}),
      enNorte.post(`/traspasos/${t.id}/recibir`).send({}),
    ]);
    const otra = await enNorte.post(`/traspasos/${t.id}/recibir`).send({ lineas: [{ numeroLinea: 1, recibida: 2 }] });

    expect([a.status, b.status, otra.status]).toEqual([201, 201, 201]);
    expect([cuerpo<Respuesta>(a).resultado, cuerpo<Respuesta>(b).resultado].sort()).toEqual(['hecho', 'ya-estaba']);
    expect(cuerpo<Respuesta>(otra).resultado).toBe('ya-estaba');
    expect(await stockEn(norte, coca)).toBe(10);
    const [{ n }]: Array<{ n: number }> = await base.query(
      `SELECT COUNT(*)::int AS n FROM inventario_movimientos WHERE referencia_id LIKE $1`,
      [`traspaso:${t.id}:%`],
    );
    expect(n).toBe(2);
  });

  it('anular antes de recibir devuelve al origen, aunque el admin anule parado en «Todos los locales»', async () => {
    const coca = await productoConStockEnElCentro(20);
    const t = await armar(coca, 6);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);
    expect(await stockEn(CENTRO, coca)).toBe(14);

    await conClaveDeAdminE2E(app);
    const r = await adminEn('consolidado').post(`/traspasos/${t.id}/anular`).send({ claveAdmin: CLAVE_DE_ADMIN_E2E });

    expect(r.status).toBe(201);
    expect(cuerpo<Respuesta>(r).traspaso.estado).toBe('anulado');
    expect(await stockEn(CENTRO, coca)).toBe(20);
    expect(await stockEn(norte, coca)).toBe(0);
    // Y lo anulado ya no se recibe.
    const tarde = await adminEn(norte).post(`/traspasos/${t.id}/recibir`).send({});
    expect(tarde.status).toBe(409);
    expect(cuerpo<{ code: string }>(tarde).code).toBe('TRASPASO_EN_OTRO_ESTADO');
  });

  it('trampa 1: el admin parado en un tercer local escribe en origen y destino, nunca en el suyo', async () => {
    const sur = cuerpo<{ id: string }>(await http.post('/sucursales').send({ nombre: 'Sur' })).id;
    const coca = await productoConStockEnElCentro(20);
    const desdeSur = adminEn(sur);
    const r = await desdeSur
      .post('/traspasos')
      .send({ origenId: CENTRO, destinoId: norte, lineas: [{ productoId: coca, cantidad: 5 }] });
    expect(r.status).toBe(201);

    const deUna = await desdeSur.post(`/traspasos/${cuerpo<Respuesta>(r).traspaso.id}/enviar-y-recibir`);

    expect(deUna.status).toBe(201);
    expect(cuerpo<Respuesta>(deUna).traspaso.estado).toBe('recibido');
    expect(await stockEn(CENTRO, coca)).toBe(15);
    expect(await stockEn(norte, coca)).toBe(5);
    expect(await stockEn(sur, coca)).toBe(0);
  });

  it('enviar y recibir de una es solo del administrador', async () => {
    const coca = await productoConStockEnElCentro(20);
    const maria = await persona('maria', CENTRO);
    const t = await armar(coca, 5, con(maria.token));

    const r = await con(maria.token).post(`/traspasos/${t.id}/enviar-y-recibir`);

    expect(r.status).toBe(403);
    expect(await stockEn(CENTRO, coca)).toBe(20);
  });

  it('envía cualquiera del origen y recibe cualquiera del destino; al revés, no', async () => {
    const coca = await productoConStockEnElCentro(20);
    const maria = await persona('maria', CENTRO);
    const pedro = await persona('pedro', norte);
    // Quien no es admin ve todos los locales a los que puede mandar, aunque
    // él no se pueda mover del suyo.
    const locales = cuerpo<Array<{ id: string }>>(await con(pedro.token).get('/traspasos/locales'));
    expect(locales.map((l) => l.id).sort()).toEqual([CENTRO, norte].sort());
    // Quien no es admin arma desde SU local, aunque pida otro origen.
    const armado = await con(pedro.token)
      .post('/traspasos')
      .send({ origenId: CENTRO, destinoId: CENTRO, lineas: [{ productoId: coca, cantidad: 1 }] });
    expect(armado.status).toBe(201);
    expect(cuerpo<Respuesta>(armado).traspaso.origen.id).toBe(norte);
    const t = await armar(coca, 5, con(maria.token));
    expect(t.origen.id).toBe(CENTRO);

    const enviaPedro = await con(pedro.token).post(`/traspasos/${t.id}/enviar`);
    expect(enviaPedro.status).toBe(409);
    expect(cuerpo<{ code: string }>(enviaPedro).code).toBe('TRASPASO_DE_OTRO_LOCAL');
    await con(maria.token).post(`/traspasos/${t.id}/enviar`).expect(201);

    const recibeMaria = await con(maria.token).post(`/traspasos/${t.id}/recibir`).send({});
    expect(recibeMaria.status).toBe(409);
    expect(cuerpo<{ code: string }>(recibeMaria).code).toBe('TRASPASO_DE_OTRO_LOCAL');
    await con(pedro.token).post(`/traspasos/${t.id}/recibir`).send({}).expect(201);
    expect(await stockEn(norte, coca)).toBe(5);
  });

  it('trampa 3: el producto sin ficha en el destino la abre al recibir', async () => {
    const coca = await productoConStockEnElCentro(20);
    await base.query(`DELETE FROM inventario_stocks WHERE sucursal_id = $1 AND producto_id = $2`, [norte, coca]);
    expect(await stockEn(norte, coca)).toBeNull();
    const t = await armar(coca, 4);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);

    await adminEn(norte).post(`/traspasos/${t.id}/recibir`).send({}).expect(201);

    expect(await stockEn(norte, coca)).toBe(4);
  });

  it('trampa 4: con el token de antes de cambiarle el local, ya no se mueve nada', async () => {
    const coca = await productoConStockEnElCentro(20);
    const maria = await persona('maria', CENTRO);
    const t = await armar(coca, 5, con(maria.token));
    // El token se compara por segundos, como en la vida real.
    await new Promise((listo) => setTimeout(listo, 1100));
    await http.patch(`/usuarios/${maria.id}`).send({ sucursalId: norte }).expect(200);

    const conElViejo = await con(maria.token).post(`/traspasos/${t.id}/enviar`);

    expect(conElViejo.status).toBe(401);
    expect(await stockEn(CENTRO, coca)).toBe(20);
    expect(cuerpo<TraspasoLeido>(await http.get(`/traspasos/${t.id}`)).estado).toBe('borrador');
  });

  it('el doble toque de "Guardar" arma un solo traspaso', async () => {
    const coca = await productoConStockEnElCentro(20);
    const pedido = { destinoId: norte, lineas: [{ productoId: coca, cantidad: 2 }], claveIdempotencia: 'clave-del-toque-1' };

    const [a, b] = await Promise.all([http.post('/traspasos').send(pedido), http.post('/traspasos').send(pedido)]);

    expect(cuerpo<Respuesta>(a).traspaso.id).toBe(cuerpo<Respuesta>(b).traspaso.id);
    expect(cuerpo<TraspasoLeido[]>(await http.get('/traspasos'))).toHaveLength(1);
  });

  it('no se cierra un local con un traspaso en camino hacia él o desde él, y el mensaje lo nombra', async () => {
    const coca = await productoConStockEnElCentro(20);
    const t = await armar(coca, 4);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);

    const trabado = await http.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true });

    expect(trabado.status).toBe(409);
    expect(cuerpo<{ code: string }>(trabado).code).toBe('SUCURSAL_CON_TRASPASOS_EN_CAMINO');
    expect(cuerpo<{ message: string }>(trabado).message).toContain(`N° ${t.numero} de`);
    // Recibido, ya no traba: se cierra (confirmando que queda mercadería).
    await adminEn(norte).post(`/traspasos/${t.id}/recibir`).send({}).expect(201);
    expect((await http.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true })).status).toBe(200);
  });

  it('no se apaga Traspasos con un traspaso en camino: 409 que dice qué hacer, y el módulo sigue encendido (hallazgo 3.1, 01-12)', async () => {
    await sembrarConfiguracionDePruebas(base);
    const modulos = async () => cuerpo<{ modulosActivos: string[] }>(await http.get('/configuracion')).modulosActivos;
    const encendidos = await modulos();
    if (!encendidos.includes('traspasos')) {
      await http.put('/configuracion/modulos').send({ claves: [...encendidos, 'traspasos'] }).expect(200);
    }
    const coca = await productoConStockEnElCentro(30);
    const t = await armar(coca, 24);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);
    const sinTraspasos = (await modulos()).filter((clave) => clave !== 'traspasos');

    const trabado = await http.put('/configuracion/modulos').send({ claves: sinTraspasos });

    expect(trabado.status).toBe(409);
    expect(cuerpo<{ code: string }>(trabado).code).toBe('TRASPASOS_EN_CAMINO_AL_APAGAR');
    expect(cuerpo<{ message: string }>(trabado).message).toContain(`N° ${t.numero} de`);
    expect(cuerpo<{ message: string }>(trabado).message).toContain('antes de apagar Traspasos');
    expect(await modulos()).toContain('traspasos');
    // Recibido, ya no traba: se apaga.
    await adminEn(norte).post(`/traspasos/${t.id}/recibir`).send({}).expect(201);
    expect((await http.put('/configuracion/modulos').send({ claves: sinTraspasos })).status).toBe(200);
    expect(await modulos()).not.toContain('traspasos');
  });

  it('cambiar el rubro, aunque sea al mismo, no apaga Traspasos con un traspaso en camino: 409 y nada cambia (hallazgo 4.2, 01-12)', async () => {
    await sembrarConfiguracionDePruebas(base);
    const configuracion = async () => cuerpo<{ modulosActivos: string[]; rubro: string }>(await http.get('/configuracion'));
    const encendidos = (await configuracion()).modulosActivos;
    if (!encendidos.includes('traspasos')) {
      await http.put('/configuracion/modulos').send({ claves: [...encendidos, 'traspasos'] }).expect(200);
    }
    const rubroAntes = (await configuracion()).rubro;
    const coca = await productoConStockEnElCentro(30);
    const t = await armar(coca, 24);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);

    const trabado = await http.patch(`/tenants/${TENANT_ID_PRUEBA}/rubro`).send({ rubro: 'botilleria' });

    expect(trabado.status).toBe(409);
    expect(cuerpo<{ code: string }>(trabado).code).toBe('TRASPASOS_EN_CAMINO_AL_APAGAR');
    expect(cuerpo<{ message: string }>(trabado).message).toContain(`N° ${t.numero} de`);
    expect((await configuracion()).modulosActivos).toContain('traspasos');
    expect((await configuracion()).rubro).toBe(rubroAntes);
    // Recibido, ya no traba: el rubro se cambia.
    await adminEn(norte).post(`/traspasos/${t.id}/recibir`).send({}).expect(201);
    expect((await http.patch(`/tenants/${TENANT_ID_PRUEBA}/rubro`).send({ rubro: 'botilleria' })).status).toBe(200);
  });

  it('una entrada a mano no puede fingir que llegó de un traspaso', async () => {
    const coca = await productoConStockEnElCentro(1);

    const r = await http.post(`/inventario/stock/${coca}/entrada`).send({ cantidad: 5, motivo: 'traspaso_entrada' });

    expect(r.status).toBe(409);
    expect(cuerpo<{ code: string }>(r).code).toBe('MOTIVO_SOLO_DEL_TRASPASO');
    expect(await stockEn(CENTRO, coca)).toBe(1);
  });

  it('anular lo que ya salió pide la clave de un administrador, y le avisa al local que lo esperaba', async () => {
    const coca = await productoConStockEnElCentro(20);
    const t = await armar(coca, 6);
    await http.post(`/traspasos/${t.id}/enviar`).expect(201);
    const maria = await persona('maria', CENTRO);
    await conClaveDeAdminE2E(app);

    const sinClave = await con(maria.token).post(`/traspasos/${t.id}/anular`).send({});
    const conOtra = await con(maria.token).post(`/traspasos/${t.id}/anular`).send({ claveAdmin: 'no-es-la-clave' });

    expect(sinClave.status).toBe(409);
    expect(cuerpo<{ code: string }>(sinClave).code).toBe('TRASPASO_ANULAR_PIDE_CLAVE');
    expect(conOtra.status).toBe(409);
    expect(cuerpo<{ code: string }>(conOtra).code).toBe('CLAVE_INCORRECTA');
    expect(await stockEn(CENTRO, coca)).toBe(14);

    const r = await con(maria.token).post(`/traspasos/${t.id}/anular`).send({ claveAdmin: CLAVE_DE_ADMIN_E2E });

    expect(r.status).toBe(201);
    expect(await stockEn(CENTRO, coca)).toBe(20);
    const avisos: Array<{ tipo: string; sucursal_id: string }> = await base.query(
      `SELECT tipo, sucursal_id FROM notificaciones_notificaciones WHERE tenant_id = $1 AND tipo = 'traspaso_anulado'`,
      [TENANT_ID_PRUEBA],
    );
    expect(avisos).toEqual([{ tipo: 'traspaso_anulado', sucursal_id: norte }]);
  });

  it('anular un borrador no pide clave ni avisa a nadie', async () => {
    const coca = await productoConStockEnElCentro(20);
    const maria = await persona('maria', CENTRO);
    const t = await armar(coca, 6, con(maria.token));

    const r = await con(maria.token).post(`/traspasos/${t.id}/anular`).send({});

    expect(r.status).toBe(201);
    const avisos: unknown[] = await base.query(
      `SELECT 1 FROM notificaciones_notificaciones WHERE tenant_id = $1 AND tipo = 'traspaso_anulado'`,
      [TENANT_ID_PRUEBA],
    );
    expect(avisos).toEqual([]);
  });

  it('la clave del formulario con otros productos o cantidades no devuelve el borrador viejo', async () => {
    const coca = await productoConStockEnElCentro(20);
    const pedido = { destinoId: norte, lineas: [{ productoId: coca, cantidad: 8 }], claveIdempotencia: 'clave-del-form-2' };
    const primero = await http.post('/traspasos').send(pedido);
    expect(primero.status).toBe(201);

    const corregido = await http.post('/traspasos').send({ ...pedido, lineas: [{ productoId: coca, cantidad: 5 }] });
    const igual = await http.post('/traspasos').send(pedido);

    expect(corregido.status).toBe(409);
    expect(cuerpo<{ code: string }>(corregido).code).toBe('TRASPASO_CLAVE_REPETIDA');
    expect(igual.status).toBe(201);
    expect(cuerpo<Respuesta>(igual).resultado).toBe('ya-estaba');
  });

  it('la compra que llega mientras la camioneta va en camino pondera también lo que va arriba', async () => {
    // Re-auditoría del 19-10: lo enviado y no recibido no está en ninguna
    // ficha, y la compra que entraba en el medio lo dejaba fuera del promedio.
    // 10 a $1.000 salen hacia Norte; entran 10 a $2.000 al Centro. El negocio
    // tiene 20, y el costo es $1.500, no $2.000.
    const coca = await productoConStockEnElCentro(10, 1000);
    const t = await armar(coca, 10);
    expect((await http.post(`/traspasos/${t.id}/enviar`)).status).toBe(201);
    expect(await stockEn(CENTRO, coca)).toBe(0);

    await TenantContext.run(TENANT_ID_PRUEBA, () =>
      SucursalContext.runEn(CENTRO, () =>
        app.get(RegistrarEntradaStockUseCase).execute({
          productoId: coca,
          cantidad: 10,
          motivo: 'compra',
          referenciaId: 'compra:f-en-camino:0',
          precioUnitarioNeto: 2000,
        }),
      ),
    );

    const [fila] = await base.query<Array<{ costo: string }>>(`SELECT costo FROM catalogo_productos WHERE id = $1`, [coca]);
    expect(Number(fila.costo)).toBe(1500);
  });
});
