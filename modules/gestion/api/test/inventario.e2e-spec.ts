/**
 * Suite de integración HTTP del módulo `inventario` (soporte): apertura de
 * stock (incluida la apertura automática por evento `producto.creado`),
 * entrada/salida manual, ajuste, actualización del stock mínimo y kardex. Ver
 * `src/modules/soporte/inventario/infrastructure/http/inventario.controller.ts`
 * para las rutas y DTOs exactos que ejercitan estos tests.
 *
 * El bus de eventos entrega por el camino rápido (`DomainEventBus.publish`,
 * awaited por el caso de uso ANTES de que el controller devuelva la
 * respuesta HTTP) — así que no hace falta ningún sleep/poll: en cuanto
 * `POST /productos` responde 201, el stock ya está abierto.
 *
 * El flujo cruzado compra→stock (inventario reacciona a `compra.ingresada`
 * vía `on-compra-ingresada.handler.ts`) NO se cubre acá: pertenece al suite
 * de `compras`, que no es parte de este encargo.
 */
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { RegistrarEntradaStockUseCase } from '@modules/inventario/application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '@modules/inventario/application/registrar-salida-stock.use-case';

describe('Inventario (stock y kardex) — E2E HTTP', () => {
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
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Crea un producto vía la API (dispara `producto.creado`) y devuelve su id. */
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

  describe('apertura automática de stock al crear un producto', () => {
    // GET /inventario/stock/:productoId — inmediatamente después de POST /productos, el stock
    // ya está abierto en 0: OnProductoCreadoHandler escucha `producto.creado` y abre la ficha
    // (camino rápido del DomainEventBus, awaited antes de que POST /productos responda).
    it('el producto recién creado ya tiene una ficha de stock en 0', async () => {
      const productoId = await crearProducto();

      const respuesta = await http.get(`/inventario/stock/${productoId}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ productoId, cantidad: 0, stockMinimo: 0, bajoMinimo: false });
    });

    // POST /inventario/stock — abrir stock a mano para un producto que YA tiene stock (abierto
    // automáticamente al crearlo) es rechazado: StockYaAbiertoException (no matchea "NO_ENCONTRADO" -> 409).
    it('abrir stock a mano para un producto que ya tiene ficha responde 4xx (StockYaAbiertoException)', async () => {
      const productoId = await crearProducto();

      const respuesta = await http.post('/inventario/stock').send({ productoId });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('STOCK_YA_ABIERTO');
    });
  });

  // Revisión del front del 15-09: "avisar cuando queden 12" en la ficha del
  // producto se guardaba en el catálogo y Stock seguía en 0.
  describe('el mínimo de la ficha del producto llega a Stock', () => {
    it('crear el producto con mínimo abre la ficha de stock con ese mínimo', async () => {
      const productoId = await crearProducto({ stockMinimo: 12 });

      const stock = await http.get(`/inventario/stock/${productoId}`);

      expect(stock.body).toMatchObject({ cantidad: 0, stockMinimo: 12, bajoMinimo: true });
    });

    it('cambiar el mínimo en la ficha del producto lo cambia en Stock', async () => {
      const productoId = await crearProducto();

      const cambio = await http.patch(`/productos/${productoId}`).send({ stockMinimo: 20 });

      expect(cambio.status).toBe(200);
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ stockMinimo: 20, bajoMinimo: true });
      const paraReponer = await http.get('/inventario/bajo-minimo');
      expect((paraReponer.body as Array<{ productoId: string }>).map((s) => s.productoId)).toContain(productoId);
    });
  });

  describe('GET /inventario/stock/:productoId', () => {
    // GET /inventario/stock/:productoId — producto sin ficha de stock (id inexistente, nunca
    // pasó por POST /productos) responde 200 con `null`, no 404 (ConsultarStockUseCase devuelve null).
    it('responde 200 con cuerpo vacío si el producto no tiene stock abierto', async () => {
      const respuesta = await http.get('/inventario/stock/00000000-0000-4000-8000-000000000099');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({});
    });
  });

  describe('POST /inventario/stock/:productoId/entrada', () => {
    // POST /inventario/stock/:productoId/entrada — suma cantidad (motivo compra/reposición/etc).
    it('registra una entrada de stock', async () => {
      const productoId = await crearProducto();

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 20, motivo: 'compra' });
      expect(respuesta.status).toBe(201);

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 20 });
    });
  });

  /**
   * ANOTAR QUE LLEGÓ MERCADERÍA NO PUEDE DECIR QUE FALLÓ CUANDO NO FALLÓ.
   *
   * La entrada respondía la palabra `registrado` suelta, como texto. La
   * pantalla lee JSON, así que una entrada que ya había sumado se mostraba como
   * error en inglés, la ventana quedaba abierta y el comerciante volvía a
   * apretar: sumaba otra vez. Al crear un producto con "Stock que llegó" 20, el
   * reintento automático de la ficha dejaba 120 (revisión del front, 15-09).
   *
   * Por eso acá se mira el CUERPO y no solo el 201: el 201 siempre estuvo bien.
   */
  describe('las rutas que mueven stock responden JSON y la misma clave no suma dos veces', () => {
    it('la entrada responde JSON que dice que se registró', async () => {
      const productoId = await crearProducto();

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 20, motivo: 'compra' });

      expect(respuesta.status).toBe(201);
      expect(respuesta.headers['content-type']).toMatch(/application\/json/);
      expect(JSON.parse(respuesta.text)).toEqual({ resultado: 'registrado' });
    });

    it('la misma entrada mandada dos veces con su clave suma una sola vez', async () => {
      const productoId = await crearProducto();
      const carga = { cantidad: 20, motivo: 'inicial', claveIdempotencia: 'llegada-del-camion-0001' };

      const primera = await http.post(`/inventario/stock/${productoId}/entrada`).send(carga);
      const segunda = await http.post(`/inventario/stock/${productoId}/entrada`).send(carga);

      expect(JSON.parse(primera.text)).toEqual({ resultado: 'registrado' });
      // La segunda contesta bien y dice la verdad: ya estaba, no se volvió a sumar.
      expect(segunda.status).toBe(201);
      expect(JSON.parse(segunda.text)).toEqual({ resultado: 'ya-estaba' });
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 20 });
      const kardex = (await http.get(`/inventario/movimientos/${productoId}`)).body as Array<{ tipo: string }>;
      expect(kardex.filter((m) => m.tipo === 'entrada')).toHaveLength(1);
    });

    it('la salida y la merma responden JSON y con su clave descuentan una sola vez', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      const merma = { cantidad: 3, motivo: 'merma', claveIdempotencia: 'se-rompieron-0001' };

      const primera = await http.post(`/inventario/stock/${productoId}/salida`).send(merma);
      const segunda = await http.post(`/inventario/stock/${productoId}/salida`).send(merma);

      expect(primera.headers['content-type']).toMatch(/application\/json/);
      expect(JSON.parse(primera.text)).toEqual({ resultado: 'registrado' });
      expect(JSON.parse(segunda.text)).toEqual({ resultado: 'ya-estaba' });
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 17 });
    });

    it('el ajuste por conteo responde JSON y con su clave se aplica una sola vez', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      const conteo = { cantidadNueva: 18, motivo: 'ajuste_manual', claveIdempotencia: 'conteo-lunes-0001' };

      const primera = await http.post(`/inventario/stock/${productoId}/ajuste`).send(conteo);
      const segunda = await http.post(`/inventario/stock/${productoId}/ajuste`).send(conteo);

      expect(primera.headers['content-type']).toMatch(/application\/json/);
      // Desde la re-auditoría del 19-10 trae también la diferencia (campo nuevo).
      expect(JSON.parse(primera.text)).toMatchObject({ resultado: 'registrado', diferencia: { unidades: -2 } });
      // Sin clave, el segundo "ajustar a 18" reventaba con "no cambia nada".
      expect(segunda.status).toBe(201);
      expect(JSON.parse(segunda.text)).toEqual({ resultado: 'ya-estaba' });
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 18 });
    });

    it('la fecha que se anota al recibir la mercadería aparece en vencimientos', async () => {
      // El recorrido de la pantalla "Llegó": primero la entrada, después la
      // fecha. Cuando la entrada parecía fallar, la fecha no se mandaba nunca.
      const productoId = await crearProducto({ nombre: 'Yogurt' });
      const enTresDias = new Date();
      enTresDias.setDate(enTresDias.getDate() + 3);
      const fecha = enTresDias.toLocaleDateString('en-CA');

      const entrada = await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 12, motivo: 'compra', claveIdempotencia: 'yogures-del-martes-01' });
      expect(JSON.parse(entrada.text)).toEqual({ resultado: 'registrado' });
      const anotado = await http.post(`/inventario/vencimientos/${productoId}`).send({ cantidad: 12, fecha });
      expect(anotado.status).toBe(201);

      const vencimientos = await http.get('/inventario/vencimientos?dias=14');
      expect(vencimientos.body).toEqual([
        expect.objectContaining({ productoId, fecha, cantidad: 12, enRiesgo: 12 }),
      ]);
    });
  });

  describe('POST /inventario/stock/:productoId/salida', () => {
    // POST /inventario/stock/:productoId/salida — descuenta cantidad; con stock suficiente, 2xx.
    it('registra una salida de stock cuando hay stock suficiente', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/salida`)
        .send({ cantidad: 8, motivo: 'venta' });
      expect(respuesta.status).toBe(201);

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 12 });
    });

    // POST /inventario/stock/:productoId/salida — la salida MANUAL (a diferencia de la venta) NO
    // permite dejar el stock negativo: StockInsuficienteException (RN-02, ver
    // StockProducto.registrarSalida) responde 4xx, y la cantidad no se toca.
    it('rechaza una salida que dejaría el stock negativo con un 4xx', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 5, motivo: 'compra' });

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/salida`)
        .send({ cantidad: 8, motivo: 'venta' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(respuesta.body.code).toBe('STOCK_INSUFICIENTE');

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 5 }); // no se tocó
    });
  });

  describe('dos cajas descontando el mismo producto a la vez', () => {
    /**
     * EL BUG: el caso de uso leía el stock, calculaba la cantidad nueva en
     * memoria y recién ahí guardaba. El lock estaba DENTRO de `guardar`, o sea
     * después de leer. Con dos cajas vendiendo lo mismo, las dos leían 20, cada
     * una calculaba 19 y las dos escribían 19: se vendían dos unidades y el
     * stock bajaba una. Estos tests son contra Postgres a propósito: en memoria
     * no hay concurrencia que reproduzca esto.
     */
    it('cinco salidas simultáneas descuentan las cinco', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });

      const salidas = Array.from({ length: 5 }, () =>
        http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 1, motivo: 'venta' }),
      );
      const respuestas = await Promise.all(salidas);

      expect(respuestas.every((r) => r.status === 201)).toBe(true);
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body.cantidad).toBe(15);
    });

    it('el saldo y el kardex cuentan la misma historia', async () => {
      // El test que importa: las filas del kardex SIEMPRE se escribían todas
      // (por eso solo contarlas no detectaba nada); lo que se perdía era el
      // saldo. Acá se comparan los dos, que es lo que el dueño ve cuando
      // pregunta "¿por qué el sistema dice 18 si vendí 5?".
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });

      await Promise.all(
        Array.from({ length: 5 }, () =>
          http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 1, motivo: 'venta' }),
        ),
      );

      const kardex = await http.get(`/inventario/movimientos/${productoId}`);
      const segunElKardex = kardex.body.reduce(
        (saldo: number, m: { tipo: string; cantidad: number }) =>
          m.tipo === 'entrada' ? saldo + m.cantidad : saldo - m.cantidad,
        0,
      );
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body.cantidad).toBe(segunElKardex);
      expect(stock.body.cantidad).toBe(15);
    });

    it('con stock justo, las que sobran se rechazan en vez de dejarlo negativo', async () => {
      // Sin el lock, las tres leían 2 y las tres pasaban la validación.
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 2, motivo: 'compra' });

      const respuestas = await Promise.all(
        Array.from({ length: 3 }, () =>
          http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 1, motivo: 'venta' }),
        ),
      );

      expect(respuestas.filter((r) => r.status === 201)).toHaveLength(2);
      expect(respuestas.filter((r) => r.status >= 400)).toHaveLength(1);
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body.cantidad).toBe(0);
    });
  });

  describe('POST /inventario/stock/:productoId/ajuste', () => {
    // POST /inventario/stock/:productoId/ajuste — fija el stock a la cantidad física contada;
    // el ledger registra el delta como movimiento de tipo AJUSTE.
    it('ajusta el stock a la cantidad física contada', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/ajuste`)
        .send({ cantidadNueva: 7.5, motivo: 'ajuste_manual' });
      expect(respuesta.status).toBe(201);

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 7.5 });
    });
  });

  describe('PATCH /inventario/stock/:productoId/minimo', () => {
    // PATCH /inventario/stock/:productoId/minimo — fija el stock mínimo de una ficha ya abierta
    // (el flujo normal POST /productos la abre con stockMinimo=0, sin forma previa de cambiarlo).
    it('fija el stock mínimo de un producto creado por el flujo normal', async () => {
      const productoId = await crearProducto();

      const respuesta = await http.patch(`/inventario/stock/${productoId}/minimo`).send({ stockMinimo: 5 });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ productoId, stockMinimo: 5 });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ stockMinimo: 5 });
    });

    // PATCH /inventario/stock/:productoId/minimo — subir el mínimo por sobre la cantidad actual
    // cruza la alerta sin que la cantidad se mueva: el producto pasa a listarse en bajo-mínimo.
    it('subir el mínimo por sobre la cantidad actual hace aparecer al producto en bajo-mínimo', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 4, motivo: 'compra' });

      const respuesta = await http.patch(`/inventario/stock/${productoId}/minimo`).send({ stockMinimo: 5 });
      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ bajoMinimo: true });

      const bajos = await http.get('/inventario/bajo-minimo');
      expect(bajos.body).toEqual([expect.objectContaining({ productoId, stockMinimo: 5, bajoMinimo: true })]);
    });

    // PATCH /inventario/stock/:productoId/minimo — decimales permitidos (productos a granel, ej. kg).
    it('acepta un stock mínimo decimal', async () => {
      const productoId = await crearProducto();

      const respuesta = await http.patch(`/inventario/stock/${productoId}/minimo`).send({ stockMinimo: 2.5 });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ stockMinimo: 2.5 });
    });

    // PATCH /inventario/stock/:productoId/minimo — un mínimo negativo es inválido a nivel de
    // dominio (StockMinimoInvalidoException); el ErrorDeNegocioFilter lo traduce a un 4xx.
    it('rechaza un stock mínimo negativo con un 4xx', async () => {
      const productoId = await crearProducto();

      const respuesta = await http.patch(`/inventario/stock/${productoId}/minimo`).send({ stockMinimo: -1 });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    // PATCH /inventario/stock/:productoId/minimo — producto sin ficha de stock abierta responde
    // 404 (StockNoEncontradoException).
    it('responde 404 si el producto no tiene stock abierto', async () => {
      const respuesta = await http
        .patch('/inventario/stock/00000000-0000-4000-8000-000000000099/minimo')
        .send({ stockMinimo: 5 });

      expect(respuesta.status).toBe(404);
      expect(respuesta.body.code).toBe('STOCK_NO_ENCONTRADO');
    });
  });

  describe('GET /inventario/movimientos/:productoId — kardex', () => {
    // Revisión del 28-11 (#118): el historial se devolvía entero, sin tope.
    it('va de a tramos, del más reciente hacia atrás', async () => {
      const productoId = await crearProducto();
      for (const cantidad of [1, 2, 3, 4, 5]) {
        await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad, motivo: 'compra' });
      }
      const tramo = async (consulta: string) =>
        ((await http.get(`/inventario/movimientos/${productoId}?${consulta}`)).body as Array<{ cantidad: number }>).map(
          (m) => Number(m.cantidad),
        );

      expect(await tramo('cuantos=2')).toEqual([5, 4]);
      expect(await tramo('desde=2&cuantos=2')).toEqual([3, 2]);
      expect(await tramo('desde=4&cuantos=2')).toEqual([1]);
      // Sin decir nada, el tramo de siempre (100), que acá alcanza para todo.
      expect(await tramo('')).toEqual([5, 4, 3, 2, 1]);
    });

    // GET /inventario/movimientos/:productoId — lista el historial de movimientos del producto
    // (TypeOrmMovimientoStockRepository.listarPorProducto ordena DESC por fecha: el más reciente
    // primero), cada uno con id, tipo, motivo, cantidad, cantidadResultante y referenciaId
    // (null para movimientos manuales, que no vienen de un evento con documento origen).
    it('expone el historial con tipo, motivo, cantidad y referenciaId, más reciente primero', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 20, motivo: 'compra' });
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 5, motivo: 'venta' });

      const respuesta = await http.get(`/inventario/movimientos/${productoId}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(2);
      expect(respuesta.body[0]).toMatchObject({ tipo: 'salida', motivo: 'venta', cantidad: 5, cantidadResultante: 15, referenciaId: null });
      expect(respuesta.body[1]).toMatchObject({ tipo: 'entrada', motivo: 'compra', cantidad: 20, cantidadResultante: 20, referenciaId: null });
    });
  });

  describe('GET /inventario/bajo-minimo', () => {
    // GET /inventario/bajo-minimo — con el tenant recién truncado, no hay ningún producto bajo su
    // mínimo (ver 'PATCH /inventario/stock/:productoId/minimo' arriba para el caso con alerta activa).
    it('responde 200 con un array vacío cuando ningún producto está bajo su mínimo', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      const respuesta = await http.get('/inventario/bajo-minimo');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([]);
    });
  });

  /**
   * El corazón de multi-local: el catálogo es del negocio, las EXISTENCIAS son
   * de cada local. Estos tests son los que se rompen si alguien vuelve a
   * consultar o escribir stock sin filtrar por sucursal.
   */
  describe('el stock es de cada local, no del negocio', () => {
    /** Deja al tenant de pruebas con plan Pyme, que es el que permite 2 locales. */
    async function tenantConPlanPyme(): Promise<void> {
      const dataSource = app.get(DataSource);
      await dataSource.query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-multilocal', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
    }

    /** Cliente HTTP parado en OTRO local (lo que hace el front al cambiar de sucursal). */
    function enLocal(sucursalId: string) {
      const agente = request(app.getHttpServer());
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      const con = (req: request.Test) =>
        req
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('X-Sucursal', sucursalId)
          .set('Authorization', `Bearer ${token}`);
      return {
        get: (url: string) => con(agente.get(url)),
        post: (url: string) => con(agente.post(url)),
      };
    }

    async function abrirLocal(nombre: string): Promise<string> {
      await tenantConPlanPyme();
      const respuesta = await http.post('/sucursales').send({ nombre });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('el producto nuevo nace con ficha en TODOS los locales', async () => {
      // Sin esto el producto quedaría invendible en el local donde no se creó.
      const norte = await abrirLocal('Sucursal Norte');
      const productoId = await crearProducto();

      const enMatriz = await http.get(`/inventario/stock/${productoId}`);
      const enNorte = await enLocal(norte).get(`/inventario/stock/${productoId}`);

      expect(enMatriz.status).toBe(200);
      expect(enNorte.status).toBe(200);
      expect(Number(enNorte.body.cantidad)).toBe(0);
    });

    it('abrir un local le abre la ficha a lo que el negocio ya vende', async () => {
      // El orden inverso al test anterior: primero el producto, después el local.
      const productoId = await crearProducto();
      const norte = await abrirLocal('Sucursal Norte');

      const respuesta = await enLocal(norte).get(`/inventario/stock/${productoId}`);

      expect(respuesta.status).toBe(200);
      expect(Number(respuesta.body.cantidad)).toBe(0);
    });

    it('cargar mercadería en un local NO la carga en el otro', async () => {
      // Es el test que falla si se pierde el filtro por sucursal en cualquier
      // punto de la cadena: el dueño recibiría mercadería en un local y la
      // vería aparecer en el otro.
      const norte = await abrirLocal('Sucursal Norte');
      const productoId = await crearProducto();

      const entrada = await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 20, motivo: 'compra' });
      expect(entrada.status).toBe(201);

      const enMatriz = await http.get(`/inventario/stock/${productoId}`);
      const enNorte = await enLocal(norte).get(`/inventario/stock/${productoId}`);

      expect(Number(enMatriz.body.cantidad)).toBe(20);
      expect(Number(enNorte.body.cantidad)).toBe(0);
    });

    it('cada local vende de SU stock', async () => {
      const norte = await abrirLocal('Sucursal Norte');
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await enLocal(norte)
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 3, motivo: 'compra' });

      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 4, motivo: 'venta' });

      const enMatriz = await http.get(`/inventario/stock/${productoId}`);
      const enNorte = await enLocal(norte).get(`/inventario/stock/${productoId}`);
      expect(Number(enMatriz.body.cantidad)).toBe(6);
      expect(Number(enNorte.body.cantidad)).toBe(3);
    });

    it('un local no puede vender lo que solo tiene el otro', async () => {
      // Sin el filtro, el local vacío encontraría la ficha del otro y le
      // descontaría mercadería que no tiene.
      const norte = await abrirLocal('Sucursal Norte');
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      const salida = await enLocal(norte)
        .post(`/inventario/stock/${productoId}/salida`)
        .send({ cantidad: 1, motivo: 'venta' });

      expect(salida.status).toBeGreaterThanOrEqual(400);
      const enMatriz = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(enMatriz.body.cantidad)).toBe(10);
    });

    it('en "Todos los locales" el stock viene sumado por producto, sin repetir el producto', async () => {
      // Antes /inventario/stock devolvía una fila por local: la pantalla listaba
      // el mismo producto dos veces sin decir de cuál era, y los contadores
      // contaban fichas.
      const norte = await abrirLocal('Sucursal Norte');
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await enLocal(norte).post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 3, motivo: 'compra' });
      // 'consolidado' en X-Sucursal es lo que manda el front en "Todos los locales".
      const fichas = (await enLocal('consolidado').get('/inventario/stock')).body as Array<{
        productoId: string;
        cantidad: number;
      }>;

      expect(fichas.filter((f) => f.productoId === productoId)).toEqual([
        expect.objectContaining({ productoId, cantidad: 13 }),
      ]);
      // Y parado en un local sigue viendo lo de SU local.
      const soloMatriz = (await http.get('/inventario/stock')).body as Array<{ productoId: string; cantidad: number }>;
      expect(soloMatriz.find((f) => f.productoId === productoId)!.cantidad).toBe(10);
    });

    it('sin local activo no se puede mover stock', async () => {
      // La request en consolidado (sin `X-Sucursal`) puede MIRAR pero no
      // escribir: un movimiento tiene que salir de un local concreto.
      const productoId = await crearProducto();
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);

      const respuesta = await request(app.getHttpServer())
        .post(`/inventario/stock/${productoId}/entrada`)
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`)
        .send({ cantidad: 5, motivo: 'compra' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('SIN_SUCURSAL_ACTIVA');
    });
  });


  /**
   * La merma es el primer módulo de rubro: lo comparten la panadería y la
   * verdulería, que viven de producto fresco que se pierde.
   *
   * Lo que importa que quede probado es que sea un motivo PROPIO y no un ajuste
   * genérico: es lo único que permite contestar después "cuánto tiré este mes",
   * que es la pregunta por la que el módulo existe.
   */
  /**
   * LO DE OTRO NEGOCIO NO SE VE (revisión del 28-11, #111 de la lista).
   *
   * Se podía abrir una ficha de stock con el id de un producto de otro negocio,
   * y la consulta de merma cruzaba el catálogo sin filtrar por negocio: salía
   * el nombre y el costo del producto ajeno. Para tener "un producto de otro
   * negocio" sin armar un segundo negocio entero, el producto se crea acá y
   * después se pasa a otro negocio directo en la base.
   */
  describe('entre negocios', () => {
    const OTRO_NEGOCIO = '00000000-0000-4000-8000-0000000000b2';
    const PERIODO = 'desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59';
    const pasarAOtroNegocio = (productoId: string) =>
      app.get(DataSource).query(`UPDATE catalogo_productos SET tenant_id = $1 WHERE id = $2`, [OTRO_NEGOCIO, productoId]);

    it('no abre una ficha de stock para un producto de otro negocio', async () => {
      const ajeno = await crearProducto({ nombre: 'Producto de otro negocio' });
      await app.get(DataSource).query(`DELETE FROM inventario_stocks WHERE producto_id = $1`, [ajeno]);
      await pasarAOtroNegocio(ajeno);

      const respuesta = await http.post('/inventario/stock').send({ productoId: ajeno, cantidadInicial: 5 });

      expect(respuesta.status).toBe(404);
      expect((respuesta.body as { code: string }).code).toBe('PRODUCTO_NO_ENCONTRADO');
      const fichas: unknown[] = await app.get(DataSource).query(`SELECT id FROM inventario_stocks WHERE producto_id = $1`, [ajeno]);
      expect(fichas).toHaveLength(0);
    });

    it('la merma no muestra el nombre ni el costo de un producto de otro negocio', async () => {
      const productoId = await crearProducto({ nombre: 'Secreto del vecino', costo: 800 });
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 2, motivo: 'merma' });
      await pasarAOtroNegocio(productoId);

      const respuesta = await http.get(`/inventario/merma?${PERIODO}`);

      const { detalle } = respuesta.body as { detalle: Array<{ nombre: string; costo: number | null }> };
      expect(detalle).toEqual([expect.objectContaining({ nombre: 'Producto dado de baja', costo: null })]);
    });
  });

  describe('merma: lo que se perdió', () => {
    const PERIODO = 'desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59';

    async function productoConStock(cantidad: number, costo?: number): Promise<string> {
      const productoId = await crearProducto(costo !== undefined ? { costo } : {});
      await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad, motivo: 'compra' });
      return productoId;
    }

    it('descuenta del stock, como cualquier salida', async () => {
      const productoId = await productoConStock(20);

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/salida`)
        .send({ cantidad: 5, motivo: 'merma' });

      expect(respuesta.status).toBe(201);
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(15);
    });

    it('queda en el kardex con su propio motivo', async () => {
      // Si se guardara como `ajuste_manual` no habría forma de separar "me
      // equivoqué contando" de "se me echó a perder".
      const productoId = await productoConStock(20);
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 5, motivo: 'merma' });

      const kardex = await http.get(`/inventario/movimientos/${productoId}`);

      expect(kardex.body[0].motivo).toBe('merma');
    });

    it('el resumen dice cuánto se perdió y cuánta plata era', async () => {
      const productoId = await productoConStock(20, 800);
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 5, motivo: 'merma' });

      const respuesta = await http.get(`/inventario/merma?${PERIODO}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.productos).toBe(1);
      expect(respuesta.body.detalle[0].cantidad).toBe(5);
      expect(respuesta.body.detalle[0].costo).toBe(4000);
      expect(respuesta.body.costoTotal).toBe(4000);
    });

    it('un producto sin costo se muestra igual, pero no suma plata inventada', async () => {
      // Decir "perdiste $0" cuando no se sabe cuánto costaba es peor que no
      // decir nada: el dueño creería que no perdió nada.
      const productoId = await productoConStock(20);
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 3, motivo: 'merma' });

      const respuesta = await http.get(`/inventario/merma?${PERIODO}`);

      expect(respuesta.body.detalle[0].cantidad).toBe(3);
      expect(respuesta.body.detalle[0].costo).toBeNull();
      expect(respuesta.body.costoTotal).toBe(0);
    });

    it('las salidas por venta NO cuentan como merma', async () => {
      const productoId = await productoConStock(20, 800);
      await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 5, motivo: 'venta' });

      const respuesta = await http.get(`/inventario/merma?${PERIODO}`);

      expect(respuesta.body.detalle).toHaveLength(0);
    });

    it('un rango al revés responde vacío en vez de reventar', async () => {
      const respuesta = await http.get(
        '/inventario/merma?desde=2026-12-31T00:00:00&hasta=2026-01-01T00:00:00',
      );

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.detalle).toHaveLength(0);
    });
  });


  /**
   * Producción del día: el cierre del panadero.
   *
   * Lo que importa que quede probado es que `produccion` sea un motivo PROPIO y
   * que las tres cantidades salgan separadas del mismo kardex — es lo único que
   * permite el cierre "produje 100, vendí 85, tiré 15", que es la razón de ser
   * del módulo.
   */
  describe('producción del día', () => {
    /**
     * El día de HOY en Chile, no en UTC.
     *
     * `toISOString()` devuelve la fecha UTC, y entre las 20:00 y la medianoche
     * de Chile (UTC-4) eso YA ES MAÑANA. El endpoint interpreta
     * "2026-08-03T00:00:00" en hora local, así que la ventana arrancaba cuatro
     * horas DESPUÉS de los movimientos que acababa de crear el test y la
     * consulta salía vacía. O sea: estos tests fallaban cuatro horas cada
     * noche, y pasaban el resto del día.
     *
     * `en-CA` da el formato AAAA-MM-DD, que es el que arma la fecha.
     */
    const HOY = new Date().toLocaleDateString('en-CA');
    const PERIODO = `desde=${HOY}T00:00:00&hasta=${HOY}T23:59:59.999`;

    it('anota la horneada completa de una vez y entra al stock', async () => {
      const pan = await crearProducto({ nombre: 'Pan batido' });
      const marraqueta = await crearProducto({ nombre: 'Marraqueta' });

      const respuesta = await http.post('/inventario/produccion').send({
        claveIdempotencia: randomUUID(),
        items: [
          { productoId: pan, cantidad: 100 },
          { productoId: marraqueta, cantidad: 60 },
        ],
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body.registrados).toBe(2);
      const stock = await http.get(`/inventario/stock/${pan}`);
      expect(Number(stock.body.cantidad)).toBe(100);
    });

    it('el cierre separa producido, vendido y perdido', async () => {
      const pan = await crearProducto({ nombre: 'Pan batido' });
      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] });
      await http.post(`/inventario/stock/${pan}/salida`).send({ cantidad: 85, motivo: 'venta' });
      await http.post(`/inventario/stock/${pan}/salida`).send({ cantidad: 15, motivo: 'merma' });

      const respuesta = await http.get(`/inventario/produccion?${PERIODO}`);

      expect(respuesta.status).toBe(200);
      const fila = respuesta.body.find((f: { productoId: string }) => f.productoId === pan);
      expect(fila.producido).toBe(100);
      expect(fila.vendido).toBe(85);
      expect(fila.perdido).toBe(15);
      expect(fila.enStock).toBe(0);
    });

    it('lo que sale con guía cuenta como vendido, y lo devuelto se resta', async () => {
      // La panadería que reparte 160 de 200 con guía veía "vendí 40": la guía
      // baja con motivo `remito` y no `venta`. Y la nota de crédito o lo que
      // vuelve en el camión ya no está vendido (29-11-2026).
      const pan = await crearProducto({ nombre: 'Pan batido' });
      await http
        .post('/inventario/produccion')
        .send({ claveIdempotencia: 'cierre-con-guia-0001', items: [{ productoId: pan, cantidad: 200 }] });
      // La guía, lo que vuelve en el camión y la nota de crédito no se anotan a
      // mano (`MOTIVO_NO_ES_A_MANO`, de `fix/la-salida-a-mano-pide-motivo-y-avisa-si-es-grande`):
      // se anotan como lo hacen despacho y ventas, con el caso de uso del stock.
      const enElLocal = <T>(fn: () => Promise<T>): Promise<T> =>
        TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.runEn(SUCURSAL_ID_PRUEBA, fn));
      await enElLocal(() =>
        app.get(RegistrarSalidaStockUseCase).execute({
          productoId: pan,
          cantidad: 160,
          motivo: 'remito',
          referenciaId: 'remito:cierre-con-guia:0',
          permitirNegativo: true,
        }),
      );
      await http.post(`/inventario/stock/${pan}/salida`).send({ cantidad: 30, motivo: 'venta' });
      await enElLocal(() =>
        app.get(RegistrarEntradaStockUseCase).execute({
          productoId: pan,
          cantidad: 20,
          motivo: 'anulacion_remito',
          referenciaId: 'anulacion_remito:cierre-con-guia:0',
        }),
      );
      await enElLocal(() =>
        app.get(RegistrarEntradaStockUseCase).execute({
          productoId: pan,
          cantidad: 5,
          motivo: 'anulacion_venta',
          referenciaId: 'anulacion_venta:cierre-con-guia:0',
        }),
      );

      const respuesta = await http.get(`/inventario/produccion?${PERIODO}`);

      expect(respuesta.body).toEqual([
        expect.objectContaining({ productoId: pan, producido: 200, vendido: 165, perdido: 0, enStock: 35 }),
      ]);
    });

    it('la producción NO se confunde con una compra', async () => {
      // Son plata distinta: la compra sale del bolsillo, la producción del
      // trabajo. Si se mezclaran, el panadero vería "compras" por el pan que
      // amasó él.
      const pan = await crearProducto({ nombre: 'Pan batido' });
      await http.post(`/inventario/stock/${pan}/entrada`).send({ cantidad: 50, motivo: 'compra' });

      const respuesta = await http.get(`/inventario/produccion?${PERIODO}`);

      expect(respuesta.body).toHaveLength(0);
    });

    it('un producto que falla no se lleva la horneada entera', async () => {
      const pan = await crearProducto({ nombre: 'Pan batido' });

      const respuesta = await http.post('/inventario/produccion').send({
        claveIdempotencia: randomUUID(),
        items: [
          { productoId: pan, cantidad: 100 },
          { productoId: '00000000-0000-4000-8000-000000000099', cantidad: 10 },
        ],
      });

      expect(respuesta.body.registrados).toBe(1);
      expect(respuesta.body.fallidos).toHaveLength(1);
      const stock = await http.get(`/inventario/stock/${pan}`);
      expect(Number(stock.body.cantidad)).toBe(100);
    });

    it('solo aparecen los productos que se produjeron o se perdieron', async () => {
      // Al panadero le importa el pan que hizo hoy, no los doscientos artículos
      // que no tocó.
      const pan = await crearProducto({ nombre: 'Pan batido' });
      const otro = await crearProducto({ nombre: 'Bebida' });
      await http.post(`/inventario/stock/${otro}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await http.post(`/inventario/stock/${otro}/salida`).send({ cantidad: 2, motivo: 'venta' });
      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] });

      const respuesta = await http.get(`/inventario/produccion?${PERIODO}`);

      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0].productoId).toBe(pan);
    });
  });


  /**
   * Fraccionamiento: se compra el saco y se vende por kilo.
   *
   * La conversión vive en el BACKEND a propósito. Hacerla en la pantalla sería
   * poner una regla de negocio en el navegador, y equivocarse en la cuenta al
   * recibir mercadería desalinea el stock para siempre.
   */
  describe('comprar por bulto, vender fraccionado', () => {
    async function productoPorSaco(unidadesPorBulto: number): Promise<string> {
      const productoId = await crearProducto({ nombre: 'Arroz a granel', unidad: 'kg' });
      const respuesta = await http.patch(`/productos/${productoId}/fraccionamiento`).send({
        presentacion: 'Saco de 25 kg',
        unidadesPorBulto,
      });
      expect(respuesta.status).toBe(200);
      return productoId;
    }

    it('2 sacos de 25 entran como 50 kg', async () => {
      const productoId = await productoPorSaco(25);

      await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 2, motivo: 'compra', enBultos: true });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(50);
    });

    it('sin marcar bultos, la cantidad entra tal cual', async () => {
      // El mismo producto se puede recibir suelto: tres kilos que sobraron.
      const productoId = await productoPorSaco(25);

      await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 3, motivo: 'compra' });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(3);
    });

    it('un producto que no se fracciona ignora la marca en vez de fallar', async () => {
      // Así quien carga mercadería no tiene que preguntar antes si este
      // producto es especial.
      const productoId = await crearProducto({ nombre: 'Bebida' });

      await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 6, motivo: 'compra', enBultos: true });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(6);
    });

    it('sacarle el fraccionamiento lo deja como cualquier producto', async () => {
      const productoId = await productoPorSaco(25);

      await http
        .patch(`/productos/${productoId}/fraccionamiento`)
        .send({ presentacion: null, unidadesPorBulto: null });
      await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 2, motivo: 'compra', enBultos: true });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(2);
    });

    it('un factor inválido no deja el producto a medias', async () => {
      // Presentación "Saco de 25 kg" con factor 0 convertiría toda carga a
      // cero: se limpian los dos campos en vez de guardar la mitad.
      const productoId = await crearProducto({ nombre: 'Arroz a granel' });

      const respuesta = await http
        .patch(`/productos/${productoId}/fraccionamiento`)
        .send({ presentacion: 'Saco de 25 kg', unidadesPorBulto: 0 });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
    });

    it('el fraccionamiento admite decimales', async () => {
      // Una caja de 1,5 kg de bandejas es un caso real de la verdulería.
      const productoId = await productoPorSaco(1.5);

      await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 4, motivo: 'compra', enBultos: true });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number(stock.body.cantidad)).toBe(6);
    });
  });

  /**
   * HASTA CUÁNDO DURA LO QUE LLEGÓ.
   *
   * Es plata que el comercio tira todos los meses sin verla venir. El sistema
   * no tenía dónde anotarlo, así que el único aviso era abrir la heladera.
   */
  describe('vencimientos', () => {
    /** 'YYYY-MM-DD' de hoy más N días, en la fecha LOCAL (no UTC). */
    function enDias(dias: number): string {
      const fecha = new Date();
      fecha.setDate(fecha.getDate() + dias);
      return fecha.toLocaleDateString('en-CA');
    }

    it('avisa de lo que vence esta semana y no de lo que vence en dos meses', async () => {
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      const fideos = await crearProducto({ nombre: 'Fideos' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/stock/${fideos}/entrada`).send({ cantidad: 30, motivo: 'compra' });

      await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(3) });
      await http.post(`/inventario/vencimientos/${fideos}`).send({ cantidad: 30, fecha: enDias(60) });

      const respuesta = await http.get('/inventario/vencimientos');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0].nombre).toBe('Yogurt');
      expect(respuesta.body[0].diasRestantes).toBe(3);
    });

    it('lo YA VENCIDO sale primero: es lo que hay que sacar de góndola hoy', async () => {
      const fiambre = await crearProducto({ nombre: 'Jamón' });
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      await http.post(`/inventario/stock/${fiambre}/entrada`).send({ cantidad: 2, motivo: 'compra' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(3) });
      await http.post(`/inventario/vencimientos/${fiambre}`).send({ cantidad: 2, fecha: enDias(-1) });

      const respuesta = await http.get('/inventario/vencimientos');

      expect(respuesta.body.map((l: { nombre: string }) => l.nombre)).toEqual(['Jamón', 'Yogurt']);
      expect(respuesta.body[0].diasRestantes).toBe(-1);
    });

    it('no avisa por más de lo que queda en góndola', async () => {
      // Llegaron 12 y se vendieron 10: avisar por 12 sería mentir, y el que ve
      // números que no cuadran deja de mirar la pantalla entera.
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(2) });
      await http.post(`/inventario/stock/${yogurt}/salida`).send({ cantidad: 10, motivo: 'venta' });

      const respuesta = await http.get('/inventario/vencimientos');

      expect(respuesta.body[0].cantidad).toBe(12);
      expect(respuesta.body[0].enRiesgo).toBe(2);
    });

    it('dos lotes no cuentan dos veces el mismo stock: lo vendido sale del más viejo', async () => {
      // Revisión del 28-11: dos lotes de 12 con 12 en la heladera mostraban 24
      // en riesgo, el doble de plata.
      const yogurt = await crearProducto({ nombre: 'Yogurt', costo: 800 });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(2) });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(9) });
      await http.post(`/inventario/stock/${yogurt}/salida`).send({ cantidad: 12, motivo: 'venta' });

      const respuesta = await http.get('/inventario/vencimientos?dias=14');

      const lotes = respuesta.body as Array<{ enRiesgo: number; costo: number }>;
      expect(lotes.map((l) => l.enRiesgo)).toEqual([0, 12]);
      expect(lotes.map((l) => l.costo)).toEqual([0, 9600]);
    });

    it('la merma del lote viejo que ya se vendió no bota lo fresco', async () => {
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 24, motivo: 'compra' });
      const viejo = await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(-1) });
      await http.post(`/inventario/vencimientos/${yogurt}`).send({ cantidad: 12, fecha: enDias(9) });
      await http.post(`/inventario/stock/${yogurt}/salida`).send({ cantidad: 12, motivo: 'venta' });

      const baja = await http.post(`/inventario/vencimientos/${(viejo.body as { id: string }).id}/dar-de-baja`).send({});

      expect(baja.status).toBe(201);
      const stock = await http.get(`/inventario/stock/${yogurt}`);
      expect(Number((stock.body as { cantidad: number }).cantidad)).toBe(12);
    });

    it('dar de baja lo vencido lo descuenta del stock COMO MERMA', async () => {
      // Como merma y no como ajuste: el ajuste corrige un error de conteo, la
      // merma es plata que el negocio perdió de verdad, y es el número que el
      // dueño mira a fin de mes.
      const yogurt = await crearProducto({ nombre: 'Yogurt', costo: 800 });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      const anotado = await http
        .post(`/inventario/vencimientos/${yogurt}`)
        .send({ cantidad: 12, fecha: enDias(-1) });

      const baja = await http.post(`/inventario/vencimientos/${anotado.body.id}/dar-de-baja`).send({});

      expect(baja.status).toBe(201);
      const stock = await http.get(`/inventario/stock/${yogurt}`);
      expect(Number(stock.body.cantidad)).toBe(0);
      const merma = await http.get(
        `/inventario/merma?desde=${new Date(Date.now() - 86400000).toISOString()}&hasta=${new Date(Date.now() + 86400000).toISOString()}`,
      );
      expect(merma.body.detalle[0].cantidad).toBe(12);
      // Y deja de avisar: el lote ya se cerró.
      const pendientes = await http.get('/inventario/vencimientos');
      expect(pendientes.body).toHaveLength(0);
    });

    it('se puede dar de baja solo una parte: el resto se vendió', async () => {
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      const anotado = await http
        .post(`/inventario/vencimientos/${yogurt}`)
        .send({ cantidad: 12, fecha: enDias(0) });

      await http
        .post(`/inventario/vencimientos/${anotado.body.id}/dar-de-baja`)
        .send({ cantidad: 4 });

      const stock = await http.get(`/inventario/stock/${yogurt}`);
      expect(Number(stock.body.cantidad)).toBe(8);
    });

    it('marcarlo vendido apaga el aviso SIN tocar el stock', async () => {
      // Se vendió antes de vencer, que es lo que uno quiere que pase. Esa
      // mercadería ya salió por la venta: descontarla otra vez sería contarla
      // dos veces.
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      const anotado = await http
        .post(`/inventario/vencimientos/${yogurt}`)
        .send({ cantidad: 12, fecha: enDias(1) });

      await http.post(`/inventario/vencimientos/${anotado.body.id}/vendido`).send({});

      const stock = await http.get(`/inventario/stock/${yogurt}`);
      expect(Number(stock.body.cantidad)).toBe(12);
      const pendientes = await http.get('/inventario/vencimientos');
      expect(pendientes.body).toHaveLength(0);
    });

    it('un lote ya cerrado no se cierra dos veces', async () => {
      const yogurt = await crearProducto({ nombre: 'Yogurt' });
      await http.post(`/inventario/stock/${yogurt}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      const anotado = await http
        .post(`/inventario/vencimientos/${yogurt}`)
        .send({ cantidad: 12, fecha: enDias(-1) });
      await http.post(`/inventario/vencimientos/${anotado.body.id}/dar-de-baja`).send({});

      const repetido = await http
        .post(`/inventario/vencimientos/${anotado.body.id}/dar-de-baja`)
        .send({});

      expect(repetido.status).toBe(409);
      expect(repetido.body.code).toBe('VENCIMIENTO_YA_CERRADO');
      // Y el stock NO bajó dos veces.
      const stock = await http.get(`/inventario/stock/${yogurt}`);
      expect(Number(stock.body.cantidad)).toBe(0);
    });
  });

  /**
   * CUÁNTA HARINA ME CONSUMIÓ LA HORNEADA.
   *
   * Las recetas nacieron para el restaurant, donde el insumo baja cuando el
   * plato SALE de la cocina. En la panadería el insumo baja cuando se PRODUCE:
   * el panadero termina la horneada y ahí ya gastó la harina, se venda el pan o
   * no. Sin esto veía stock de harina que en realidad ya estaba amasada.
   */
  describe('la receta descuenta los insumos al producir', () => {
    /** El insumo se stockea en KILOS, que es como se compra la harina. */
    async function insumoConStock(nombre: string, cantidad: number): Promise<string> {
      const id = await crearProducto({ nombre, unidad: 'kg' });
      await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad, motivo: 'compra' });
      return id;
    }

    it('producir 100 marraquetas baja la harina de su receta', async () => {
      const harina = await insumoConStock('Harina', 50);
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      // 20 gramos de harina por marraqueta, y la harina se stockea en kilos.
      const receta = await http.put(`/productos/${pan}/receta`).send({
        insumos: [{ insumoId: harina, cantidad: 20, unidad: 'g' }],
      });
      expect(receta.status).toBe(200);

      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] });

      const stock = await http.get(`/inventario/stock/${harina}`);
      // 100 x 20 g son 2 kg: quedan 48.
      expect(Number(stock.body.cantidad)).toBeCloseTo(48, 3);
    });

    it('el producto SIN receta no toca ningún insumo', async () => {
      const harina = await insumoConStock('Harina', 50);
      const pan = await crearProducto({ nombre: 'Marraqueta' });

      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] });

      const stock = await http.get(`/inventario/stock/${harina}`);
      expect(Number(stock.body.cantidad)).toBe(50);
    });

    it('la COMPRA de un producto con receta no descuenta insumos', async () => {
      // El mismo evento lo emite cada compra y cada venta: descontar ahí sería
      // gastar la harina dos veces.
      const harina = await insumoConStock('Harina', 50);
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      await http.put(`/productos/${pan}/receta`).send({
        insumos: [{ insumoId: harina, cantidad: 20, unidad: 'g' }],
      });

      await http.post(`/inventario/stock/${pan}/entrada`).send({ cantidad: 100, motivo: 'compra' });

      const stock = await http.get(`/inventario/stock/${harina}`);
      expect(Number(stock.body.cantidad)).toBe(50);
    });

    it('la producción del día sigue entrando al stock del pan', async () => {
      // Lo que ya funcionaba no se rompe: la receta descuenta ADEMÁS, no en vez.
      const harina = await insumoConStock('Harina', 50);
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      await http.put(`/productos/${pan}/receta`).send({
        insumos: [{ insumoId: harina, cantidad: 20, unidad: 'g' }],
      });

      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] });

      const stock = await http.get(`/inventario/stock/${pan}`);
      expect(Number(stock.body.cantidad)).toBe(100);
    });

    it('una unidad que no calza se dice al GUARDAR la receta, no al hornear', async () => {
      // Necesitaría la densidad del ingrediente, que cambia por producto.
      // Auditoría del 19-10: antes la receta se guardaba igual y el error salía
      // recién al anotar la producción.
      const harina = await insumoConStock('Harina', 50);
      const pan = await crearProducto({ nombre: 'Marraqueta' });

      const guardada = await http
        .put(`/productos/${pan}/receta`)
        .send({ insumos: [{ insumoId: harina, cantidad: 200, unidad: 'ml' }] });

      const error = guardada.body as { code: string; message: string };
      expect(guardada.status).toBe(409);
      expect(error.code).toBe('RECETA_CON_UNIDAD_QUE_NO_CALZA');
      expect(error.message).toContain('Harina');
      // Sin receta guardada: Nest manda el `null` como cuerpo vacío.
      expect((await http.get(`/productos/${pan}/receta`)).body).toEqual({});
    });

    it('al guardar la receta, su costo queda en la ficha: lo que cuesta el kilo de pan', async () => {
      const harina = await crearProducto({ nombre: 'Harina', unidad: 'kg', costo: 900 });
      const manteca = await crearProducto({ nombre: 'Manteca', unidad: 'kg', costo: 4000 });
      const pan = await crearProducto({ nombre: 'Pan amasado', unidad: 'kg', precio: 2500 });

      const guardada = await http.put(`/productos/${pan}/receta`).send({
        insumos: [
          { insumoId: harina, cantidad: 700, unidad: 'g' },
          { insumoId: manteca, cantidad: 100, unidad: 'g' },
        ],
      });
      expect(guardada.status).toBe(200);
      // 0,7 kg × 900 + 0,1 kg × 4.000 = 630 + 400
      expect((guardada.body as { costo: number | null }).costo).toBe(1030);

      const productos = (await http.get('/productos')).body as Array<{ id: string; costo: number | null }>;
      expect(productos.find((p) => p.id === pan)?.costo).toBe(1030);
    });
  });

  /**
   * CUATRO HORNEADAS, NO UNA SOLA DEL DÍA.
   *
   * El panadero no hace una producción al día: hace la de las cinco, la de las
   * ocho y la del mediodía. Juntas en un solo número no dejan ver que la
   * tercera se queda siempre sin vender y que conviene hacerla más chica.
   */
  describe('producción por tandas', () => {
    const PERIODO_TANDAS = `desde=${new Date(Date.now() - 3600000).toISOString()}&hasta=${new Date(Date.now() + 3600000).toISOString()}`;

    it('separa las horneadas y las nombra como el panadero las llama', async () => {
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      const dulce = await crearProducto({ nombre: 'Berlín' });

      await http
        .post('/inventario/produccion')
        .send({ claveIdempotencia: randomUUID(), tanda: 'Primera', items: [{ productoId: pan, cantidad: 100 }] });
      await http.post('/inventario/produccion').send({
        claveIdempotencia: randomUUID(),
        tanda: 'Segunda',
        items: [
          { productoId: pan, cantidad: 60 },
          { productoId: dulce, cantidad: 20 },
        ],
      });

      const respuesta = await http.get(`/inventario/produccion/tandas?${PERIODO_TANDAS}`);

      expect(respuesta.status).toBe(200);
      const porNombre = new Map(
        respuesta.body.map((t: { nombre: string; producido: number }) => [t.nombre, t.producido]),
      );
      expect(porNombre.get('Primera')).toBe(100);
      expect(porNombre.get('Segunda')).toBe(80);
    });

    it('cuenta cuántos productos distintos salieron en cada una', async () => {
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      const dulce = await crearProducto({ nombre: 'Berlín' });
      await http.post('/inventario/produccion').send({
        claveIdempotencia: randomUUID(),
        tanda: 'Segunda',
        items: [
          { productoId: pan, cantidad: 60 },
          { productoId: dulce, cantidad: 20 },
        ],
      });

      const respuesta = await http.get(`/inventario/produccion/tandas?${PERIODO_TANDAS}`);

      expect(respuesta.body[0].productos).toBe(2);
    });

    it('sin nombre se agrupa igual, por la hora en que se anotó', async () => {
      // El que no le pone nombre a las horneadas igual las quiere ver separadas.
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 100 }] });

      const respuesta = await http.get(`/inventario/produccion/tandas?${PERIODO_TANDAS}`);

      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0].nombre).toBeNull();
      expect(respuesta.body[0].producido).toBe(100);
    });

    it('el total del día sigue siendo la suma de las tandas', async () => {
      // Si no cuadraran, el panadero no sabría a cuál de las dos vistas creerle.
      const pan = await crearProducto({ nombre: 'Marraqueta' });
      await http
        .post('/inventario/produccion')
        .send({ claveIdempotencia: randomUUID(), tanda: 'Primera', items: [{ productoId: pan, cantidad: 100 }] });
      await http
        .post('/inventario/produccion')
        .send({ claveIdempotencia: randomUUID(), tanda: 'Segunda', items: [{ productoId: pan, cantidad: 60 }] });

      const tandas = await http.get(`/inventario/produccion/tandas?${PERIODO_TANDAS}`);
      const dia = await http.get(`/inventario/produccion?${PERIODO_TANDAS}`);

      const sumaDeTandas = tandas.body.reduce(
        (suma: number, t: { producido: number }) => suma + t.producido,
        0,
      );
      const delDia = dia.body.find((p: { productoId: string }) => p.productoId === pan);
      expect(sumaDeTandas).toBe(160);
      expect(delDia.producido).toBe(160);
    });
  });

  /**
   * EL FLAG MANDA SOBRE LA FICHA.
   *
   *   Un producto O lleva su propio stock, O se explota por receta.
   *   Nunca las dos, nunca ninguna.
   *
   * `sePrepara` ("lo arma la cocina") es el flag que decide cuál de las dos, y
   * hasta el 21-08-2026 la ficha se decidía UNA SOLA VEZ en la vida del
   * producto, al crearlo (`OnProductoCreadoHandler`). Cambiar el flag después
   * no le avisaba a nadie: un plato que nació como mercadería se quedaba con su
   * ficha para siempre, y ahí caía en el doble conteo del salón. Al revés, uno
   * que se desmarcaba quedaba sin ficha y no se podía reponer nunca.
   *
   * Y `POST /inventario/stock` le abría ficha a cualquiera, plato incluido, sin
   * preguntar nada: la misma trampa por la puerta de al lado.
   */
  describe('el flag manda sobre la ficha de stock', () => {
    async function stockDe(productoId: string): Promise<number | null> {
      const ficha = await http.get(`/inventario/stock/${productoId}`);
      const cantidad = ficha.body?.cantidad;
      return cantidad === undefined ? null : Number(cantidad);
    }

    it('marcar "lo arma la cocina" le cierra la ficha de stock', async () => {
      const productoId = await crearProducto({ nombre: 'Lomo a lo pobre' });
      expect(await stockDe(productoId)).toBe(0);

      const cambio = await http.patch(`/productos/${productoId}`).send({ sePrepara: true });
      expect(cambio.status).toBe(200);

      expect(await stockDe(productoId)).toBeNull();
    });

    // Un saldo que desaparece sin movimiento es exactamente lo que hace que el
    // dueño deje de creerle al kardex. Si había mercadería, el ajuste a cero
    // queda escrito y se puede leer.
    it('cerrar una ficha con saldo deja el ajuste a cero escrito en el kardex', async () => {
      const productoId = await crearProducto({ nombre: 'Lomo a lo pobre' });
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 7, motivo: 'compra' });

      await http.patch(`/productos/${productoId}`).send({ sePrepara: true });

      const movimientos = await http.get(`/inventario/movimientos/${productoId}`);
      const cierre = movimientos.body.find(
        (m: { cantidadResultante: number }) => Number(m.cantidadResultante) === 0,
      );
      expect(cierre).toBeDefined();
      // Los 7 se van con su movimiento y su motivo. `ajuste_manual` y no merma:
      // no se perdió nada, lo que pasó es que la ficha decía mal — nunca hubo
      // siete lomos en el depósito, lo que había eran los insumos.
      expect(Number(cierre.cantidad)).toBe(7);
      expect(cierre.motivo).toBe('ajuste_manual');
    });

    it('desmarcarlo le vuelve a abrir la ficha en 0', async () => {
      const productoId = await crearProducto({ nombre: 'Salsa', sePrepara: true });
      expect(await stockDe(productoId)).toBeNull();

      const cambio = await http.patch(`/productos/${productoId}`).send({ sePrepara: false });
      expect(cambio.status).toBe(200);

      expect(await stockDe(productoId)).toBe(0);
    });

    // La misma trampa por la puerta de al lado: abrir la ficha a mano.
    it('abrir ficha a mano a un producto que lo arma la cocina es rechazado', async () => {
      const productoId = await crearProducto({ nombre: 'Salsa', sePrepara: true });

      const respuesta = await http.post('/inventario/stock').send({ productoId });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
      expect(await stockDe(productoId)).toBeNull();
    });
  });

  /**
   * A QUIÉNES HAY QUE PREGUNTARLES CÓMO SE REPONEN.
   *
   * Hay una configuración en la que la regla no alcanza para decidir sola:
   * receta cargada, ficha de stock propia, y ninguna producción registrada.
   * Puede ser una panadería que todavía no anotó su primera horneada, o un
   * restaurant que cargó la receta del lomo y se olvidó de marcar "lo arma la
   * cocina". Desde afuera se ven igual.
   *
   * El sistema NO adivina: marcarlos a todos le borraría el stock a cualquiera
   * que produzca por tandas. Los lista y contesta el dueño.
   */
  describe('a quiénes hay que preguntarles cómo se reponen', () => {
    async function conStock(nombre: string, cantidad: number): Promise<string> {
      const id = await crearProducto({ nombre });
      if (cantidad > 0) {
        await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad, motivo: 'compra' });
      }
      return id;
    }

    async function conReceta(platoId: string, insumoId: string): Promise<void> {
      const guardada = await http
        .put(`/productos/${platoId}/receta`)
        .send({ insumos: [{ insumoId, cantidad: 0.25 }] });
      expect(guardada.status).toBe(200);
    }

    async function paraRevisar(): Promise<Array<{ productoId: string; nombre: string }>> {
      const respuesta = await http.get('/recetas/para-revisar');
      expect(respuesta.status).toBe(200);
      return respuesta.body;
    }

    it('el plato con receta Y ficha propia, sin producir nunca, aparece para revisar', async () => {
      const carne = await conStock('Carne', 10);
      const lomo = await conStock('Lomo a lo pobre', 20);
      await conReceta(lomo, carne);

      expect(await paraRevisar()).toEqual([{ productoId: lomo, nombre: 'Lomo a lo pobre' }]);
    });

    it('la lista de recetas trae a todos los que tienen una, hayan producido o no', async () => {
      // La pantalla Recetas armaba su lista con la carta del salón. Sin el
      // salón (19-10-2026), el pan que ya horneó desaparecía de la lista.
      const harina = await conStock('Harina', 10);
      const marraqueta = await conStock('Marraqueta', 0);
      const hallulla = await conStock('Hallulla', 0);
      await conReceta(marraqueta, harina);
      await conReceta(hallulla, harina);
      await http.post('/inventario/produccion').send({ claveIdempotencia: randomUUID(), items: [{ productoId: hallulla, cantidad: 10 }] });

      const respuesta = await http.get('/recetas');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        { productoId: hallulla, nombre: 'Hallulla' },
        { productoId: marraqueta, nombre: 'Marraqueta' },
      ]);
    });

    it('el que ya lo arma la cocina no aparece: está bien configurado', async () => {
      const carne = await conStock('Carne', 10);
      const sandwich = await crearProducto({ nombre: 'Sandwich', sePrepara: true });
      await conReceta(sandwich, carne);

      expect(await paraRevisar()).toEqual([]);
    });

    // LA PANADERÍA. Tiene receta y ficha propia igual que el lomo, y está
    // perfecta: su harina bajó en la horneada. La producción registrada es lo
    // único que las distingue, y por eso es el filtro.
    it('el pan que ya se produjo por tandas no aparece', async () => {
      const harina = await conStock('Harina', 25);
      const pan = await conStock('Pan marraqueta', 0);
      await conReceta(pan, harina);
      expect(await paraRevisar()).toHaveLength(1);

      const horneada = await http
        .post('/inventario/produccion')
        .send({ claveIdempotencia: randomUUID(), items: [{ productoId: pan, cantidad: 40 }] });
      expect(horneada.status).toBe(201);

      expect(await paraRevisar()).toEqual([]);
    });

    it('contestar la pregunta lo saca de la lista y le cierra la ficha', async () => {
      const carne = await conStock('Carne', 10);
      const lomo = await conStock('Lomo a lo pobre', 20);
      await conReceta(lomo, carne);

      const respuesta = await http.patch(`/productos/${lomo}`).send({ sePrepara: true });
      expect(respuesta.status).toBe(200);

      expect(await paraRevisar()).toEqual([]);
      expect((await http.get(`/inventario/stock/${lomo}`)).body).toEqual({});
    });

    it('un producto sin receta nunca aparece, tenga o no ficha', async () => {
      await conStock('Cerveza', 30);

      expect(await paraRevisar()).toEqual([]);
    });

    // PRODUCCIÓN NO OFRECE LA HARINA (29-11-2026): lo que entra como insumo y no
    // tiene receta propia se compra, no se hornea. La masa madre sí se prepara.
    it('los insumos son lo que entra en una receta sin tener receta propia', async () => {
      const harina = await conStock('Harina', 10);
      const masa = await conStock('Masa madre', 0);
      const pan = await conStock('Pan amasado', 0);
      await conReceta(masa, harina);
      await conReceta(pan, masa);

      const respuesta = await http.get('/recetas/insumos');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([harina]);
    });
  });


  /**
   * LA TOMA DE INVENTARIO: lo contado vale para la hora en que se contó.
   * Hallazgo del 19-10: el reconteo fijaba el número al guardar y borraba lo
   * vendido entre contar y guardar.
   */
  describe('POST /inventario/conteo', () => {
    const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

    it('con el reloj del aparato atrasado, lo vendido justo antes de contar no se descuenta dos veces', async () => {
      // Revisión del 28-11 (#112): el aparato va diez minutos atrasado. Se
      // vendieron 2 y DESPUÉS se contó lo que quedaba (10), pero la hora del
      // aparato dejaba la venta "después" del conteo y la volvía a restar.
      const coca = await crearProducto({ nombre: 'Coca 1,5' });
      await http.post(`/inventario/stock/${coca}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/stock/${coca}/salida`).send({ cantidad: 2, motivo: 'venta' });
      await esperar(20);
      const atrasado = (d: Date) => new Date(d.getTime() - 10 * 60 * 1000).toISOString();
      const contadoA = atrasado(new Date());

      const respuesta = await http.post('/inventario/conteo').send({
        momento: contadoA,
        claveIdempotencia: 'toma-pc-atrasado-0001',
        relojDelAparato: atrasado(new Date()),
        lineas: [{ productoId: coca, contado: 10, momento: contadoA }],
      });

      expect(respuesta.status).toBe(201);
      expect((respuesta.body as { lineas: unknown[] }).lineas[0]).toMatchObject({ estado: 'coincide' });
      expect((await http.get(`/inventario/stock/${coca}`)).body).toMatchObject({ cantidad: 10 });
    });

    it('respeta lo vendido después de contar y deja la diferencia en el historial y la bitácora', async () => {
      const coca = await crearProducto({ nombre: 'Coca 1,5' });
      const pan = await crearProducto({ nombre: 'Pan' });
      await http.post(`/inventario/stock/${coca}/entrada`).send({ cantidad: 12, motivo: 'compra' });
      await http.post(`/inventario/stock/${pan}/entrada`).send({ cantidad: 30, motivo: 'compra' });
      await esperar(20);
      const momento = new Date().toISOString();
      await esperar(20);
      // Lo que se vendió mientras se contaba.
      const venta = await http.post(`/inventario/stock/${coca}/salida`).send({ cantidad: 3, motivo: 'venta' });
      expect(venta.status).toBe(201);

      const respuesta = await http.post('/inventario/conteo').send({
        momento,
        claveIdempotencia: 'toma-e2e-0001',
        lineas: [
          { productoId: coca, contado: 10 },
          { productoId: pan, contado: 30 },
        ],
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ corregidos: 1, coinciden: 1 });
      expect((respuesta.body as { lineas: unknown[] }).lineas[0]).toMatchObject({
        productoId: coca,
        estado: 'corregido',
        saldoAlMomento: 12,
        diferencia: -2,
        quedo: 7,
      });
      expect((await http.get(`/inventario/stock/${coca}`)).body).toMatchObject({ cantidad: 7 });
      const kardex = await http.get(`/inventario/movimientos/${coca}`);
      expect((kardex.body as unknown[])[0]).toMatchObject({ motivo: 'conteo', cantidad: 2, cantidadResultante: 7 });

      // Reenviar la misma toma no corrige de nuevo.
      const otraVez = await http.post('/inventario/conteo').send({
        momento,
        claveIdempotencia: 'toma-e2e-0001',
        lineas: [{ productoId: coca, contado: 10 }],
      });
      expect((otraVez.body as { lineas: Array<{ estado: string }> }).lineas[0].estado).toBe('ya-estaba');
      expect((await http.get(`/inventario/stock/${coca}`)).body).toMatchObject({ cantidad: 7 });

      const bitacora = await http.get('/auditoria?que=stock.conteo');
      expect(bitacora.status).toBe(200);
      expect(JSON.stringify(bitacora.body)).toContain('Contó 2 productos: 1 con diferencia');
    });

    // Re-auditoría del 19-10: contar o ajustar con una diferencia grande no le
    // avisaba a nadie, y la bitácora no decía qué productos ni cuánta plata.
    describe('la diferencia grande', () => {
      const avisos = async () =>
        app
          .get(DataSource)
          .query<Array<{ titulo: string; solo_administradores: boolean }>>(
            `SELECT titulo, solo_administradores FROM notificaciones_notificaciones WHERE tipo = 'diferencia_grande_en_stock'`,
          );

      it('contar con un faltante de $30.000 a costo le avisa al dueño, y la bitácora guarda productos y plata', async () => {
        const whisky = await crearProducto({ nombre: 'Whisky 750', precio: 9990, costo: 5000 });
        await http.post(`/inventario/stock/${whisky}/entrada`).send({ cantidad: 20, motivo: 'compra' });

        const respuesta = await http.post('/inventario/conteo').send({
          momento: new Date().toISOString(),
          claveIdempotencia: 'toma-grande-0001',
          lineas: [{ productoId: whisky, contado: 14 }],
        });

        expect(respuesta.status).toBe(201);
        expect((respuesta.body as { diferencia: unknown }).diferencia).toMatchObject({
          plata: -30000,
          grande: true,
          productos: [{ productoId: whisky, descripcion: 'Whisky 750', diferencia: -6, plata: -30000 }],
        });
        const [aviso] = await avisos();
        expect(aviso.titulo).toContain('faltan $30.000 a costo');
        expect(aviso.solo_administradores).toBe(true);
        const bitacora = JSON.stringify((await http.get('/auditoria?que=stock.conteo')).body);
        expect(bitacora).toContain('faltan $30.000 a costo');
        expect(bitacora).toContain('Whisky 750');
      });

      it('una diferencia chica queda en la bitácora con su plata, sin molestar al dueño', async () => {
        const chicle = await crearProducto({ nombre: 'Chicle', precio: 200, costo: 100 });
        await http.post(`/inventario/stock/${chicle}/entrada`).send({ cantidad: 50, motivo: 'compra' });

        const respuesta = await http.post('/inventario/conteo').send({
          momento: new Date().toISOString(),
          claveIdempotencia: 'toma-chica-0001',
          lineas: [{ productoId: chicle, contado: 49 }],
        });

        expect((respuesta.body as { diferencia: unknown }).diferencia).toMatchObject({ plata: -100, grande: false });
        expect(await avisos()).toEqual([]);
        expect(JSON.stringify((await http.get('/auditoria?que=stock.conteo')).body)).toContain('faltan $100 a costo');
      });

      it('ajustar a mano con una diferencia grande también avisa, y dice la plata', async () => {
        const vino = await crearProducto({ nombre: 'Vino reserva', precio: 6990, costo: 3000 });
        await http.post(`/inventario/stock/${vino}/entrada`).send({ cantidad: 10, motivo: 'compra' });

        const ajuste = await http
          .post(`/inventario/stock/${vino}/ajuste`)
          .send({ cantidadNueva: 2, motivo: 'ajuste_manual', claveIdempotencia: 'ajuste-grande-0001' });

        expect(ajuste.status).toBe(201);
        expect(ajuste.body).toMatchObject({ resultado: 'registrado', diferencia: { unidades: -8, plata: -24000, grande: true } });
        expect((await avisos()).map((a) => a.titulo)).toEqual([
          'Ajustaron el stock con una diferencia grande: faltan $24.000 a costo',
        ]);
        expect(JSON.stringify((await http.get('/auditoria?que=stock.ajuste')).body)).toContain('faltan $24.000 a costo');
      });

      // Revisión del 28-11 (#113): la merma a mano no avisaba nunca, por grande que fuera.
      it('una merma a mano grande también avisa al dueño, y la bitácora dice por qué salió', async () => {
        const vino = await crearProducto({ nombre: 'Vino reserva', precio: 6990, costo: 3000 });
        await http.post(`/inventario/stock/${vino}/entrada`).send({ cantidad: 10, motivo: 'compra' });

        const merma = await http
          .post(`/inventario/stock/${vino}/salida`)
          .send({ cantidad: 8, motivo: 'merma', causa: 'roto', claveIdempotencia: 'merma-grande-0001' });

        expect(merma.status).toBe(201);
        expect((await avisos()).map((a) => a.titulo)).toEqual(['Sacaron mercadería a mano por $24.000 a costo']);
        expect(JSON.stringify((await http.get('/auditoria?que=stock.merma')).body)).toContain('Anotó merma de 8 (se rompió)');
      });

      it('una merma chica no molesta al dueño', async () => {
        const pan = await crearProducto({ nombre: 'Pan', precio: 2500, costo: 1200 });
        await http.post(`/inventario/stock/${pan}/entrada`).send({ cantidad: 40, motivo: 'compra' });

        await http.post(`/inventario/stock/${pan}/salida`).send({ cantidad: 2, motivo: 'merma', causa: 'vencido' });

        expect(await avisos()).toEqual([]);
      });
    });
  });

  // Revisión del 28-11 (#113): a mano se aceptaba cualquier motivo del kardex.
  describe('los motivos a mano', () => {
    it('una salida a mano no puede quedar como conteo ni como receta', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      for (const motivo of ['conteo', 'receta', 'anulacion_compra']) {
        const respuesta = await http.post(`/inventario/stock/${productoId}/salida`).send({ cantidad: 1, motivo });
        expect(respuesta.status).toBe(409);
        expect((respuesta.body as { code: string }).code).toBe('MOTIVO_NO_ES_A_MANO');
      }
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(Number((stock.body as { cantidad: number }).cantidad)).toBe(10);
    });

    it('una entrada a mano no puede quedar como venta anulada', async () => {
      const productoId = await crearProducto();

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/entrada`)
        .send({ cantidad: 5, motivo: 'anulacion_venta' });

      expect(respuesta.status).toBe(409);
      expect((respuesta.body as { code: string }).code).toBe('MOTIVO_NO_ES_A_MANO');
    });

    it('el porqué de la salida es de la lista: lo demás no se acepta', async () => {
      const productoId = await crearProducto();
      await http.post(`/inventario/stock/${productoId}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      const respuesta = await http
        .post(`/inventario/stock/${productoId}/salida`)
        .send({ cantidad: 1, motivo: 'merma', causa: 'se lo llevo el gato' });

      expect(respuesta.status).toBe(400);
    });
  });

});
