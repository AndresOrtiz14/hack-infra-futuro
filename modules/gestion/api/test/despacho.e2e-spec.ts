/**
 * Suite de integración HTTP del módulo `despacho` (soporte): ciclo de vida
 * del remito (borrador → emitido → anulado/facturado) y su efecto cruzado
 * sobre `inventario` (emitir descuenta stock, anular lo repone). Ver
 * `src/modules/soporte/despacho/infrastructure/http/remito.controller.ts`
 * para las rutas y DTOs exactos que ejercitan estos tests.
 *
 * El bus de eventos entrega por el camino rápido (`DomainEventBus.publish`,
 * awaited antes de que el controller responda), así que el descuento/reposición
 * de stock ya se aplicó cuando `POST /remitos/:id/emitir` o `/anular` devuelven
 * la respuesta — no hace falta sleep/poll, se verifica de inmediato vía
 * `GET /inventario/stock/:productoId`.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { DataSource } from 'typeorm';
import { sembrarConfiguracionDePruebas } from './utils/app-de-pruebas';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import { DocumentoDePedidoPort } from '@modules/despacho/application/ports/documento-de-pedido.port';

describe('Despacho (remitos) — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    // Anular una guía pide la clave de un administrador (#58).
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Crea un producto (con stock abierto por evento) y devuelve su id. */
  /** Un cliente al que entregarle el pedido. */
  async function crearCliente(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Almacén del barrio' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  async function crearProducto(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/productos').send({
      nombre: 'Cerveza Cristal 1L',
      precio: 2490,
      tasaIva: '19',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Registra un cliente y devuelve su id: precondición para abrir un remito. */
  async function registrarCliente(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Comercial Los Andes SpA' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Abre un remito borrador (sin ítems) y devuelve su id. */
  async function crearRemitoBorrador(clienteId: string): Promise<string> {
    const respuesta = await http.post('/remitos').send({ clienteId, fecha: '2026-07-10T00:00:00.000Z' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** La boleta emitida que factura la guía: nombra la guía y es del mismo cliente. */
  async function ventaDeLaGuia(remitoId: string, clienteId: string, productoId: string): Promise<string> {
    const venta = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      remitoOrigenId: remitoId,
      lineas: [{ productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1, precioUnitarioBruto: 2490, tasaIva: '19' }],
    });
    expect(venta.status).toBe(201);
    const { id } = venta.body as { id: string };
    expect((await http.post(`/ventas/${id}/emitir`)).status).toBe(201);
    return id;
  }

  async function guiaPorFacturar(): Promise<{ clienteId: string; productoId: string; remitoId: string }> {
    const clienteId = await registrarCliente();
    const productoId = await crearProducto();
    const remitoId = await crearRemitoBorrador(clienteId);
    await http.post(`/remitos/${remitoId}/items`).send({
      item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1, precioUnitario: 2490 },
    });
    await http.post(`/remitos/${remitoId}/emitir`);
    return { clienteId, productoId, remitoId };
  }

  describe('POST /remitos — crear borrador', () => {
    // POST /remitos — abre un remito en borrador para el despacho de mercadería.
    it('crea un remito en borrador y devuelve su id', async () => {
      const clienteId = await registrarCliente();

      const respuesta = await http.post('/remitos').send({ clienteId, fecha: '2026-07-10T00:00:00.000Z' });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // GET /remitos/:id — el borrador recién creado expone estado 'borrador' y sin número asignado.
    it('el borrador recién creado está en estado borrador, sin número ni valorizar', async () => {
      const clienteId = await registrarCliente();
      const id = await crearRemitoBorrador(clienteId);

      const respuesta = await http.get(`/remitos/${id}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ id, clienteId, estado: 'borrador', numero: null, items: [] });
    });
  });

  describe('GET /remitos/:id — 404', () => {
    // GET /remitos/:id — id inexistente responde 404 (el controller lanza NotFoundException a mano).
    it('responde 404 si el remito no existe', async () => {
      const respuesta = await http.get('/remitos/00000000-0000-4000-8000-000000000099');

      expect(respuesta.status).toBe(404);
    });
  });

  describe('POST /remitos/:id/items y DELETE /remitos/:id/items/:itemId', () => {
    // POST /remitos/:id/items — agrega un ítem al remito en borrador.
    it('agrega un ítem al borrador', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      const remitoId = await crearRemitoBorrador(clienteId);

      const respuesta = await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitario: 2490 },
      });
      expect(respuesta.status).toBe(204);

      const remito = await http.get(`/remitos/${remitoId}`);
      expect(remito.body.items).toHaveLength(1);
      expect(remito.body.items[0]).toMatchObject({ productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitario: 2490 });
    });

    // DELETE /remitos/:id/items/:itemId — quita un ítem del remito en borrador.
    it('quita un ítem del borrador', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitario: 2490 },
      });
      const remitoConItem = await http.get(`/remitos/${remitoId}`);
      const itemId = remitoConItem.body.items[0].id;

      const respuesta = await http.delete(`/remitos/${remitoId}/items/${itemId}`);
      expect(respuesta.status).toBe(204);

      const remitoSinItem = await http.get(`/remitos/${remitoId}`);
      expect(remitoSinItem.body.items).toHaveLength(0);
    });
  });

  describe('POST /remitos/:id/emitir — emisión y descuento de stock', () => {
    // POST /remitos/:id/emitir — emite el remito (correlativo + congela) y, vía remito.emitido,
    // inventario descuenta el stock despachado (verificado con GET /inventario/stock/:productoId).
    it('emite el remito, le asigna número y descuenta el stock del producto despachado', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12 },
      });

      const respuesta = await http.post(`/remitos/${remitoId}/emitir`);

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ numero: expect.any(Number) });

      const remito = await http.get(`/remitos/${remitoId}`);
      expect(remito.body.estado).toBe('emitido');

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 8 }); // 20 - 12
    });

    // POST /remitos/:id/emitir — un remito sin ítems no se puede emitir (RN-05, RemitoSinItemsException).
    it('rechaza emitir un remito sin ítems con un 4xx', async () => {
      const clienteId = await registrarCliente();
      const remitoId = await crearRemitoBorrador(clienteId);

      const respuesta = await http.post(`/remitos/${remitoId}/emitir`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('REMITO_SIN_ITEMS');
    });

    // POST /remitos/:id/emitir — un remito ya emitido no se puede volver a emitir (RemitoYaEmitidoException).
    it('rechaza re-emitir un remito ya emitido con un 4xx', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1 },
      });
      await http.post(`/remitos/${remitoId}/emitir`);

      const respuesta = await http.post(`/remitos/${remitoId}/emitir`);

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('REMITO_YA_EMITIDO');
    });

    // POST /remitos/:id/items — agregar un ítem a un remito que ya salió de borrador también es
    // rechazado (RN-01: los ítems solo se editan en borrador), mismo código que re-emitir.
    it('rechaza agregar un ítem a un remito ya emitido con un 4xx', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1 },
      });
      await http.post(`/remitos/${remitoId}/emitir`);

      const respuesta = await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Otra línea', cantidad: 1 },
      });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('REMITO_YA_EMITIDO');
    });
  });

  describe('POST /remitos/:id/anular — anulación y reposición de stock', () => {
    // POST /remitos/:id/anular — anula un remito emitido y, vía remito.anulado, inventario repone
    // el stock que había descontado la emisión (verificado con GET /inventario/stock/:productoId).
    it('anula el remito emitido y repone el stock despachado', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12 },
      });
      await http.post(`/remitos/${remitoId}/emitir`);

      const respuesta = await http.post(`/remitos/${remitoId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });
      expect(respuesta.status).toBe(204);

      const remito = await http.get(`/remitos/${remitoId}`);
      expect(remito.body.estado).toBe('anulado');

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 20 }); // repuesto: 20 - 12 + 12

      // Y queda en la bitácora, con quién la anuló (#58).
      const historial = await http.get(`/auditoria/guia/${remitoId}`);
      expect(historial.body).toEqual([expect.objectContaining({ que: 'guia.anulada', usuarioNombre: 'Usuario de pruebas' })]);
    });

    // #58 (revisión del 28-11-2026): anular devuelve al stock lo que salió en
    // el camión, y lo hacía cualquiera.
    it('sin la clave de un administrador, o con una equivocada, no la anula ni repone el stock', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12 },
      });
      await http.post(`/remitos/${remitoId}/emitir`);

      const sinClave = await http.post(`/remitos/${remitoId}/anular`);
      const equivocada = await http.post(`/remitos/${remitoId}/anular`).send({ clave: 'no-es-la-clave' });

      for (const rechazo of [sinClave, equivocada]) {
        expect(rechazo.status).toBe(409);
        expect((rechazo.body as { code: string }).code).toBe('CLAVE_INCORRECTA');
      }
      expect(((await http.get(`/remitos/${remitoId}`)).body as { estado: string }).estado).toBe('emitido');
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 8 });
    });

    // POST /remitos/:id/anular — un remito en borrador (nunca emitido) no se puede anular
    // (RemitoNoAnulableException; solo un remito 'emitido' se anula).
    it('rechaza anular un remito en borrador con un 4xx', async () => {
      const clienteId = await registrarCliente();
      const remitoId = await crearRemitoBorrador(clienteId);

      const respuesta = await http.post(`/remitos/${remitoId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('REMITO_NO_ANULABLE');
    });
  });

  describe('facturar la guía no descuenta el stock dos veces', () => {
    /**
     * EL BUG: al despachar, inventario descuenta el stock (la mercadería salió
     * del local). Para cobrarla había que rehacer la venta a mano, y esa venta
     * descontaba OTRA VEZ: el sistema decía que había la mitad de lo que había
     * y el dueño reponía mercadería que ya tenía.
     *
     * La venta que factura una guía lleva `remitoOrigenId`, y con eso
     * inventario reconoce que la salida ya está registrada.
     */
    async function guiaDespachada(): Promise<{ clienteId: string; productoId: string; remitoId: string }> {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitario: 2490 },
      });
      await http.post(`/remitos/${remitoId}/emitir`);
      return { clienteId, productoId, remitoId };
    }

    it('el stock queda descontado UNA vez, no dos', async () => {
      const { clienteId, productoId, remitoId } = await guiaDespachada();
      expect((await http.get(`/inventario/stock/${productoId}`)).body.cantidad).toBe(8); // 20 - 12

      const venta = await http.post('/ventas').send({
        // Boleta y no factura: la factura exige datos fiscales del receptor y,
        // sin ellos, la emisión falla — el stock no se tocaría y el test
        // pasaría sin probar nada.
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        remitoOrigenId: remitoId,
        lineas: [
          { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitarioBruto: 2490, tasaIva: '19' },
        ],
      });
      expect(venta.status).toBe(201);
      const emitida = await http.post(`/ventas/${venta.body.id}/emitir`);
      expect(emitida.status).toBe(201); // si no se emite, no hay evento y esto no prueba nada
      expect((await http.post(`/remitos/${remitoId}/facturar`).send({ ventaId: venta.body.id })).status).toBe(204);

      expect((await http.get(`/inventario/stock/${productoId}`)).body.cantidad).toBe(8);
      expect((await http.get(`/remitos/${remitoId}`)).body.estado).toBe('facturado');
    });

    const ventaDesdeLaGuia = (clienteId: string, productoId: string, remitoId: string, precio = 2490) =>
      http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        remitoOrigenId: remitoId,
        lineas: [{ productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitarioBruto: precio, tasaIva: '19' }],
      });

    // #56 (revisión del 28-11-2026): si fallaba el tercer paso, el reintento
    // sacaba una segunda factura al mismo cliente.
    it('la misma guía no se factura dos veces: la segunda venta se rechaza y dice cuál es la primera', async () => {
      const { clienteId, productoId, remitoId } = await guiaDespachada();
      const primera = await ventaDesdeLaGuia(clienteId, productoId, remitoId);
      expect(primera.status).toBe(201);
      const { id: primeraId } = primera.body as { id: string };

      const segunda = await ventaDesdeLaGuia(clienteId, productoId, remitoId);

      expect(segunda.status).toBe(409);
      expect(segunda.body).toMatchObject({ code: 'LA_GUIA_YA_TIENE_VENTA', ventaId: primeraId });
    });

    // #57: la venta de una guía no descuenta stock y no se compara con la
    // lista. Sin revisar la guía, se facturaba a cualquier precio.
    it('una venta que dice venir de una guía, a otro precio o de una guía que no existe, se rechaza', async () => {
      const { clienteId, productoId, remitoId } = await guiaDespachada();

      const aUnPeso = await ventaDesdeLaGuia(clienteId, productoId, remitoId, 1);
      const inventada = await ventaDesdeLaGuia(clienteId, productoId, '00000000-0000-4000-8000-0000000000dd');

      for (const rechazo of [aUnPeso, inventada]) {
        expect(rechazo.status).toBe(409);
        expect((rechazo.body as { code: string }).code).toBe('LA_VENTA_NO_CALZA_CON_LA_GUIA');
      }
      expect(((await http.get(`/remitos/${remitoId}`)).body as { estado: string }).estado).toBe('emitido');
    });

    it('sin la guía de origen, la venta descuenta como siempre', async () => {
      // El caso normal (venta de mostrador) no puede verse afectado por esto.
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });

      const venta = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        lineas: [
          { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 3, precioUnitarioBruto: 2490, tasaIva: '19' },
        ],
      });
      expect((await http.post(`/ventas/${venta.body.id}/emitir`)).status).toBe(201);

      expect((await http.get(`/inventario/stock/${productoId}`)).body.cantidad).toBe(17);
    });

    it('la venta guarda de qué guía viene', async () => {
      // Trazabilidad: sin esto, nadie puede explicar por qué esa venta no
      // descontó stock.
      const { clienteId, remitoId, productoId } = await guiaDespachada();

      const venta = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        remitoOrigenId: remitoId,
        lineas: [
          { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 12, precioUnitarioBruto: 2490, tasaIva: '19' },
        ],
      });

      expect((await http.get(`/ventas/${venta.body.id}`)).body.remitoOrigenId).toBe(remitoId);
    });
  });

  describe('POST /remitos/:id/facturar', () => {
    // POST /remitos/:id/facturar — enlaza un remito emitido con la venta que lo factura (RN-08).
    it('marca un remito emitido como facturado', async () => {
      const { clienteId, productoId, remitoId } = await guiaPorFacturar();
      const ventaId = await ventaDeLaGuia(remitoId, clienteId, productoId);

      const respuesta = await http.post(`/remitos/${remitoId}/facturar`).send({ ventaId });
      expect(respuesta.status).toBe(204);

      const remito = await http.get(`/remitos/${remitoId}`);
      expect(remito.body.estado).toBe('facturado');
    });

    // #57 (revisión del 28-11-2026): cualquier id servía, aunque la venta no
    // existiera, y la guía quedaba facturada sin factura.
    it('no la marca con una venta que no existe ni con una de mostrador', async () => {
      const { clienteId, productoId, remitoId } = await guiaPorFacturar();
      const deMostrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        lineas: [{ productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1, precioUnitarioBruto: 2490, tasaIva: '19' }],
      });
      const { id: deMostradorId } = deMostrador.body as { id: string };
      await http.post(`/ventas/${deMostradorId}/emitir`);

      const inventada = await http
        .post(`/remitos/${remitoId}/facturar`)
        .send({ ventaId: '00000000-0000-4000-8000-0000000000aa' });
      const deOtroLado = await http.post(`/remitos/${remitoId}/facturar`).send({ ventaId: deMostradorId });

      for (const rechazo of [inventada, deOtroLado]) {
        expect(rechazo.status).toBe(409);
        expect((rechazo.body as { code: string }).code).toBe('VENTA_NO_FACTURA_LA_GUIA');
      }
      expect(((await http.get(`/remitos/${remitoId}`)).body as { estado: string }).estado).toBe('emitido');
    });

    // POST /remitos/:id/anular — un remito ya facturado tampoco se puede anular (RN-09): la
    // reversa pasa por anular la venta, no el remito.
    it('rechaza anular un remito ya facturado con un 4xx', async () => {
      const { clienteId, productoId, remitoId } = await guiaPorFacturar();
      const ventaId = await ventaDeLaGuia(remitoId, clienteId, productoId);
      expect((await http.post(`/remitos/${remitoId}/facturar`).send({ ventaId })).status).toBe(204);

      const respuesta = await http.post(`/remitos/${remitoId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('REMITO_NO_ANULABLE');
    });

    // POST /remitos/:id/facturar — un remito en borrador (nunca emitido) no se puede facturar
    // (RemitoNoFacturableException).
    it('rechaza facturar un remito en borrador con un 4xx', async () => {
      const clienteId = await registrarCliente();
      const remitoId = await crearRemitoBorrador(clienteId);

      const respuesta = await http.post(`/remitos/${remitoId}/facturar`).send({ ventaId: '00000000-0000-4000-8000-0000000000aa' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('REMITO_NO_FACTURABLE');
    });
  });

  describe('GET /remitos/pendientes-facturar', () => {
    // GET /remitos/pendientes-facturar — lista los remitos emitidos aún sin factura asociada.
    it('lista un remito emitido y deja de listarlo tras facturarlo', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1 },
      });
      await http.post(`/remitos/${remitoId}/emitir`);

      const pendientesAntes = await http.get('/remitos/pendientes-facturar');
      expect(pendientesAntes.body.map((r: { id: string }) => r.id)).toContain(remitoId);

      const ventaId = await ventaDeLaGuia(remitoId, clienteId, productoId);
      expect((await http.post(`/remitos/${remitoId}/facturar`).send({ ventaId })).status).toBe(204);

      const pendientesDespues = await http.get('/remitos/pendientes-facturar');
      expect(pendientesDespues.body.map((r: { id: string }) => r.id)).not.toContain(remitoId);
    });
  });

  // La pantalla solo veía las pendientes: la guía facturada o anulada desaparecía.
  describe('GET /remitos?desde&hasta — todas las guías del período', () => {
    async function guiaEmitida(clienteId: string, productoId: string): Promise<string> {
      const remitoId = await crearRemitoBorrador(clienteId);
      await http.post(`/remitos/${remitoId}/items`).send({
        item: { productoId, descripcion: 'Cerveza Cristal 1L', cantidad: 1, precioUnitario: 2490 },
      });
      expect((await http.post(`/remitos/${remitoId}/emitir`)).status).toBe(201);
      return remitoId;
    }

    it('lista por facturar, facturadas y anuladas con su estado, y nada de otro negocio', async () => {
      const clienteId = await registrarCliente();
      const productoId = await crearProducto();
      const porFacturar = await guiaEmitida(clienteId, productoId);
      const facturada = await guiaEmitida(clienteId, productoId);
      const anulada = await guiaEmitida(clienteId, productoId);
      await crearRemitoBorrador(clienteId); // borrador: no aparece
      const ventaId = await ventaDeLaGuia(facturada, clienteId, productoId);
      expect((await http.post(`/remitos/${facturada}/facturar`).send({ ventaId })).status).toBe(204);
      expect((await http.post(`/remitos/${anulada}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(204);
      // Una guía de OTRO negocio con la misma fecha, escrita directo en la base.
      const ajena = '00000000-0000-4000-8000-0000000000bb';
      await app.get(DataSource).query(
        `INSERT INTO despacho_remitos (id, tenant_id, cliente_id, fecha, estado, numero, sucursal_id)
         SELECT $1, '00000000-0000-4000-8000-0000000000cc', cliente_id, fecha, 'emitido', 99, sucursal_id
         FROM despacho_remitos WHERE id = $2`,
        [ajena, porFacturar],
      );

      const respuesta = await http.get('/remitos').query({
        desde: '2026-07-01T00:00:00.000Z',
        hasta: '2026-07-31T23:59:59.999Z',
      });

      expect(respuesta.status).toBe(200);
      const guias = respuesta.body as Array<{ id: string; estado: string; clienteId: string; total: number | null }>;
      const estados = Object.fromEntries(guias.map((g) => [g.id, g.estado]));
      expect(estados).toEqual({ [porFacturar]: 'emitido', [facturada]: 'facturado', [anulada]: 'anulado' });
      expect(guias.every((g) => g.clienteId === clienteId && g.total === 2490)).toBe(true);
    });

    it('fuera del período no trae nada, y un período que no se entiende responde vacío', async () => {
      const clienteId = await registrarCliente();
      await guiaEmitida(clienteId, await crearProducto());

      const otroMes = await http.get('/remitos').query({ desde: '2026-08-01T00:00:00.000Z', hasta: '2026-08-31T23:59:59.999Z' });
      const roto = await http.get('/remitos').query({ desde: 'ayer', hasta: '2026-07-31T23:59:59.999Z' });

      expect(otroMes.body).toEqual([]);
      expect(roto.body).toEqual([]);
    });
  });

  /**
   * Pedidos: la distribuidora toma hoy para entregar mañana.
   *
   * Lo que importa que quede probado es que un pedido **no toca stock**: es una
   * promesa, no mercadería que salió. El stock se mueve cuando el pedido se
   * convierte en guía o en venta, que es cuando la mercadería sale de verdad.
   */
  describe('pedidos', () => {
    async function tomarPedido(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: '2026-08-02',
        items: [{ descripcion: 'Cerveza caja', cantidad: 3, precioUnitario: 12000 }],
        ...overrides,
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('no se toma un pedido de lo que está apagado en este local (revisión del 24-10)', async () => {
      const productoId = await crearProducto();
      const local = (await http.get(`/inventario/donde-se-vende/${productoId}`)).body as Array<{ sucursalId: string }>;
      expect((await http.put(`/inventario/donde-se-vende/${productoId}`).send({ sucursalId: local[0].sucursalId, seVende: false })).status).toBe(200);

      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: '2026-08-02',
        items: [{ productoId, descripcion: 'Cerveza caja', cantidad: 3, precioUnitario: 12000 }],
      });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('PRODUCTO_APAGADO_EN_ESTE_LOCAL');
      expect(respuesta.body.message).toContain('no se vende en este local');
    });

    it('el pedido queda pendiente, con lo que pidió el cliente y su total', async () => {
      const id = await tomarPedido();

      const pedido = await http.get(`/pedidos/${id}`);

      expect(pedido.status).toBe(200);
      expect(pedido.body.estado).toBe('pendiente');
      expect(pedido.body.items).toHaveLength(1);
      expect(pedido.body.total).toBe(36000);
    });

    it('NO descuenta stock: un pedido es una promesa, no mercadería que salió', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 50, motivo: 'compra' });

      await tomarPedido({
        items: [{ productoId, descripcion: 'Cerveza caja', cantidad: 3, precioUnitario: 12000 }],
      });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(50);
    });

    it('aparece en los pendientes hasta que se entrega', async () => {
      const id = await tomarPedido();

      const antes = await http.get('/pedidos');
      expect(antes.body.map((p: { id: string }) => p.id)).toContain(id);

      await http.patch(`/pedidos/${id}/entregar`).send({ documentoId: id });

      const despues = await http.get('/pedidos');
      expect(despues.body.map((p: { id: string }) => p.id)).not.toContain(id);
    });

    it('se puede armar primero y entregar después', async () => {
      const id = await tomarPedido();

      const preparado = await http.patch(`/pedidos/${id}/preparar`);
      expect(preparado.status).toBe(200);
      const pedido = await http.get(`/pedidos/${id}`);
      expect(pedido.body.estado).toBe('preparado');
    });

    it('se puede entregar directo, sin pasar por preparado', async () => {
      // El mostrador chico arma y entrega en el mismo acto: obligarlo a marcar
      // un paso intermedio sería pedirle algo que nadie va a hacer.
      const id = await tomarPedido();

      const entregado = await http.patch(`/pedidos/${id}/entregar`).send({ documentoId: id });

      expect(entregado.status).toBe(200);
      const pedido = await http.get(`/pedidos/${id}`);
      expect(pedido.body.estado).toBe('entregado');
      expect(pedido.body.documentoId).toBe(id);
    });

    it('lo retira el cliente en el mostrador: se entrega sin papel propio', async () => {
      // Antes el pedido que nadie iba a repartir se quedaba "en camino" para
      // siempre, con Anular como única salida.
      const id = await tomarPedido();

      const entregado = await http.patch(`/pedidos/${id}/entregar`).send({});

      expect(entregado.status).toBe(200);
      const pedido = await http.get(`/pedidos/${id}`);
      expect((pedido.body as { estado: string; documentoId: string | null }).estado).toBe('entregado');
      expect((pedido.body as { documentoId: string | null }).documentoId).toBeNull();
    });

    it('la lista de repartidores trae el nombre de la gente activa, sin correos ni permisos', async () => {
      const respuesta = await http.get('/pedidos/repartidores');

      expect(respuesta.status).toBe(200);
      const gente = respuesta.body as Array<Record<string, unknown>>;
      expect(gente.length).toBeGreaterThan(0);
      expect(Object.keys(gente[0]).sort()).toEqual(['id', 'nombre']);
    });

    it('un pedido entregado ya no se anula', async () => {
      // Deshacer una entrega es una nota de crédito o una devolución, no borrar
      // el pedido: la mercadería ya salió.
      const id = await tomarPedido();
      await http.patch(`/pedidos/${id}/entregar`).send({ documentoId: id });

      const anulado = await http.patch(`/pedidos/${id}/anular`);

      expect(anulado.status).toBe(409);
    });

    it('un pedido anulado desaparece de los pendientes', async () => {
      const id = await tomarPedido();

      await http.patch(`/pedidos/${id}/anular`);

      const pendientes = await http.get('/pedidos');
      expect(pendientes.body.map((p: { id: string }) => p.id)).not.toContain(id);
    });

    it('sin local activo no se toma un pedido', async () => {
      // Lo toma y lo entrega un local concreto.
      const clienteId = await crearCliente();
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);

      const respuesta = await request(app.getHttpServer())
        .post('/pedidos')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`)
        .send({
          clienteId,
          fechaEntrega: '2026-08-02',
          items: [{ descripcion: 'Cerveza caja', cantidad: 1, precioUnitario: 12000 }],
        });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('SIN_SUCURSAL_ACTIVA');
    });
  });


  /**
   * Rutas de reparto: la hoja del camión.
   *
   * Lo que importa que quede probado son los dos casos que el sistema anterior
   * no sabía representar: que una entrega puede FALLAR (no estaba, rechazó), y
   * que al cerrar el día lo que quedó sin entregar volvió al depósito.
   */
  describe('rutas de reparto', () => {
    const DIA = '2026-08-02';

    async function pedidoParaRuta(): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: DIA,
        items: [{ descripcion: 'Cerveza caja', cantidad: 2, precioUnitario: 12000 }],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function armarRuta(pedidoIds: string[]): Promise<string> {
      const respuesta = await http
        .post('/rutas')
        .send({ nombre: 'Zona sur', fecha: DIA, pedidoIds });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('la ruta guarda los pedidos EN EL ORDEN en que se mandan', async () => {
      // El orden lo pone quien conoce el barrio, no un cálculo por distancia.
      const primero = await pedidoParaRuta();
      const segundo = await pedidoParaRuta();

      await armarRuta([segundo, primero]);

      const rutas = await http.get(`/rutas?fecha=${DIA}`);
      expect(rutas.status).toBe(200);
      expect(rutas.body[0].paradas.map((p: { pedidoId: string }) => p.pedidoId)).toEqual([
        segundo,
        primero,
      ]);
      expect(rutas.body[0].paradas[0].orden).toBe(1);
    });

    it('una entrega puede fallar, y queda anotado por qué', async () => {
      const pedidoId = await pedidoParaRuta();
      const rutaId = await armarRuta([pedidoId]);

      const marcada = await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'no_estaba', notas: 'Local cerrado, pasar mañana' });

      expect(marcada.status).toBe(200);
      const rutas = await http.get(`/rutas?fecha=${DIA}`);
      expect(rutas.body[0].paradas[0].estado).toBe('no_estaba');
      expect(rutas.body[0].paradas[0].notas).toMatch(/Local cerrado/);
    });

    it('marcar una entrega saca la ruta a la calle sola', async () => {
      // El repartidor que sale apurado no aprieta el botón de salida; perder la
      // entrega por eso sería castigarlo por trabajar.
      const pedidoId = await pedidoParaRuta();
      const rutaId = await armarRuta([pedidoId]);

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

      const rutas = await http.get(`/rutas?fecha=${DIA}`);
      expect(rutas.body[0].estado).toBe('en_calle');
    });

    it('cuenta cuántas paradas quedan', async () => {
      const uno = await pedidoParaRuta();
      const dos = await pedidoParaRuta();
      const rutaId = await armarRuta([uno, dos]);

      await http.patch(`/rutas/${rutaId}/paradas/${uno}`).send({ estado: 'entregada' });

      const rutas = await http.get(`/rutas?fecha=${DIA}`);
      expect(rutas.body[0].pendientes).toBe(1);
    });

    it('al cerrar el día, lo que no se entregó volvió al depósito', async () => {
      // Dejarlo "por entregar" mentiría sobre lo que hay en la calle.
      const uno = await pedidoParaRuta();
      const dos = await pedidoParaRuta();
      const rutaId = await armarRuta([uno, dos]);
      await http.patch(`/rutas/${rutaId}/paradas/${uno}`).send({ estado: 'entregada' });

      await http.patch(`/rutas/${rutaId}/cerrar`);

      const rutas = await http.get(`/rutas?fecha=${DIA}`);
      expect(rutas.body[0].estado).toBe('cerrada');
      expect(rutas.body[0].pendientes).toBe(0);
      expect(rutas.body[0].paradas[1].estado).toBe('no_estaba');
    });

    it('una ruta cerrada ya no se toca', async () => {
      const pedidoId = await pedidoParaRuta();
      const rutaId = await armarRuta([pedidoId]);
      await http.patch(`/rutas/${rutaId}/cerrar`);

      const intento = await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'entregada' });

      expect(intento.status).toBe(409);
    });

    it('no se arma una ruta con el pedido de otro negocio (29-11-2026)', async () => {
      const propio = await pedidoParaRuta();
      // El pedido de OTRO negocio, escrito directo en la base: por la API no se puede tomar.
      const ajeno = '00000000-0000-4000-8000-0000000000dd';
      await app.get(DataSource).query(
        `INSERT INTO despacho_pedidos (id, tenant_id, sucursal_id, cliente_id, fecha_entrega, estado)
         SELECT $1, '00000000-0000-4000-8000-0000000000cc', sucursal_id, cliente_id, fecha_entrega, estado
         FROM despacho_pedidos WHERE id = $2`,
        [ajeno, propio],
      );

      const intento = await http.post('/rutas').send({ nombre: 'Zona sur', fecha: DIA, pedidoIds: [propio, ajeno] });

      expect(intento.status).toBe(404);
      expect(intento.body).toMatchObject({ code: 'PEDIDO_NO_ENCONTRADO' });
      expect((await http.get(`/rutas?fecha=${DIA}`)).body).toEqual([]);
    });

    it('lo devuelto en la puerta no puede pasar lo que llevaba el pedido (29-11-2026)', async () => {
      const productoId = await crearProducto({ nombre: 'Marraqueta', precio: 150 });
      const pedido = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: DIA,
        items: [{ productoId, descripcion: 'Marraqueta', cantidad: 200, precioUnitario: 150 }],
      });
      const { id: pedidoId } = pedido.body as { id: string };
      const rutaId = await armarRuta([pedidoId]);

      const intento = await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'entregada', devoluciones: [{ productoId, cantidad: 210 }] });

      expect(intento.status).toBe(409);
      expect(intento.body).toMatchObject({ code: 'DEVOLUCION_QUE_NO_CALZA' });
    });

    it('un pedido que no está en la ruta lo dice', async () => {
      const enLaRuta = await pedidoParaRuta();
      const afuera = await pedidoParaRuta();
      const rutaId = await armarRuta([enLaRuta]);

      const intento = await http
        .patch(`/rutas/${rutaId}/paradas/${afuera}`)
        .send({ estado: 'entregada' });

      // 404 y no 409: no es un conflicto de estado, es que esa parada no está
      // ahí. Lo decide el filtro global por el código de la excepción.
      expect(intento.status).toBe(404);
      expect(intento.body.code).toBe('PARADA_NO_ENCONTRADA');
    });

    /**
     * EL "NO ESTABA" DE HOY SE REPARTE MAÑANA (revisión del 28-11). El índice
     * único era solo sobre el pedido: armar la ruta del día siguiente con el
     * pedido que no se entregó daba error interno.
     */
    it('el pedido que no estaba se puede poner en la ruta de otro día', async () => {
      const pedidoId = await pedidoParaRuta();
      const hoy = await armarRuta([pedidoId]);
      await http.patch(`/rutas/${hoy}/paradas/${pedidoId}`).send({ estado: 'no_estaba', notas: 'Cerrado' });
      await http.patch(`/rutas/${hoy}/cerrar`);

      const manana = await http.post('/rutas').send({ nombre: 'Zona sur', fecha: '2026-08-03', pedidoIds: [pedidoId] });

      expect(manana.status).toBe(201);
      const rutas = (await http.get('/rutas?fecha=2026-08-03')).body as Array<{ paradas: Array<{ pedidoId: string; estado: string }> }>;
      expect(rutas[0].paradas).toEqual([expect.objectContaining({ pedidoId, estado: 'por_entregar' })]);
    });

    it('el que va por entregar o ya se entregó no entra en otra ruta: lo dice en palabras', async () => {
      const pedidoId = await pedidoParaRuta();
      await armarRuta([pedidoId]);

      const otra = await http.post('/rutas').send({ nombre: 'Zona norte', fecha: '2026-08-03', pedidoIds: [pedidoId] });

      expect(otra.status).toBe(409);
      expect((otra.body as { code: string }).code).toBe('PEDIDO_YA_VA_EN_OTRA_RUTA');
    });
  });

  /**
   * EL PEDIDO DEL BARRIO: entra por teléfono y sale con alguien.
   *
   * Los pedidos que había eran de distribuidora: van a un cliente con ficha y a
   * una fecha de entrega. El de la botillería es otro: lo pide alguien que no
   * está en ninguna ficha, dice su calle y corta, es para dentro de un rato y lo
   * lleva una persona en moto. La botillería es de los rubros que más reparte y
   * el fin de semana es la mitad de su semana.
   */
  describe('pedido con reparto', () => {
    async function pedidoADomicilio(overrides: Record<string, unknown> = {}): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: '2026-08-02',
        direccionEntrega: 'Los Aromos 1234, depto 302',
        telefonoContacto: '+56912345678',
        items: [{ descripcion: 'Seis cervezas', cantidad: 1, precioUnitario: 12000 }],
        ...overrides,
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('guarda a dónde se lleva y a qué teléfono llamar', async () => {
      // Sin esto, el reparto se seguía anotando en un papel al lado del teléfono.
      const id = await pedidoADomicilio();

      const pedido = await http.get(`/pedidos/${id}`);

      expect(pedido.body.direccionEntrega).toBe('Los Aromos 1234, depto 302');
      expect(pedido.body.telefonoContacto).toBe('+56912345678');
    });

    it('al despacharlo queda EN CAMINO y con quién lo lleva', async () => {
      const id = await pedidoADomicilio();
      const repartidorId = '11111111-1111-4111-8111-111111111111';

      const despachado = await http.patch(`/pedidos/${id}/despachar`).send({ repartidorId });

      expect(despachado.status).toBe(200);
      const pedido = await http.get(`/pedidos/${id}`);
      expect(pedido.body.estado).toBe('en_camino');
      expect(pedido.body.repartidorId).toBe(repartidorId);
    });

    it('el que va en camino SIGUE en la lista: la plata todavía no volvió', async () => {
      const id = await pedidoADomicilio();
      await http
        .patch(`/pedidos/${id}/despachar`)
        .send({ repartidorId: '11111111-1111-4111-8111-111111111111' });

      const lista = await http.get('/pedidos');

      expect(lista.body.map((p: { id: string }) => p.id)).toContain(id);
    });

    it('se entrega desde en camino, atado al documento', async () => {
      const id = await pedidoADomicilio();
      await http
        .patch(`/pedidos/${id}/despachar`)
        .send({ repartidorId: '11111111-1111-4111-8111-111111111111' });

      const entregado = await http.patch(`/pedidos/${id}/entregar`).send({ documentoId: id });

      expect(entregado.status).toBe(200);
      const pedido = await http.get(`/pedidos/${id}`);
      expect(pedido.body.estado).toBe('entregado');
    });

    it('un pedido ya entregado no se vuelve a despachar', async () => {
      const id = await pedidoADomicilio();
      await http.patch(`/pedidos/${id}/entregar`).send({ documentoId: id });

      const otra = await http
        .patch(`/pedidos/${id}/despachar`)
        .send({ repartidorId: '11111111-1111-4111-8111-111111111111' });

      expect(otra.status).toBe(409);
      expect(otra.body.code).toBe('TRANSICION_DE_PEDIDO_INVALIDA');
    });

    it('sin dirección propia se usa la de la ficha del cliente', async () => {
      // El pedido de la distribuidora sigue funcionando igual que siempre.
      const id = await pedidoADomicilio({ direccionEntrega: undefined, telefonoContacto: undefined });

      const pedido = await http.get(`/pedidos/${id}`);

      expect(pedido.body.direccionEntrega).toBeNull();
    });
  });

  /**
   * EL REPARTIDOR COBRA EN LA PUERTA, Y AL VOLVER RINDE.
   *
   * Era el peor agujero del rubro: la ruta marcaba "entregado" y no había dónde
   * decir que cobró ni con qué, así que la plata del día viajaba en un cuaderno
   * al lado del camión, que es justo lo que el sistema venía a reemplazar.
   *
   * La regla de fondo: mientras el camión está afuera, la plata está anotada
   * pero NO en la caja, porque está en el bolsillo del repartidor. Entra recién
   * al rendir.
   */
  describe('cobro en la puerta y rendición', () => {
    const DIA_COBRO = '2026-08-03';

    async function pedidoDeRuta(): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: DIA_COBRO,
        items: [{ descripcion: 'Cerveza caja', cantidad: 3, precioUnitario: 12000 }],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function rutaCon(pedidoIds: string[]): Promise<string> {
      const respuesta = await http
        .post('/rutas')
        .send({ nombre: 'Zona norte', fecha: DIA_COBRO, pedidoIds });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function cuentaDeCaja(): Promise<string> {
      const respuesta = await http
        .post('/cuentas')
        .send({ nombre: 'Caja del día', tipo: 'caja', saldoInicial: 0 });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('la entrega guarda cuánto cobró y con qué', async () => {
      const pedidoId = await pedidoDeRuta();
      const rutaId = await rutaCon([pedidoId]);

      const marcada = await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

      expect(marcada.status).toBe(200);
      const rutas = await http.get(`/rutas?fecha=${DIA_COBRO}`);
      const ruta = rutas.body.find((r: { id: string }) => r.id === rutaId);
      expect(ruta.paradas[0].cobrado).toBe(36000);
      expect(ruta.paradas[0].medioPago).toBe('efectivo');
      expect(ruta.totalCobrado).toBe(36000);
    });

    it('la entrega que quedó fiada no trae plata', async () => {
      // Es la mitad del negocio de la distribuidora: se entrega y se cobra a
      // fin de mes. Anotar cero sería distinto de no anotar nada.
      const pedidoId = await pedidoDeRuta();
      const rutaId = await rutaCon([pedidoId]);

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

      const rutas = await http.get(`/rutas?fecha=${DIA_COBRO}`);
      const ruta = rutas.body.find((r: { id: string }) => r.id === rutaId);
      expect(ruta.paradas[0].cobrado).toBeNull();
      expect(ruta.totalCobrado).toBe(0);
    });

    it('una entrega FALLIDA no puede traer plata', async () => {
      // Plata anotada en una entrega que no ocurrió es plata que nadie va a
      // poder explicar al cerrar el día.
      const pedidoId = await pedidoDeRuta();
      const rutaId = await rutaCon([pedidoId]);

      const intento = await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'rechazo', cobrado: 36000, medioPago: 'efectivo' });

      expect(intento.status).toBe(409);
      expect(intento.body.code).toBe('COBRO_SIN_ENTREGA');
    });

    it('separa lo cobrado por medio de pago: es contra lo que se cuenta el cajón', async () => {
      const uno = await pedidoDeRuta();
      const dos = await pedidoDeRuta();
      const rutaId = await rutaCon([uno, dos]);

      await http
        .patch(`/rutas/${rutaId}/paradas/${uno}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });
      await http
        .patch(`/rutas/${rutaId}/paradas/${dos}`)
        .send({ estado: 'entregada', cobrado: 20000, medioPago: 'transferencia' });

      const rutas = await http.get(`/rutas?fecha=${DIA_COBRO}`);
      const ruta = rutas.body.find((r: { id: string }) => r.id === rutaId);
      const porMedio = Object.fromEntries(
        ruta.cobradoPorMedio.map((m: { medioPago: string; monto: number }) => [m.medioPago, m.monto]),
      );
      expect(porMedio).toEqual({ efectivo: 36000, transferencia: 20000 });
      expect(ruta.totalCobrado).toBe(56000);
    });

    it('MIENTRAS EL CAMIÓN ESTÁ AFUERA la plata NO está en la caja', async () => {
      // Está en el bolsillo del repartidor. Decir que está en el cajón sería
      // mentirle al arqueo de quien cuenta la plata esa tarde.
      const cuentaId = await cuentaDeCaja();
      const pedidoId = await pedidoDeRuta();
      const rutaId = await rutaCon([pedidoId]);

      await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body.saldo).toBe(0);
    });

    it('al rendir, la plata entra a la caja separada por medio', async () => {
      const cuentaId = await cuentaDeCaja();
      const uno = await pedidoDeRuta();
      const dos = await pedidoDeRuta();
      const rutaId = await rutaCon([uno, dos]);
      await http
        .patch(`/rutas/${rutaId}/paradas/${uno}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });
      await http
        .patch(`/rutas/${rutaId}/paradas/${dos}`)
        .send({ estado: 'entregada', cobrado: 20000, medioPago: 'transferencia' });

      const rendicion = await http.patch(`/rutas/${rutaId}/cerrar`).send({ cuentaId });

      expect(rendicion.status).toBe(200);
      expect(rendicion.body.entregadas).toBe(2);
      expect(rendicion.body.total).toBe(56000);
      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body.saldo).toBe(56000);
      // Dos movimientos, uno por medio: el efectivo se cuenta con la mano y la
      // transferencia se mira en el banco.
      const movimientos = await http.get(`/cuentas/${cuentaId}/movimientos`);
      const medios = movimientos.body
        .filter((m: { medioPago: string | null }) => m.medioPago !== null)
        .map((m: { medioPago: string }) => m.medioPago);
      expect(new Set(medios)).toEqual(new Set(['efectivo', 'transferencia']));
    });

    it('la rendición cuenta las que volvieron sin entregar', async () => {
      const uno = await pedidoDeRuta();
      const dos = await pedidoDeRuta();
      const tres = await pedidoDeRuta();
      const rutaId = await rutaCon([uno, dos, tres]);
      await http
        .patch(`/rutas/${rutaId}/paradas/${uno}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });
      await http.patch(`/rutas/${rutaId}/paradas/${dos}`).send({ estado: 'rechazo' });

      const rendicion = await http.patch(`/rutas/${rutaId}/cerrar`).send({});

      expect(rendicion.body.entregadas).toBe(1);
      expect(rendicion.body.rechazos).toBe(1);
      // La que quedó pendiente volvió en el camión: dejarla "por entregar"
      // mentiría sobre lo que hay en la calle.
      expect(rendicion.body.noEstaba).toBe(1);
    });

    it('sin cuenta de caja rinde igual, pero la plata no entra a ninguna', async () => {
      // El que no lleva caja en el sistema igual necesita el número del día.
      const pedidoId = await pedidoDeRuta();
      const rutaId = await rutaCon([pedidoId]);
      await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

      const rendicion = await http.patch(`/rutas/${rutaId}/cerrar`).send({});

      expect(rendicion.status).toBe(200);
      expect(rendicion.body.total).toBe(36000);
    });

    it('cambiar la entrega a fallida se lleva la plata con ella', async () => {
      // Si no, quedaría sumando en la rendición sin ninguna entrega detrás.
      const pedidoId = await pedidoDeRuta();
      const rutaId = await rutaCon([pedidoId]);
      await http
        .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
        .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'no_estaba' });

      const rutas = await http.get(`/rutas?fecha=${DIA_COBRO}`);
      const ruta = rutas.body.find((r: { id: string }) => r.id === rutaId);
      expect(ruta.totalCobrado).toBe(0);
    });
  });

  /**
   * LOS DOS CIRCUITOS DE LA DISTRIBUIDORA.
   *
   * Son dos formas reales de trabajar y ninguna es la correcta:
   *
   * - `al_entregar`: el repartidor marca entregada y ahí sale la boleta. La
   *   mercadería se considera del depósito hasta que se entrega, así que lo que
   *   vuelve rechazado nunca salió y no hay nada que reponer. Es la chica.
   * - `con_guia`: al cargar el camión sale una guía por pedido y ahí baja el
   *   stock, porque la mercadería se subió al camión de verdad. Lo rechazado
   *   repone stock al cerrar la ruta. Es la grande.
   *
   * Forzar una sola dejaba a la mitad del rubro ajustando el stock a mano.
   */
  describe('circuito de despacho', () => {
    const DIA_CIRCUITO = '2026-08-04';

    async function circuito(cual: 'al_entregar' | 'con_guia') {
      // La configuración la crea el alta del tenant; esta suite firma tokens de
      // un tenant sintético que no pasa por ahí.
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await app
        .get(DataSource)
        .query(`UPDATE tenancy_configuraciones SET circuito_despacho = $1 WHERE tenant_id = $2`, [
          cual,
          TENANT_ID_PRUEBA,
        ]);
    }

    /** Un producto con stock cargado, para poder mirar cómo se mueve. */
    async function productoConStock(cantidad: number): Promise<string> {
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Cerveza caja', precio: 12000, tasaIva: '19' });
      expect(creado.status).toBe(201);
      await http
        .post(`/inventario/stock/${creado.body.id}/entrada`)
        .send({ cantidad, motivo: 'compra' });
      return creado.body.id;
    }

    async function stockDe(productoId: string): Promise<number> {
      const stock = await http.get(`/inventario/stock/${productoId}`);
      return Number(stock.body.cantidad);
    }

    async function pedidoDe(productoId: string, cantidad: number): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: DIA_CIRCUITO,
        items: [
          { productoId, descripcion: 'Cerveza caja', cantidad, precioUnitario: 12000 },
        ],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function rutaCon(pedidoIds: string[]): Promise<string> {
      const respuesta = await http
        .post('/rutas')
        .send({ nombre: 'Zona centro', fecha: DIA_CIRCUITO, pedidoIds });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    describe('al entregar', () => {
      beforeEach(() => circuito('al_entregar'));

      it('la mercadería NO sale del depósito al cargar el camión', async () => {
        const productoId = await productoConStock(20);
        const rutaId = await rutaCon([await pedidoDe(productoId, 3)]);

        await http.patch(`/rutas/${rutaId}/salir`).send({});

        expect(await stockDe(productoId)).toBe(20);
      });

      it('al marcar la entrega sale la venta y BAJA el stock', async () => {
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);

        await http
          .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
          .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

        expect(await stockDe(productoId)).toBe(17);
        const pedido = await http.get(`/pedidos/${pedidoId}`);
        expect(pedido.body.estado).toBe('entregado');
        expect(pedido.body.documentoId).not.toBeNull();
      });

      /**
       * SIN SII, EL REPARTO SALE CON COMPROBANTE INTERNO (hallazgo H13 de la
       * revisión del hallazgo D, 03-12-2026). Con el SII apagado, la "boleta
       * sin folio" entraba al libro del contador con su IVA.
       */
      it('con el SII apagado la venta del reparto es comprobante interno; con el SII, boleta', async () => {
        const entregar = async () => {
          const productoId = await productoConStock(20);
          const pedidoId = await pedidoDe(productoId, 1);
          const rutaId = await rutaCon([pedidoId]);
          await http
            .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
            .send({ estado: 'entregada', cobrado: 12000, medioPago: 'efectivo' });
          const { documentoId } = (await http.get(`/pedidos/${pedidoId}`)).body as { documentoId: string };
          const filas: Array<{ tipo_documento: string }> = await app
            .get(DataSource)
            .query(`SELECT tipo_documento FROM comprobantes_venta WHERE id = $1`, [documentoId]);
          return filas[0].tipo_documento;
        };

        // El negocio de pruebas emite con el SII.
        expect(await entregar()).toBe('boleta');

        // Se apaga el SII en Configuración.
        await app
          .get(DataSource)
          .query(
            `UPDATE tenancy_configuraciones SET jsonb_modulos = jsonb_modulos || '{"emiteConSii":false}'::jsonb WHERE tenant_id = $1`,
            [TENANT_ID_PRUEBA],
          );
        app.get(VigenciaDelPlanCache, { strict: false }).olvidarTodo();
        expect(await entregar()).toBe('ticket');
      });

      it('lo RECHAZADO no toca el stock: nunca salió del depósito', async () => {
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);

        await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'rechazo' });
        await http.patch(`/rutas/${rutaId}/cerrar`).send({});

        expect(await stockDe(productoId)).toBe(20);
      });

      // Auditoría del 19-10: el renglón sin precio salía a $0 en la boleta del
      // reparto, y todo iba con IVA 19 % aunque el producto fuera exento.
      it('lo anotado sin precio toma el de lista, y la boleta respeta el IVA del producto', async () => {
        const huevos = ((await http.post('/productos').send({ nombre: 'Huevos', precio: 3000, tasaIva: '0' })).body as { id: string }).id;
        await http.post(`/inventario/stock/${huevos}/entrada`).send({ cantidad: 10, motivo: 'compra' });
        type PedidoLeido = { items: Array<{ precioUnitario: number }>; documentoId: string };
        const leerPedido = async (id: string) => (await http.get(`/pedidos/${id}`)).body as PedidoLeido;
        const pedido = await http.post('/pedidos').send({
          clienteId: await crearCliente(),
          fechaEntrega: DIA_CIRCUITO,
          items: [{ productoId: huevos, descripcion: 'Huevos', cantidad: 2 }],
        });
        expect(pedido.status).toBe(201);
        const pedidoId = (pedido.body as { id: string }).id;
        expect((await leerPedido(pedidoId)).items[0].precioUnitario).toBe(3000);
        const rutaId = await rutaCon([pedidoId]);

        await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

        const venta = await http.get(`/ventas/${(await leerPedido(pedidoId)).documentoId}`);
        expect((venta.body as { totales: { total: number; iva: number } }).totales).toMatchObject({ total: 6000, iva: 0 });
      });

      // Re-auditoría del 19-10 y decisión del dueño del 23-10: lo anotado sin
      // precio toma el mismo precio que en el mostrador, no siempre el de lista.
      describe('el precio de lo anotado sin precio es el del mostrador', () => {
        type PedidoLeido = { items: Array<{ precioUnitario: number }> };
        async function bebidaConEscalon(): Promise<string> {
          const id = ((await http.post('/productos').send({ nombre: 'Bebida 3L', precio: 2500, tasaIva: '19' })).body as {
            id: string;
          }).id;
          const escalones = await http.patch(`/productos/${id}/escalones`).send({ escalones: [{ desde: 12, precio: 2000 }] });
          expect(escalones.status).toBe(200);
          return id;
        }
        async function precioDelPedido(clienteId: string, productoId: string, cantidad: number): Promise<number> {
          const r = await http.post('/pedidos').send({
            clienteId,
            fechaEntrega: DIA_CIRCUITO,
            items: [{ productoId, descripcion: 'Bebida 3L', cantidad }],
          });
          expect(r.status).toBe(201);
          return ((await http.get(`/pedidos/${(r.body as { id: string }).id}`)).body as PedidoLeido).items[0].precioUnitario;
        }

        it('por caja toma el escalón mayorista; de a una, el de lista', async () => {
          const bebida = await bebidaConEscalon();
          const almacen = await crearCliente();
          expect(await precioDelPedido(almacen, bebida, 24)).toBe(2000);
          expect(await precioDelPedido(almacen, bebida, 2)).toBe(2500);
        });

        it('el precio pactado con el cliente gana sobre el escalón y la lista', async () => {
          const bebida = await bebidaConEscalon();
          const almacen = await crearCliente();
          const pactado = await http.put('/precios-cliente').send({ productoId: bebida, clienteId: almacen, precio: 1800 });
          expect(pactado.status).toBeLessThan(300);
          expect(await precioDelPedido(almacen, bebida, 24)).toBe(1800);
          expect(await precioDelPedido(almacen, bebida, 1)).toBe(1800);
          // Y el pactado es de ESE cliente: otro paga el de siempre.
          expect(await precioDelPedido(await crearCliente(), bebida, 1)).toBe(2500);
        });
      });

      it('un renglón escrito a mano sin precio no se acepta', async () => {
        const respuesta = await http.post('/pedidos').send({
          clienteId: await crearCliente(),
          fechaEntrega: DIA_CIRCUITO,
          items: [{ descripcion: 'Seis bolsas de pan', cantidad: 6 }],
        });
        expect(respuesta.status).toBe(409);
        expect(respuesta.body as { code: string; message: string }).toMatchObject({
          code: 'RENGLON_SIN_PRECIO',
          message: expect.stringContaining('Seis bolsas de pan') as unknown,
        });
      });

      it('anular un pedido que va en la ruta lo saca de ella, y su boleta no sale (28-11)', async () => {
        // Antes la parada seguía ahí: al marcarla "Entregada" salía la boleta
        // del pedido anulado y bajaba el stock.
        const productoId = await productoConStock(20);
        const queda = await pedidoDe(productoId, 2);
        const anulado = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([anulado, queda]);

        expect((await http.patch(`/pedidos/${anulado}/anular`)).status).toBe(200);

        const rutas = (await http.get(`/rutas?fecha=${DIA_CIRCUITO}`)).body as Array<{
          id: string;
          paradas: Array<{ pedidoId: string; orden: number }>;
        }>;
        const ruta = rutas.find((r) => r.id === rutaId);
        expect(ruta?.paradas.map((p) => [p.pedidoId, p.orden])).toEqual([[queda, 1]]);
        const marcada = await http.patch(`/rutas/${rutaId}/paradas/${anulado}`).send({ estado: 'entregada' });
        expect(marcada.status).toBeGreaterThanOrEqual(400);
        expect(await stockDe(productoId)).toBe(20);
      });

      it('marcar la entrega dos veces NO emite dos boletas', async () => {
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);

        await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });
        await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

        // Una sola vez descontado: dos boletas por la misma mercadería sería
        // doble IVA declarado y stock de menos.
        expect(await stockDe(productoId)).toBe(17);
      });

      // Re-auditoría del 19-10: la parada quedaba entregada ANTES de que
      // saliera la boleta, y sin candado.
      describe('una boleta por parada, y la parada no queda entregada sin ella', () => {
        type Ruta = { id: string; paradas: Array<{ pedidoId: string; estado: string }> };
        const paradaDe = async (rutaId: string, pedidoId: string) => {
          const rutas = (await http.get(`/rutas?fecha=${DIA_CIRCUITO}`)).body as Ruta[];
          return rutas.find((r) => r.id === rutaId)?.paradas.find((p) => p.pedidoId === pedidoId)?.estado;
        };
        const boletasDe = async (pedidoId: string) =>
          (
            await app
              .get(DataSource)
              .query<Array<{ n: number }>>(
                // La fiada lleva su propia clave (`:fiado`, 29-11-2026): cuentan las dos.
                `SELECT count(*)::int AS n FROM comprobantes_venta WHERE clave_idempotencia LIKE $1`,
                [`reparto:pedido:${pedidoId}%`],
              )
          )[0].n;

        afterEach(() => jest.restoreAllMocks());

        it('si la boleta no sale, la parada sigue por entregar; el reintento la emite y la entrega', async () => {
          const productoId = await productoConStock(20);
          const pedidoId = await pedidoDe(productoId, 3);
          const rutaId = await rutaCon([pedidoId]);
          jest
            .spyOn(app.get(DocumentoDePedidoPort), 'emitirVenta')
            .mockRejectedValueOnce(new Error('se cortó la conexión con ventas'));

          const fallida = await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

          expect(fallida.status).toBeGreaterThanOrEqual(500);
          // Antes quedaba "entregada" sin boleta, y como el pedido no tenía
          // documento nadie volvía a emitirla.
          expect(await paradaDe(rutaId, pedidoId)).toBe('por_entregar');
          expect(await stockDe(productoId)).toBe(20);

          const reintento = await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });
          expect(reintento.status).toBe(200);
          expect(await paradaDe(rutaId, pedidoId)).toBe('entregada');
          expect(await boletasDe(pedidoId)).toBe(1);
          expect(await stockDe(productoId)).toBe(17);
        });

        it('dos toques A LA VEZ en "Entregada" emiten UNA boleta', async () => {
          const productoId = await productoConStock(20);
          const pedidoId = await pedidoDe(productoId, 3);
          const rutaId = await rutaCon([pedidoId]);

          const respuestas = await Promise.all([
            http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' }),
            http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' }),
          ]);

          expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
          const ventas = await app
            .get(DataSource)
            .query<Array<{ n: number }>>(
              `SELECT count(*)::int AS n FROM comprobantes_venta WHERE cliente_id = (SELECT cliente_id FROM despacho_pedidos WHERE id = $1)`,
              [pedidoId],
            );
          expect(ventas[0].n).toBe(1);
          expect(await stockDe(productoId)).toBe(17);
        });

        it('dos paradas de la misma ruta marcadas A LA VEZ quedan las dos', async () => {
          const productoId = await productoConStock(20);
          const uno = await pedidoDe(productoId, 2);
          const dos = await pedidoDe(productoId, 3);
          const rutaId = await rutaCon([uno, dos]);

          await Promise.all([
            http.patch(`/rutas/${rutaId}/paradas/${uno}`).send({ estado: 'entregada' }),
            http.patch(`/rutas/${rutaId}/paradas/${dos}`).send({ estado: 'rechazo' }),
          ]);

          // Antes la segunda reescribía la ruta con su copia vieja y una de las
          // dos volvía a "por entregar".
          expect(await paradaDe(rutaId, uno)).toBe('entregada');
          expect(await paradaDe(rutaId, dos)).toBe('rechazo');
        });
      });

      // "QUEDÓ FIADA" ES FIADO (29-11-2026): sale a crédito a la cuenta del
      // cliente y pasa por su tope, como en Vender.
      describe('quedó fiada', () => {
        const ventaDelPedido = async (pedidoId: string) => {
          const { documentoId } = (await http.get(`/pedidos/${pedidoId}`)).body as { documentoId: string };
          return (await http.get(`/ventas/${documentoId}`)).body as { formaPago: string };
        };

        it('la venta sale a crédito', async () => {
          const productoId = await productoConStock(20);
          const pedidoId = await pedidoDe(productoId, 3);
          const rutaId = await rutaCon([pedidoId]);

          const marcada = await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

          expect(marcada.status).toBe(200);
          expect(await ventaDelPedido(pedidoId)).toMatchObject({ formaPago: 'credito' });
        });

        it('el tope del cliente frena al repartidor, y todavía la puede cobrar en la puerta', async () => {
          const productoId = await productoConStock(20);
          const pedidoId = await pedidoDe(productoId, 3);
          const rutaId = await rutaCon([pedidoId]);
          await app
            .get(DataSource)
            .query(
              `UPDATE clientes_clientes SET tope_fiado = 1000 WHERE id = (SELECT cliente_id FROM despacho_pedidos WHERE id = $1)`,
              [pedidoId],
            );

          const fiada = await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

          expect(fiada.status).toBe(409);
          expect(fiada.body).toMatchObject({ code: 'TOPE_DE_FIADO_SUPERADO' });
          expect(await stockDe(productoId)).toBe(20);

          const cobrada = await http
            .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
            .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

          expect(cobrada.status).toBe(200);
          expect(await ventaDelPedido(pedidoId)).toMatchObject({ formaPago: 'contado' });
          expect(await stockDe(productoId)).toBe(17);
        });
      });

      it('al rendir, el cobro queda imputado a SU venta y la deuda no se infla', async () => {
        const cuenta = await http
          .post('/cuentas')
          .send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);
        await http
          .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
          .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

        const rendicion = await http
          .patch(`/rutas/${rutaId}/cerrar`)
          .send({ cuentaId: cuenta.body.id });

        expect(rendicion.body.total).toBe(36000);
        const saldo = await http.get(`/cuentas/${cuenta.body.id}`);
        // La plata entra UNA vez: por la imputación a la venta, no además como
        // movimiento suelto.
        expect(saldo.body.saldo).toBe(36000);
      });

      it('cobró más que la boleta: la ruta se cierra igual y entra toda la plata (S36, 28-11)', async () => {
        // Antes la ruta se guardaba cerrada y el cobro de $50.000 contra una
        // boleta de $36.000 se rechazaba: la plata quedaba fuera de la caja y
        // la ruta ya no se podía rendir.
        const cuentaId = ((await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 })).body as { id: string }).id;
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);
        await http
          .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
          .send({ estado: 'entregada', cobrado: 50000, medioPago: 'efectivo' });

        const rendicion = await http.patch(`/rutas/${rutaId}/cerrar`).send({ cuentaId });

        expect(rendicion.status).toBe(200);
        expect((rendicion.body as { total: number }).total).toBe(50000);
        // $36.000 imputados a la boleta y $14.000 sueltos: lo que trajo el camión.
        expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(50000);
        const rutas = (await http.get(`/rutas?fecha=${DIA_CIRCUITO}`)).body as Array<{ id: string; estado: string }>;
        expect(rutas.find((r) => r.id === rutaId)?.estado).toBe('cerrada');
      });
    });

    describe('con guía', () => {
      beforeEach(() => circuito('con_guia'));

      it('al cargar el camión SALE la mercadería del depósito', async () => {
        const productoId = await productoConStock(20);
        const rutaId = await rutaCon([await pedidoDe(productoId, 3)]);

        await http.patch(`/rutas/${rutaId}/salir`).send({});

        expect(await stockDe(productoId)).toBe(17);
      });

      it('el pedido anulado sale de la ruta y el camión no le saca guía (28-11)', async () => {
        const productoId = await productoConStock(20);
        const queda = await pedidoDe(productoId, 2);
        const anulado = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([anulado, queda]);
        expect((await http.patch(`/pedidos/${anulado}/anular`)).status).toBe(200);

        const salio = await http.patch(`/rutas/${rutaId}/salir`).send({});

        expect(salio.status).toBe(200);
        // Sale solo la guía del que quedó: 20 - 2.
        expect(await stockDe(productoId)).toBe(18);
      });

      it('lo RECHAZADO vuelve al depósito al cerrar la ruta', async () => {
        // Es el hueco que faltaba: sin esto el sistema seguía diciendo que esa
        // mercadería andaba en la calle.
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);
        await http.patch(`/rutas/${rutaId}/salir`).send({});
        expect(await stockDe(productoId)).toBe(17);

        await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'rechazo' });
        await http.patch(`/rutas/${rutaId}/cerrar`).send({});

        expect(await stockDe(productoId)).toBe(20);
      });

      it('lo ENTREGADO se queda afuera: se factura después en la oficina', async () => {
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);
        await http.patch(`/rutas/${rutaId}/salir`).send({});

        await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });
        await http.patch(`/rutas/${rutaId}/cerrar`).send({});

        expect(await stockDe(productoId)).toBe(17);
      });

      it('lo cobrado en la puerta entra a la caja y no se imputa a la guía, que no es una venta (28-11)', async () => {
        const cuentaId = ((await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 })).body as { id: string }).id;
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);
        await http.patch(`/rutas/${rutaId}/salir`).send({});
        const guiaId = ((await http.get(`/pedidos/${pedidoId}`)).body as { documentoId: string | null }).documentoId;
        expect(guiaId).toEqual(expect.any(String));
        await http
          .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
          .send({ estado: 'entregada', cobrado: 36000, medioPago: 'efectivo' });

        const rendicion = await http.patch(`/rutas/${rutaId}/cerrar`).send({ cuentaId });

        expect(rendicion.status).toBe(200);
        expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(36000);
        const imputadas: Array<{ n: number }> = await app
          .get(DataSource)
          .query(`SELECT count(*)::int AS n FROM tesoreria_imputaciones_cobro WHERE venta_id = $1`, [guiaId]);
        expect(imputadas[0].n).toBe(0);
      });

      it('la que quedó sin marcar también vuelve: el camión volvió con ella', async () => {
        const productoId = await productoConStock(20);
        const pedidoId = await pedidoDe(productoId, 3);
        const rutaId = await rutaCon([pedidoId]);
        await http.patch(`/rutas/${rutaId}/salir`).send({});

        await http.patch(`/rutas/${rutaId}/cerrar`).send({});

        expect(await stockDe(productoId)).toBe(20);
      });
    });
  });

  /**
   * LOS CAJONES Y SIFONES QUE VIAJAN.
   *
   * El envase retornable que ya existía es de mostrador: se cobra y se devuelve
   * ahí mismo. En la distribuidora el envase VIAJA, y el saldo de cada cliente
   * se lleva en una libreta que nadie cuadra: todos los años se pierden unos
   * cuantos y nadie sabe dónde quedaron.
   */
  describe('envases que salen y vuelven en el camión', () => {
    const DIA_ENVASES = '2026-08-05';

    async function pedidoDeEnvases(clienteId: string): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId,
        fechaEntrega: DIA_ENVASES,
        items: [{ descripcion: 'Cerveza caja', cantidad: 12, precioUnitario: 12000 }],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function rutaDeEnvases(pedidoIds: string[]): Promise<string> {
      const respuesta = await http
        .post('/rutas')
        .send({ nombre: 'Zona envases', fecha: DIA_ENVASES, pedidoIds });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('anota los que dejó y los vacíos que trajo de ese cliente', async () => {
      const clienteId = await crearCliente();
      const pedidoId = await pedidoDeEnvases(clienteId);
      const rutaId = await rutaDeEnvases([pedidoId]);

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({
        estado: 'entregada',
        envasesDejados: 12,
        envasesRecuperados: 8,
      });

      const rutas = await http.get(`/rutas?fecha=${DIA_ENVASES}`);
      const ruta = rutas.body.find((r: { id: string }) => r.id === rutaId);
      expect(ruta.paradas[0].envasesDejados).toBe(12);
      expect(ruta.paradas[0].envasesRecuperados).toBe(8);
      // Quedaron 4 afuera en esta vuelta.
      expect(ruta.envasesEnLaCalle).toBe(4);
    });

    it('dice EN PODER DE QUIÉN quedaron: es lo que se pierde todos los años', async () => {
      const uno = await crearCliente();
      const dos = await crearCliente();
      const rutaId = await rutaDeEnvases([
        await pedidoDeEnvases(uno),
        await pedidoDeEnvases(dos),
      ]);
      const rutas0 = await http.get(`/rutas?fecha=${DIA_ENVASES}`);
      const paradas = rutas0.body.find((r: { id: string }) => r.id === rutaId).paradas;

      await http.patch(`/rutas/${rutaId}/paradas/${paradas[0].pedidoId}`).send({
        estado: 'entregada',
        envasesDejados: 12,
        envasesRecuperados: 8,
      });
      await http.patch(`/rutas/${rutaId}/paradas/${paradas[1].pedidoId}`).send({
        estado: 'entregada',
        envasesDejados: 6,
        envasesRecuperados: 6,
      });

      const respuesta = await http.get('/rutas/envases');

      expect(respuesta.status).toBe(200);
      const porCliente = new Map(
        respuesta.body.map((f: { clienteId: string; enSuPoder: number }) => [
          f.clienteId,
          f.enSuPoder,
        ]),
      );
      expect(porCliente.get(uno)).toBe(4);
      // El que devolvió todo lo que recibió no debe nada, pero aparece igual:
      // el saldo en cero también es información.
      expect(porCliente.get(dos)).toBe(0);
    });

    it('el saldo se acumula entre vueltas: un cajón de marzo sigue afuera en agosto', async () => {
      const clienteId = await crearCliente();
      const primera = await rutaDeEnvases([await pedidoDeEnvases(clienteId)]);
      const paradas1 = (await http.get(`/rutas?fecha=${DIA_ENVASES}`)).body.find(
        (r: { id: string }) => r.id === primera,
      ).paradas;
      await http
        .patch(`/rutas/${primera}/paradas/${paradas1[0].pedidoId}`)
        .send({ estado: 'entregada', envasesDejados: 10, envasesRecuperados: 0 });

      const segunda = await rutaDeEnvases([await pedidoDeEnvases(clienteId)]);
      const rutaDos = (await http.get(`/rutas?fecha=${DIA_ENVASES}`)).body.find(
        (r: { id: string }) => r.id === segunda,
      );
      await http
        .patch(`/rutas/${segunda}/paradas/${rutaDos.paradas[0].pedidoId}`)
        .send({ estado: 'entregada', envasesDejados: 4, envasesRecuperados: 6 });

      const respuesta = await http.get('/rutas/envases');

      const fila = respuesta.body.find((f: { clienteId: string }) => f.clienteId === clienteId);
      // 10 + 4 dejados, 6 devueltos: le quedan 8.
      expect(fila.enSuPoder).toBe(8);
    });

    it('el cliente al que nunca se le dejó un envase no aparece', async () => {
      // La lista es para ir a buscar cajones, no para leer a todos los clientes.
      const clienteId = await crearCliente();
      const pedidoId = await pedidoDeEnvases(clienteId);
      const rutaId = await rutaDeEnvases([pedidoId]);
      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({ estado: 'entregada' });

      const respuesta = await http.get('/rutas/envases');

      expect(
        respuesta.body.some((f: { clienteId: string }) => f.clienteId === clienteId),
      ).toBe(false);
    });
  });

  /**
   * VUELVE EL PAN QUE EL ALMACÉN NO VENDIÓ.
   *
   * En el reparto la entrega es parcial la mitad de las veces: salieron 200
   * marraquetas, el almacén se queda con 170 y devuelve 30. Con una parada que
   * solo podía estar "entregada" o "rechazada", esas 30 se facturaban igual y
   * el panadero las descubría al cuadrar a fin de mes.
   */
  describe('entrega parcial y lo que vuelve', () => {
    const DIA_PARCIAL = '2026-08-06';

    async function circuitoDe(cual: 'al_entregar' | 'con_guia') {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await app
        .get(DataSource)
        .query(`UPDATE tenancy_configuraciones SET circuito_despacho = $1 WHERE tenant_id = $2`, [
          cual,
          TENANT_ID_PRUEBA,
        ]);
    }

    async function panConStock(cantidad: number): Promise<string> {
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Marraqueta', precio: 100, tasaIva: '19' });
      await http
        .post(`/inventario/stock/${creado.body.id}/entrada`)
        .send({ cantidad, motivo: 'produccion' });
      return creado.body.id;
    }

    async function pedidoDePan(productoId: string, cantidad: number): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId: await crearCliente(),
        fechaEntrega: DIA_PARCIAL,
        items: [{ productoId, descripcion: 'Marraqueta', cantidad, precioUnitario: 100 }],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    async function stockDePan(productoId: string): Promise<number> {
      const stock = await http.get(`/inventario/stock/${productoId}`);
      return Number(stock.body.cantidad);
    }

    it('al entregar, se factura lo que se QUEDÓ y no lo que salió', async () => {
      // Cobrar las 200 y arreglarlo después con una nota de crédito es trabajo
      // que nadie hace.
      await circuitoDe('al_entregar');
      const pan = await panConStock(500);
      const pedidoId = await pedidoDePan(pan, 200);
      const rutaId = (
        await http.post('/rutas').send({ nombre: 'Barrio', fecha: DIA_PARCIAL, pedidoIds: [pedidoId] })
      ).body.id;

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({
        estado: 'entregada',
        devoluciones: [{ productoId: pan, cantidad: 30 }],
      });

      // Bajaron 170 del stock, no 200.
      expect(await stockDePan(pan)).toBe(330);
      const pedido = await http.get(`/pedidos/${pedidoId}`);
      const venta = await http.get(`/ventas/${pedido.body.documentoId}`);
      expect(venta.body.lineas[0].cantidad).toBe(170);
      expect(venta.body.totales.total).toBe(17000);
    });

    it('lo que devolvió ENTERO no emite documento', async () => {
      // Una boleta en cero no significa nada para el cliente ni para el SII.
      await circuitoDe('al_entregar');
      const pan = await panConStock(500);
      const pedidoId = await pedidoDePan(pan, 200);
      const rutaId = (
        await http.post('/rutas').send({ nombre: 'Barrio', fecha: DIA_PARCIAL, pedidoIds: [pedidoId] })
      ).body.id;

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({
        estado: 'entregada',
        devoluciones: [{ productoId: pan, cantidad: 200 }],
      });

      expect(await stockDePan(pan)).toBe(500);
      const pedido = await http.get(`/pedidos/${pedidoId}`);
      expect(pedido.body.documentoId).toBeNull();
    });

    it('con guía, lo devuelto VUELVE al depósito al cerrar la ruta', async () => {
      await circuitoDe('con_guia');
      const pan = await panConStock(500);
      const pedidoId = await pedidoDePan(pan, 200);
      const rutaId = (
        await http.post('/rutas').send({ nombre: 'Barrio', fecha: DIA_PARCIAL, pedidoIds: [pedidoId] })
      ).body.id;
      await http.patch(`/rutas/${rutaId}/salir`).send({});
      expect(await stockDePan(pan)).toBe(300);

      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({
        estado: 'entregada',
        devoluciones: [{ productoId: pan, cantidad: 30 }],
      });
      await http.patch(`/rutas/${rutaId}/cerrar`).send({});

      // Volvieron 30 al depósito: quedan 330 en vez de 300.
      expect(await stockDePan(pan)).toBe(330);
    });

    it('el pan de ayer se puede dar por PERDIDO en vez de volver a la góndola', async () => {
      // Lo que vuelve de un almacén ya es de ayer y casi nunca se revende:
      // reponerlo como fresco haría que el sistema diga que hay pan que nadie
      // va a comprar.
      await circuitoDe('con_guia');
      const pan = await panConStock(500);
      const pedidoId = await pedidoDePan(pan, 200);
      const rutaId = (
        await http.post('/rutas').send({ nombre: 'Barrio', fecha: DIA_PARCIAL, pedidoIds: [pedidoId] })
      ).body.id;
      await http.patch(`/rutas/${rutaId}/salir`).send({});
      await http.patch(`/rutas/${rutaId}/paradas/${pedidoId}`).send({
        estado: 'entregada',
        devoluciones: [{ productoId: pan, cantidad: 30 }],
      });

      await http.patch(`/rutas/${rutaId}/cerrar`).send({ devolucionAMerma: true });

      // El stock queda como estaba tras la salida: volvió y se perdió.
      expect(await stockDePan(pan)).toBe(300);
      // Y las 30 aparecen en lo que se tiró, que es el número que el panadero
      // mira a fin de mes.
      const merma = await http.get(
        `/inventario/merma?desde=${new Date(Date.now() - 86400000).toISOString()}&hasta=${new Date(Date.now() + 86400000).toISOString()}`,
      );
      const fila = merma.body.detalle.find((d: { productoId: string }) => d.productoId === pan);
      expect(fila.cantidad).toBe(30);
    });
  });

});
