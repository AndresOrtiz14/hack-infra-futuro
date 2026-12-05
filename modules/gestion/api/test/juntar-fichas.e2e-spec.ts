/**
 * JUNTAR DOS FICHAS NO DEJA STOCK VIVO EN LA FICHA DESACTIVADA (revisión del
 * 24-10) — E2E HTTP.
 *
 * El six-pack cargado aparte pasa a ser la presentación de la lata. El stock
 * se pasaba una sola vez y solo en los locales abiertos, y todo lo que después
 * apuntaba a la ficha vieja movía esa ficha, que ya nadie ve:
 *  (a) la nota de crédito de una boleta de antes devolvía un six-pack a la vieja;
 *  (b) el local cerrado al juntar quedaba, al reabrirlo, con la lata en 0;
 *  (c) el traspaso en camino entraba a la vieja al recibirlo;
 *  (d) la receta que usaba el saco descontaba del saco desactivado;
 *  y la compra cargada contra la vieja ponderaba el costo de la vieja.
 * Lo que no se puede pasar (la promoción y el precio pactado) frena el juntar.
 */
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

// Como en ventas.e2e-spec.ts: sin esto la boleta no sale al SII dentro del
// test y no se puede acreditar con una nota de crédito.
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';

const CENTRO = SUCURSAL_ID_PRUEBA;
const cuerpo = <T>(r: request.Response): T => r.body as T;

describe('Juntar dos fichas: lo que apunta a la vieja mueve la base — E2E HTTP', () => {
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
    await conClaveDeAdminE2E(app);
    await sembrarConfiguracionDePruebas(base);
  });

  /** El plan con más de un local, y el local Norte abierto. */
  async function abrirNorte(): Promise<string> {
    await base.query(
      `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
       VALUES ($1, 'Botillería de pruebas', 'pruebas-juntar', 'botilleria', 'inicio', 'activo', 9)
       ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
      [TENANT_ID_PRUEBA],
    );
    const r = await http.post('/sucursales').send({ nombre: 'Norte' });
    expect(r.status).toBe(201);
    return cuerpo<{ id: string }>(r).id;
  }

  afterAll(async () => {
    await cerrarApp(app);
  });

  const servidor = () => app.getHttpServer() as Parameters<typeof request>[0];

  /** El administrador parado en un local dicho. */
  function adminEn(sucursal: string) {
    const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
    const con = (r: request.Test) =>
      r.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', sucursal).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => con(request(servidor()).get(url)),
      post: (url: string) => con(request(servidor()).post(url)),
    };
  }

  async function crearProducto(datos: Record<string, unknown>): Promise<string> {
    const r = await http.post('/productos').send({ precio: 1000, tasaIva: '19', ...datos });
    expect(r.status).toBe(201);
    return cuerpo<{ id: string }>(r).id;
  }

  async function entrada(productoId: string, cantidad: number, local = CENTRO): Promise<void> {
    const r = await adminEn(local).post(`/inventario/stock/${productoId}/entrada`).send({ cantidad, motivo: 'compra' });
    expect(r.status).toBe(201);
  }

  async function stockEn(productoId: string, local = CENTRO): Promise<number | null> {
    const r = await adminEn(local).get(`/inventario/stock/${productoId}`);
    expect(r.status).toBe(200);
    const leido = r.body as { cantidad?: number } | '';
    return leido === '' || leido.cantidad === undefined ? null : Number(leido.cantidad);
  }

  async function juntar(viejo: string, lata: string, equivalencia = 6): Promise<request.Response> {
    return http
      .post(`/productos/${viejo}/juntar`)
      .send({ productoBaseId: lata, nombre: 'Six-pack', equivalencia, paraVender: true, paraComprar: true });
  }

  async function laLataYElSix(): Promise<{ lata: string; six: string }> {
    const lata = await crearProducto({ nombre: 'Cristal lata 470', precio: 1200, codigo: '7802100000005' });
    const six = await crearProducto({ nombre: 'Cristal six-pack', precio: 6500, codigo: '7802100000012' });
    return { lata, six };
  }

  // -- La boleta y su nota de crédito (todo por la API, como en ventas.e2e-spec.ts) --

  async function boletaCongelada(productoId: string, cantidad: number): Promise<string> {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 })).status).toBe(201);
    // Sin folios de nota de crédito la nota no se emite.
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 61, cantidad: 100 })).status).toBe(201);
    expect(
      (
        await http.post('/fiscal/certificados').send({
          rutContribuyente: '76.123.456-0',
          serie: 'SERIE-TEST-001',
          notValidAfter: '2030-01-01T00:00:00.000Z',
        })
      ).status,
    ).toBe(201);
    const cliente = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: cuerpo<{ id: string }>(cliente).id,
      fecha: '2026-10-20T12:00:00.000Z',
      formaPago: 'contado',
    });
    const ventaId = cuerpo<{ id: string }>(borrador).id;
    const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { productoId, descripcion: 'Cristal six-pack', cantidad, precioUnitario: 6500, tasaIva: '19' },
    });
    expect(linea.status).toBe(201);
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    expect((await http.post('/fiscal/procesos/enviar-sobres')).status).toBe(201);
    expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
    expect(cuerpo<{ estado: string }>(await http.get(`/ventas/${ventaId}`)).estado).toBe('congelada');
    return ventaId;
  }

  it('(a) la nota de crédito de un six-pack vendido antes de juntar devuelve seis latas', async () => {
    const { lata, six } = await laLataYElSix();
    await entrada(lata, 10);
    await entrada(six, 4);
    const ventaId = await boletaCongelada(six, 1);
    expect(await stockEn(six)).toBe(3);

    expect((await juntar(six, lata)).status).toBe(201);
    expect(await stockEn(lata)).toBe(28);

    const nc = await http.post('/notas-credito').send({
      comprobanteId: ventaId,
      CodigoReferenciaSii: 'anula',
      motivo: 'Devolución',
      fecha: '2026-10-21T12:00:00.000Z',
      lineas: [{ productoId: six, descripcion: 'Cristal six-pack', cantidad: 1, precioUnitario: 6500, tasaIva: '19' }],
    });
    expect(nc.status).toBe(201);
    expect((await http.post(`/notas-credito/${cuerpo<{ id: string }>(nc).id}/emitir`)).status).toBe(201);

    expect(await stockEn(lata)).toBe(34);
    expect(await stockEn(six)).toBe(0);
  });

  it('(b) el local cerrado al juntar también pasa su stock: al reabrirlo la lata tiene lo suyo', async () => {
    const { lata, six } = await laLataYElSix();
    const norte = await abrirNorte();
    await entrada(six, 5, norte);
    expect((await http.patch(`/sucursales/${norte}/cerrar`).send({ aunConStock: true })).status).toBe(200);

    expect((await juntar(six, lata)).status).toBe(201);
    expect((await http.patch(`/sucursales/${norte}/abrir`).send({})).status).toBe(200);

    expect(await stockEn(lata, norte)).toBe(30);
    expect(await stockEn(six, norte)).toBe(0);
  });

  it('(c) el traspaso que iba en camino entra a la lata al recibirlo', async () => {
    const { lata, six } = await laLataYElSix();
    const norte = await abrirNorte();
    await entrada(six, 3);
    const armado = await adminEn(CENTRO).post('/traspasos').send({ destinoId: norte, lineas: [{ productoId: six, cantidad: 3 }] });
    expect(armado.status).toBe(201);
    const traspaso = cuerpo<{ traspaso: { id: string } }>(armado).traspaso.id;
    expect((await http.post(`/traspasos/${traspaso}/enviar`)).status).toBe(201);

    expect((await juntar(six, lata)).status).toBe(201);
    const recibido = await adminEn(norte).post(`/traspasos/${traspaso}/recibir`).send({ lineas: [{ numeroLinea: 1, recibida: 3 }] });
    expect(recibido.status).toBe(201);

    expect(await stockEn(lata, norte)).toBe(18);
    expect(await stockEn(six, norte)).not.toBe(3);
    expect(await stockEn(lata, CENTRO)).toBe(0);
  });

  it('(d) la receta que usaba el saco pasa al kilo, y producir baja el kilo', async () => {
    const kilo = await crearProducto({ nombre: 'Harina kilo', unidad: 'kg' });
    const saco = await crearProducto({ nombre: 'Harina saco 25 kg', unidad: 'saco' });
    const pan = await crearProducto({ nombre: 'Marraqueta' });
    await entrada(kilo, 50);
    // 0,004 saco por marraqueta (100 g), sin unidad propia: la del saco.
    expect((await http.put(`/productos/${pan}/receta`).send({ insumos: [{ insumoId: saco, cantidad: 0.004 }] })).status).toBe(200);

    expect((await juntar(saco, kilo, 25)).status).toBe(201);
    const receta = cuerpo<{ insumos: Array<{ insumoId: string; cantidad: number }> }>(await http.get(`/productos/${pan}/receta`));
    expect(receta.insumos).toEqual([expect.objectContaining({ insumoId: kilo, cantidad: 0.1 })]);

    expect((await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] })).status).toBe(201);
    // 100 marraquetas de 100 g son 10 kg: quedan 40.
    expect(await stockEn(kilo)).toBeCloseTo(40, 3);
    expect(await stockEn(saco)).toBe(0);
  });

  it('una compra cargada contra la ficha vieja entra a la lata, por seis, y pondera el costo de la lata', async () => {
    const { lata, six } = await laLataYElSix();
    expect((await http.patch(`/productos/${lata}/costo`).send({ costo: 1000 })).status).toBe(200);
    await entrada(lata, 6);
    expect((await juntar(six, lata)).status).toBe(201);

    const proveedorId = cuerpo<{ id: string }>(await http.post('/proveedores').send({ nombre: 'Distribuidora CCU' })).id;
    const compra = await http.post('/facturas-compra').send({
      proveedorId,
      fecha: '2026-10-22T00:00:00.000Z',
      numeroDocumento: 'F-SIX-VIEJO',
      items: [{ productoId: six, descripcion: 'CRISTAL SIX', cantidad: 10, precioUnitario: 3000, tasaIva: '19' }],
    });
    expect(compra.status).toBe(201);

    expect(await stockEn(lata)).toBe(66);
    expect(await stockEn(six)).toBe(0);
    // 6 latas a $1.000 y 60 latas a $500 ($30.000): $545 la lata.
    const lista = cuerpo<Array<{ id: string; costo: number | null }>>(await http.get('/productos?todos=true'));
    expect(lista.find((p) => p.id === lata)?.costo).toBe(545);
  });

  it('juntar pondera el costo de la lata con lo que entra: 6 latas a $1.000 y 10 six-packs a $3.000 son $545 la lata', async () => {
    const lata = await crearProducto({ nombre: 'Cristal lata 470', precio: 1200, costo: 1000 });
    const six = await crearProducto({ nombre: 'Cristal six-pack', precio: 6500, costo: 3000 });
    await entrada(lata, 6);
    await entrada(six, 10);

    expect((await juntar(six, lata)).status).toBe(201);

    expect(await stockEn(lata)).toBe(66);
    const lista = cuerpo<Array<{ id: string; costo: number | null }>>(await http.get('/productos?todos=true'));
    // $6.000 + $30.000 = $36.000 por 66 latas.
    expect(lista.find((p) => p.id === lata)?.costo).toBe(545);
  });

  it('no junta una ficha que está en una promoción vigente, y dice cuál sacar', async () => {
    const { lata, six } = await laLataYElSix();
    const promo = await http.post('/promociones').send({ productoId: six, nombre: 'Dos six por $12.000', tipo: 'llevando', cantidad: 2, precio: 12000 });
    expect(promo.status).toBe(201);

    const r = await juntar(six, lata);

    expect(r.status).toBe(409);
    expect(cuerpo<{ code: string; message: string }>(r)).toMatchObject({ code: 'NO_SE_PUEDE_JUNTAR' });
    expect(cuerpo<{ message: string }>(r).message).toContain('"Dos six por $12.000"');
    expect(cuerpo<{ activo: boolean }[]>(await http.get('/productos?todos=true')).length).toBe(2);
  });

  it('no junta una ficha con precio pactado con un cliente, y dice qué hacer', async () => {
    const { lata, six } = await laLataYElSix();
    const cliente = cuerpo<{ id: string }>(await http.post('/clientes').send({ nombre: 'Almacén Rosita' })).id;
    expect((await http.put('/precios-cliente').send({ productoId: six, clienteId: cliente, precio: 6000 })).status).toBe(200);

    const r = await juntar(six, lata);

    expect(r.status).toBe(409);
    expect(cuerpo<{ message: string }>(r).message).toContain('precio especial para un cliente');
  });
});
