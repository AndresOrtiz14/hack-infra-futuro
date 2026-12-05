/**
 * Suite de integración HTTP del módulo `compras` (soporte): proveedores,
 * categorías de gasto, gastos (con su reverso en tesorería vía el evento
 * `gasto.registrado`/`gasto.anulado`) y facturas de compra (con su entrada de
 * stock vía `compra.ingresada` y su pago vía `compra.pagada`). Ver
 * `src/modules/soporte/compras/infrastructure/http/` para los controllers y
 * DTOs exactos que ejercitan estos tests.
 *
 * Los flujos cruzados compras→tesorería y compras→inventario se verifican acá
 * (no en los suites de esos módulos) porque el origen del evento es
 * `compras`: se registra/paga/anula desde este módulo y se comprueba el
 * efecto en la cuenta (`GET /cuentas/:id`) o en el stock
 * (`GET /inventario/stock/:productoId`). El bus de eventos entrega por el
 * camino rápido (awaited antes de que el controller responda), así que no
 * hace falta ningún sleep/poll.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

describe('Compras (proveedores, categorías de gasto, gastos y facturas de compra) — E2E HTTP', () => {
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
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Crea un proveedor vía la API y devuelve su id: precondición del resto de los tests. */
  async function crearProveedor(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/proveedores').send({
      nombre: 'Distribuidora Los Andes',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Crea una categoría de gasto vía la API y devuelve su id. */
  async function crearCategoriaGasto(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/categorias-gasto').send({
      nombre: 'Combustible',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Crea una cuenta de tesorería vía la API (módulo `tesoreria`) y devuelve su id: precondición
   * de los flujos que descuentan/acreditan saldo. */
  async function crearCuenta(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/cuentas').send({
      nombre: 'Caja principal',
      tipo: 'caja',
      saldoInicial: 500000,
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Crea un producto vía la API (módulo `catalogo`) y devuelve su id: precondición de las
   * líneas de factura de compra que sí mueven stock. */
  async function crearProducto(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/productos').send({
      nombre: 'Caja de tomates',
      precio: 5000,
      tasaIva: '19',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  describe('POST /proveedores', () => {
    // POST /proveedores — registra un proveedor con contacto y devuelve su id.
    it('registra un proveedor con datos de contacto', async () => {
      const respuesta = await http.post('/proveedores').send({
        nombre: 'Distribuidora Los Andes',
        rut: '76.123.456-0',
        contacto: { telefono: '+56 9 1234 5678', email: 'ventas@proveedor.cl', notas: 'Entrega los martes' },
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // POST /proveedores — nombre vacío es rechazado por el ValidationPipe (MinLength(1)).
    it('rechaza un nombre vacío con 400', async () => {
      const respuesta = await http.post('/proveedores').send({ nombre: '' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('GET /proveedores', () => {
    // GET /proveedores — lista los proveedores activos del tenant.
    it('lista los proveedores creados', async () => {
      await crearProveedor({ nombre: 'Distribuidora Los Andes' });
      await crearProveedor({ nombre: 'Verduras del Valle' });

      const respuesta = await http.get('/proveedores');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(2);
      expect(respuesta.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ nombre: 'Distribuidora Los Andes', activo: true }),
          expect.objectContaining({ nombre: 'Verduras del Valle', activo: true }),
        ]),
      );
    });
  });

  describe('PATCH /proveedores/:id', () => {
    // PATCH /proveedores/:id — actualiza nombre/rut/contacto de un proveedor existente.
    it('actualiza los datos de un proveedor', async () => {
      const id = await crearProveedor({ nombre: 'Distribuidora Los Andes' });

      const respuesta = await http.patch(`/proveedores/${id}`).send({
        nombre: 'Distribuidora Los Andes SpA',
        rut: '76.123.456-0',
      });
      expect(respuesta.status).toBe(200);

      const listado = await http.get('/proveedores');
      expect(listado.body[0]).toMatchObject({ id, nombre: 'Distribuidora Los Andes SpA', rut: '76123456-0' });
    });
  });

  describe('PATCH /proveedores/:id/desactivar', () => {
    // PATCH /proveedores/:id/desactivar — oculta el proveedor del listado de activos.
    it('desactiva un proveedor', async () => {
      const id = await crearProveedor();

      const desactivado = await http.patch(`/proveedores/${id}/desactivar`);
      expect(desactivado.status).toBe(200);

      const listado = await http.get('/proveedores');
      expect(listado.body).toHaveLength(0);
    });
  });

  describe('ciclo de categorías de gasto', () => {
    // POST /categorias-gasto + GET /categorias-gasto — crea y lista una categoría activa.
    it('crea una categoría de gasto y aparece en el listado', async () => {
      await crearCategoriaGasto({ nombre: 'Combustible' });

      const respuesta = await http.get('/categorias-gasto');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([expect.objectContaining({ nombre: 'Combustible', activa: true })]);
    });

    // PATCH /categorias-gasto/:id — renombra la categoría.
    it('renombra una categoría de gasto', async () => {
      const id = await crearCategoriaGasto({ nombre: 'Combustible' });

      const respuesta = await http.patch(`/categorias-gasto/${id}`).send({ nuevoNombre: 'Combustible y peajes' });
      expect(respuesta.status).toBe(200);

      const listado = await http.get('/categorias-gasto');
      expect(listado.body[0].nombre).toBe('Combustible y peajes');
    });

    // PATCH /categorias-gasto/:id/desactivar + PATCH /categorias-gasto/:id/activar — ciclo completo.
    it('desactiva y reactiva una categoría de gasto', async () => {
      const id = await crearCategoriaGasto();

      const desactivada = await http.patch(`/categorias-gasto/${id}/desactivar`);
      expect(desactivada.status).toBe(200);
      expect((await http.get('/categorias-gasto')).body).toHaveLength(0);

      const activada = await http.patch(`/categorias-gasto/${id}/activar`);
      expect(activada.status).toBe(200);
      expect((await http.get('/categorias-gasto')).body).toHaveLength(1);
    });
  });

  describe('gastos: ciclo con reverso en la cuenta de tesorería', () => {
    // POST /gastos — registra un gasto ya pagado; GET /cuentas/:id (tesorería) confirma que el
    // saldo de la cuenta BAJÓ el monto del gasto (evento `gasto.registrado` ->
    // OnGastoRegistradoHandler -> AplicarMovimientoCuentaUseCase).
    it('registra un gasto y descuenta el saldo de la cuenta con que se pagó', async () => {
      const categoriaId = await crearCategoriaGasto();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });

      const respuesta = await http.post('/gastos').send({
        categoriaId,
        descripcion: 'Combustible camioneta',
        monto: 45000,
        fecha: '2026-07-10T00:00:00.000Z',
        cuentaId,
        medioPago: 'efectivo',
      });
      expect(respuesta.status).toBe(201);

      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body).toMatchObject({ saldo: 500000 - 45000 });
    });

    // GET /gastos?categoriaId=... — lista los gastos de una categoría.
    it('lista los gastos de una categoría', async () => {
      const categoriaId = await crearCategoriaGasto();
      const cuentaId = await crearCuenta();
      await http.post('/gastos').send({
        categoriaId,
        descripcion: 'Combustible camioneta',
        monto: 45000,
        fecha: '2026-07-10T00:00:00.000Z',
        cuentaId,
        medioPago: 'efectivo',
      });

      const respuesta = await http.get('/gastos').query({ categoriaId });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([
        expect.objectContaining({ descripcion: 'Combustible camioneta', monto: 45000, estado: 'registrado' }),
      ]);
    });

    // PATCH /gastos/:id/anular — RN-15: anula el gasto; GET /cuentas/:id confirma que el saldo
    // se REPUSO (evento `gasto.anulado` -> OnGastoAnuladoHandler).
    it('anula un gasto y repone el saldo de la cuenta', async () => {
      const categoriaId = await crearCategoriaGasto();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      const registrado = await http.post('/gastos').send({
        categoriaId,
        descripcion: 'Combustible camioneta',
        monto: 45000,
        fecha: '2026-07-10T00:00:00.000Z',
        cuentaId,
        medioPago: 'efectivo',
      });
      const gastoId = registrado.body.id;
      expect((await http.get(`/cuentas/${cuentaId}`)).body.saldo).toBe(500000 - 45000);

      const anulado = await http.patch(`/gastos/${gastoId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });
      expect(anulado.status).toBe(200);

      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body).toMatchObject({ saldo: 500000 });
    });

    it('GET /gastos con desde y hasta trae solo los de ese mes', async () => {
      const categoriaId = await crearCategoriaGasto();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      for (const [descripcion, fecha] of [['Julio', '2026-07-31'], ['Agosto', '2026-08-01'], ['Septiembre', '2026-09-01']]) {
        await http.post('/gastos').send({ categoriaId, descripcion, monto: 1000, fecha, cuentaId, medioPago: 'efectivo' });
      }
      const agosto = await http.get('/gastos?desde=2026-08-01&hasta=2026-08-31');
      expect(agosto.status).toBe(200);
      expect((agosto.body as Array<{ descripcion: string }>).map((g) => g.descripcion)).toEqual(['Agosto']);
      expect((await http.get('/gastos')).body).toHaveLength(3);
      expect((await http.get('/gastos?desde=agosto')).status).toBe(400);
    });

    it('anular un gasto de otro día sin la clave de un administrador no lo anula', async () => {
      const categoriaId = await crearCategoriaGasto();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      const registrado = await http.post('/gastos').send({
        categoriaId,
        descripcion: 'Gas',
        monto: 5000,
        fecha: '2026-07-10',
        cuentaId,
        medioPago: 'efectivo',
      });
      const sinClave = await http.patch(`/gastos/${(registrado.body as { id: string }).id}/anular`);
      expect(sinClave.status).toBe(409);
      expect((sinClave.body as { code: string }).code).toBe('CLAVE_INCORRECTA');
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(495000);
    });

    // Revisión del front del 15-09: se cortó la señal al guardar, la pantalla
    // reintentó y quedaron dos gastos "Bolsas" de $3.500 (la caja bajó $7.000).
    it('el reintento con la misma clave del intento es el mismo gasto: la caja baja una sola vez', async () => {
      const categoriaId = await crearCategoriaGasto();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      const gasto = {
        categoriaId,
        descripcion: 'Bolsas',
        monto: 3500,
        fecha: '2026-07-10T00:00:00.000Z',
        cuentaId,
        medioPago: 'efectivo',
        claveIdempotencia: 'intento-bolsas-1',
      };

      const primero = await http.post('/gastos').send(gasto);
      const reintento = await http.post('/gastos').send(gasto);

      expect(primero.status).toBe(201);
      expect(reintento.status).toBe(201);
      expect((reintento.body as { id: string }).id).toBe((primero.body as { id: string }).id);
      expect((await http.get('/gastos')).body).toHaveLength(1);
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(500000 - 3500);

      // Otro intento (otra clave) sí es otro gasto.
      await http.post('/gastos').send({ ...gasto, claveIdempotencia: 'intento-bolsas-2' });
      expect(((await http.get(`/cuentas/${cuentaId}`)).body as { saldo: number }).saldo).toBe(500000 - 7000);
    });
  });

  /**
   * Cada gasto es de un local, o General del negocio. Lo que se prueba: que un
   * local no gaste con la caja de otro, que cada local vea lo suyo y lo
   * general, y que la cuenta cuadre (los locales más General dan el total).
   */
  describe('gastos por local', () => {
    type GastoListado = { id: string; monto: number; sucursalId: string | null };
    const cuerpo = <T>(respuesta: request.Response): T => respuesta.body as T;
    const idDe = (respuesta: request.Response): string => cuerpo<{ id: string }>(respuesta).id;
    const codigoDe = (respuesta: request.Response): string => cuerpo<{ code: string }>(respuesta).code;
    const saldoDe = (respuesta: request.Response): number => cuerpo<{ saldo: number }>(respuesta).saldo;

    async function abrirNorte(): Promise<string> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-gastos-por-local', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      const respuesta = await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });
      expect(respuesta.status).toBe(201);
      return idDe(respuesta);
    }

    /** Un cliente HTTP parado en un local, o en "Todos los locales" con `null`. */
    function parado(sucursalId: string | null) {
      const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
      const con = (req: request.Test) =>
        req
          .set('X-Tenant', TENANT_ID_PRUEBA)
          .set('Authorization', `Bearer ${token}`)
          .set('X-Sucursal', sucursalId ?? 'consolidado');
      return {
        get: (url: string) => con(agente.get(url)),
        post: (url: string) => con(agente.post(url)),
      };
    }

    async function escenario() {
      const norte = await abrirNorte();
      const categoriaId = await crearCategoriaGasto();
      const cajaMatriz = await crearCuenta({ nombre: 'Caja matriz' });
      const cajaNorte = idDe(
        await parado(norte).post('/cuentas').send({ nombre: 'Caja Norte', tipo: 'caja', saldoInicial: 500000 }),
      );
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco' });
      const gasto = (cuentaId: string, monto: number, extra: Record<string, unknown> = {}) => ({
        categoriaId,
        descripcion: `Gasto de ${monto}`,
        monto,
        fecha: '2026-07-10T00:00:00.000Z',
        cuentaId,
        medioPago: cuentaId === banco ? 'transferencia' : 'efectivo',
        ...extra,
      });
      return { norte, cajaMatriz, cajaNorte, banco, gasto };
    }

    const suma = (gastos: GastoListado[]) => gastos.reduce((s, g) => s + g.monto, 0);
    const listado = async (sucursalId: string | null) => cuerpo<GastoListado[]>(await parado(sucursalId).get('/gastos'));

    it('desde un local no se paga con la caja de otro, y no queda nada anotado', async () => {
      const { norte, cajaMatriz, gasto } = await escenario();

      const respuesta = await parado(norte).post('/gastos').send(gasto(cajaMatriz, 1000));

      expect(respuesta.status).toBe(409);
      expect(codigoDe(respuesta)).toBe('CUENTA_NO_DISPONIBLE_EN_ESTE_LOCAL');
      expect(await listado(null)).toHaveLength(0);
      expect(saldoDe(await http.get(`/cuentas/${cajaMatriz}`))).toBe(500000);
    });

    it('cada local ve sus gastos y los generales, y los locales más General dan el total del negocio', async () => {
      const { norte, cajaNorte, banco, gasto } = await escenario();
      expect((await http.post('/gastos').send(gasto(banco, 1000))).status).toBe(201); // de la casa matriz
      expect((await parado(norte).post('/gastos').send(gasto(cajaNorte, 2000))).status).toBe(201); // de Norte
      expect((await parado(null).post('/gastos').send(gasto(banco, 4000))).status).toBe(201); // General
      expect((await parado(null).post('/gastos').send(gasto(banco, 8000, { sucursalId: norte }))).status).toBe(201);

      const enMatriz = await listado(SUCURSAL_ID_PRUEBA);
      const enNorte = await listado(norte);
      const todos = await listado(null);

      const propios = (gastos: GastoListado[]) => gastos.filter((g) => g.sucursalId !== null);
      const generales = todos.filter((g) => g.sucursalId === null);
      expect(propios(enMatriz).map((g) => g.monto)).toEqual([1000]);
      expect(propios(enMatriz).every((g) => g.sucursalId === SUCURSAL_ID_PRUEBA)).toBe(true);
      expect(propios(enNorte).map((g) => g.monto).sort()).toEqual([2000, 8000]);
      // El General se ve desde los dos locales, aparte.
      expect(enMatriz.filter((g) => g.sucursalId === null).map((g) => g.monto)).toEqual([4000]);
      expect(enNorte.filter((g) => g.sucursalId === null).map((g) => g.monto)).toEqual([4000]);
      expect(suma(propios(enMatriz)) + suma(propios(enNorte)) + suma(generales)).toBe(suma(todos));
      expect(suma(todos)).toBe(15000);
    });

    it('desde "Todos los locales" con la caja de Norte, la plata sale de Norte y el movimiento queda en Norte', async () => {
      const { norte, cajaNorte, gasto } = await escenario();

      const registrado = await parado(null).post('/gastos').send(gasto(cajaNorte, 3000));

      expect(registrado.status).toBe(201);
      expect((await listado(norte)).map((g) => [g.monto, g.sucursalId])).toEqual([[3000, norte]]);
      expect(saldoDe(await parado(norte).get(`/cuentas/${cajaNorte}`))).toBe(500000 - 3000);
      const movimientos = await app
        .get(DataSource)
        .query<Array<{ sucursal_id: string | null }>>(
          'SELECT sucursal_id FROM tesoreria_movimientos_caja WHERE referencia_id = $1',
          [`gasto:${idDe(registrado)}`],
        );
      expect(movimientos[0].sucursal_id).toBe(norte);
    });

    it('el local elegido desde "Todos los locales" tiene que ser uno del negocio', async () => {
      const { banco, gasto } = await escenario();

      const respuesta = await parado(null)
        .post('/gastos')
        .send(gasto(banco, 1000, { sucursalId: '00000000-0000-4000-8000-00000000dead' }));

      expect(respuesta.status).toBe(409);
      expect(codigoDe(respuesta)).toBe('LOCAL_DEL_GASTO_INVALIDO');
    });
  });

  describe('facturas de compra: ciclo con entrada de stock y pago', () => {
    // POST /facturas-compra — registra una factura con una línea de cantidad decimal (2.5, kg);
    // GET /inventario/stock/:productoId (módulo `inventario`) confirma que el stock ENTRÓ una
    // sola vez, por el monto exacto de la línea (evento `compra.ingresada` ->
    // OnCompraIngresadaHandler -> RegistrarEntradaStockUseCase).
    it('registra una factura de compra y hace entrar el stock del producto una sola vez', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      // El producto recién creado ya tiene ficha de stock en 0 (OnProductoCreadoHandler).
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 0 });

      const respuesta = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000123',
        items: [
          {
            productoId,
            descripcion: 'Caja de tomates',
            cantidad: 2.5,
            precioUnitario: 3500,
            tasaIva: '19',
          },
        ],
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({
        id: expect.any(String),
        neto: Math.round(2.5 * 3500),
      });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 2.5 });

      // El kardex del producto tiene exactamente UN movimiento de entrada por esta compra (no
      // duplicado por una eventual reentrega del evento en el camino rápido).
      const movimientos = await http.get(`/inventario/movimientos/${productoId}`);
      expect(movimientos.body).toHaveLength(1);
      expect(movimientos.body[0]).toMatchObject({ tipo: 'entrada', motivo: 'compra', cantidad: 2.5 });
    });

    // GET /facturas-compra (sin proveedorId) — lista las facturas pendientes (cuentas por pagar).
    it('lista las facturas pendientes cuando no se filtra por proveedor', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000123',
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad: 10, precioUnitario: 3500, tasaIva: '19' }],
      });

      const respuesta = await http.get('/facturas-compra');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([expect.objectContaining({ proveedorId, numeroDocumento: 'F-000123', estado: 'pendiente' })]);
    });

    // GET /facturas-compra?proveedorId=... — lista TODAS las facturas de un proveedor (no solo pendientes).
    it('lista las facturas de un proveedor cuando se filtra por proveedorId', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000123',
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad: 10, precioUnitario: 3500, tasaIva: '19' }],
      });

      const respuesta = await http.get('/facturas-compra').query({ proveedorId });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(1);
    });

    // PATCH /facturas-compra/:id/pagar — paga una factura pendiente desde una cuenta; GET
    // /cuentas/:id confirma que el saldo BAJÓ el total de la factura (evento `compra.pagada` ->
    // OnCompraPagadaHandler -> AplicarMovimientoCuentaUseCase).
    it('paga una factura pendiente y descuenta el saldo de la cuenta', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      const factura = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000123',
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad: 10, precioUnitario: 3500, tasaIva: '19' }],
      });
      const total = factura.body.total;

      const pagada = await http.patch(`/facturas-compra/${factura.body.id}/pagar`).send({
        cuentaId,
        medioPago: 'transferencia',
      });
      expect(pagada.status).toBe(200);

      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body).toMatchObject({ saldo: 500000 - total });
    });

    // PATCH /facturas-compra/:id/anular — RN-11: una factura PENDIENTE se puede anular.
    it('anula una factura pendiente', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      const factura = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000123',
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad: 10, precioUnitario: 3500, tasaIva: '19' }],
      });

      const respuesta = await http.patch(`/facturas-compra/${factura.body.id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBe(200);
    });

    // Revisión del 28-11-2026: con solo el permiso de Gastos, cualquiera anulaba
    // una compra de cualquier fecha y hacía desaparecer mercadería y deuda.
    it('anular una compra sin la clave de un administrador, o con una equivocada, no la anula', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      const factura = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000124',
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad: 10, precioUnitario: 3500, tasaIva: '19' }],
      });
      const { id } = factura.body as { id: string };

      const sinClave = await http.patch(`/facturas-compra/${id}/anular`);
      const equivocada = await http.patch(`/facturas-compra/${id}/anular`).send({ clave: 'no-es-la-clave' });

      for (const rechazo of [sinClave, equivocada]) {
        expect(rechazo.status).toBe(409);
        expect((rechazo.body as { code: string }).code).toBe('CLAVE_INCORRECTA');
      }
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 10 });
      const lista = (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as Array<{ estado: string }>;
      expect(lista[0].estado).toBe('pendiente');
    });

    // Revisión del front del 15-09: anular dejaba las unidades en el stock.
    it('anular una factura saca del stock lo que había metido, sin borrar la entrada', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      const factura = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000777',
        items: [{ productoId, descripcion: 'Arroz', cantidad: 120, precioUnitario: 900, tasaIva: '19' }],
      });
      const { id } = factura.body as { id: string };
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 120 });

      const respuesta = await http.patch(`/facturas-compra/${id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBe(200);
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 0 });
      const movimientos = await http.get(`/inventario/movimientos/${productoId}`);
      expect(movimientos.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ tipo: 'entrada', motivo: 'compra', cantidad: 120 }),
          expect.objectContaining({ tipo: 'salida', motivo: 'anulacion_compra', cantidad: 120 }),
        ]),
      );
    });

    // PATCH /facturas-compra/:id/anular — RN-11: una factura YA PAGADA se rechaza
    // (CompraNoAnulableException) en vez de anularse silenciosamente.
    it('rechaza anular una factura ya pagada', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      const cuentaId = await crearCuenta();
      const factura = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: 'F-000123',
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad: 10, precioUnitario: 3500, tasaIva: '19' }],
      });
      await http.patch(`/facturas-compra/${factura.body.id}/pagar`).send({ cuentaId, medioPago: 'transferencia' });

      const respuesta = await http.patch(`/facturas-compra/${factura.body.id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });
  });

  /**
   * La ficha del proveedor se reemplaza ENTERA al actualizar, así que el
   * listado tiene que devolver el contacto o la pantalla de edición lo borra al
   * guardar. Es el mismo bug que tuvo la ficha de clientes.
   */
  /**
   * Auditoría del 19-10: la factura solo se podía pagar entera, el vencimiento
   * del XML se leía pero no se guardaba, y Proveedores no decía cuánto se debía.
   */
  describe('abonos, vencimiento y saldo por proveedor', () => {
    type Cuerpo = Record<string, unknown> & { code?: string; message?: string };
    const cuerpo = (r: { body: unknown }) => r.body as Cuerpo;
    const saldoDe = async (cuentaId: string) => cuerpo(await http.get(`/cuentas/${cuentaId}`)).saldo;
    type FilaDeLista = { id: string; fechaVencimiento: string | null; abonado: number; saldo: number };
    const listaDe = async (proveedorId: string) =>
      (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as FilaDeLista[];
    const hoyMas = (dias: number) => {
      const d = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d);
    };

    async function facturaDe(proveedorId: string, folio: string, cantidad: number, vence?: string) {
      const productoId = await crearProducto();
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        numeroDocumento: folio,
        fechaVencimiento: vence,
        items: [{ productoId, descripcion: 'Caja de tomates', cantidad, precioUnitario: 10000, tasaIva: '19' }],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body as { id: string; total: number };
    }

    it('dos abonos salen de la caja cada uno, y el que completa la deja pagada', async () => {
      const proveedorId = await crearProveedor();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      const factura = await facturaDe(proveedorId, 'F-ABONO-1', 10); // 119.000

      const primero = await http
        .post(`/facturas-compra/${factura.id}/abonos`)
        .send({ cuentaId, medioPago: 'transferencia', monto: 50000, claveIdempotencia: 'abono-uno-0001' });
      expect(primero.status).toBe(201);
      expect(cuerpo(primero)).toMatchObject({ abonado: 50000, saldo: 69000, estado: 'pendiente' });
      // El doble toque no paga dos veces.
      await http
        .post(`/facturas-compra/${factura.id}/abonos`)
        .send({ cuentaId, medioPago: 'transferencia', monto: 50000, claveIdempotencia: 'abono-uno-0001' });

      const segundo = await http
        .post(`/facturas-compra/${factura.id}/abonos`)
        .send({ cuentaId, medioPago: 'transferencia', monto: 69000, claveIdempotencia: 'abono-dos-0002' });
      expect(cuerpo(segundo)).toMatchObject({ saldo: 0, estado: 'pagada' });

      expect(await saldoDe(cuentaId)).toBe(500000 - 119000);
    });

    it('un abono por más de lo que se debe se rechaza en palabras', async () => {
      const proveedorId = await crearProveedor();
      const cuentaId = await crearCuenta();
      const factura = await facturaDe(proveedorId, 'F-ABONO-2', 1); // 11.900

      const respuesta = await http
        .post(`/facturas-compra/${factura.id}/abonos`)
        .send({ cuentaId, medioPago: 'efectivo', monto: 20000 });

      expect(respuesta.status).toBe(409);
      expect(cuerpo(respuesta).code).toBe('ABONO_INVALIDO');
      expect(cuerpo(respuesta).message).toContain('11.900');
    });

    it('pagar el resto después de un abono saca de la caja solo el saldo', async () => {
      const proveedorId = await crearProveedor();
      const cuentaId = await crearCuenta({ saldoInicial: 500000 });
      const factura = await facturaDe(proveedorId, 'F-ABONO-3', 10); // 119.000
      await http.post(`/facturas-compra/${factura.id}/abonos`).send({ cuentaId, medioPago: 'efectivo', monto: 19000 });

      await http.patch(`/facturas-compra/${factura.id}/pagar`).send({ cuentaId, medioPago: 'transferencia' });

      expect(await saldoDe(cuentaId)).toBe(500000 - 119000);
    });

    it('la factura con abonos no se puede anular', async () => {
      const proveedorId = await crearProveedor();
      const cuentaId = await crearCuenta();
      const factura = await facturaDe(proveedorId, 'F-ABONO-4', 1);
      await http.post(`/facturas-compra/${factura.id}/abonos`).send({ cuentaId, medioPago: 'efectivo', monto: 1000 });

      const anulada = await http.patch(`/facturas-compra/${factura.id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(anulada.status).toBe(409);
      expect(cuerpo(anulada).code).toBe('COMPRA_CON_ABONOS_NO_ANULABLE');
    });

    it('Proveedores dice cuánto se debe y qué vence esta semana', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Distribuidora Sur' });
      const cuentaId = await crearCuenta();
      const vencida = await facturaDe(proveedorId, 'F-VENCE-1', 1, hoyMas(-3)); // 11.900
      await facturaDe(proveedorId, 'F-VENCE-2', 2, hoyMas(4)); // 23.800
      await facturaDe(proveedorId, 'F-VENCE-3', 3, hoyMas(30)); // 35.700
      await http.post(`/facturas-compra/${vencida.id}/abonos`).send({ cuentaId, medioPago: 'efectivo', monto: 1900 });

      const saldos = await http.get('/proveedores/saldos');

      expect(saldos.status).toBe(200);
      const fila = (saldos.body as Array<{ proveedorId: string }>).find((f) => f.proveedorId === proveedorId);
      expect(fila).toMatchObject({
        nombre: 'Distribuidora Sur',
        saldo: 10000 + 23800 + 35700,
        facturasPendientes: 3,
        vencido: 10000,
        venceEstaSemana: 23800,
        proximoVencimiento: hoyMas(-3),
      });
      const conVencimiento = (await listaDe(proveedorId)).find((f) => f.id === vencida.id);
      expect(conVencimiento).toMatchObject({ fechaVencimiento: hoyMas(-3), abonado: 1900, saldo: 10000 });
    });

    it('el vencimiento se puede poner o corregir a mano', async () => {
      const proveedorId = await crearProveedor();
      const factura = await facturaDe(proveedorId, 'F-VENCE-4', 1);

      const cambio = await http.patch(`/facturas-compra/${factura.id}/vencimiento`).send({ fechaVencimiento: '2026-12-01' });

      expect(cambio.status).toBe(200);
      expect((await listaDe(proveedorId))[0].fechaVencimiento).toBe('2026-12-01');
    });
  });

  /**
   * LA NOTA DE CRÉDITO DEL PROVEEDOR. Auditoría del 19-10: no había cómo
   * cargarla (solo entraban facturas), así que la deuda, el stock, el IVA
   * crédito y el costo quedaban como si la devolución no hubiera existido.
   */
  describe('la nota de crédito del proveedor', () => {
    beforeEach(async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
    });

    type Lista = Array<{ id: string; tipoDocumento: string; estado: string; saldo: number; total: number }>;
    const costoDe = async (id: string) =>
      ((await http.get('/productos')).body as Array<{ id: string; costo: number | null }>).find((p) => p.id === id)
        ?.costo ?? null;
    const stockDe = async (id: string) =>
      (((await http.get(`/inventario/stock/${id}`)).body as { cantidad?: number }).cantidad ?? null);

    async function factura(proveedorId: string, productoId: string, folio: string) {
      const r = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-20T00:00:00.000Z',
        numeroDocumento: folio,
        items: [{ productoId, descripcion: 'Maní', cantidad: 10, precioUnitario: 1000, tasaIva: '19' }],
      });
      expect(r.status).toBe(201);
      return (r.body as { id: string }).id;
    }

    it('con devolución: rebaja la deuda, saca el stock, resta del libro y el costo queda', async () => {
      const proveedorId = await crearProveedor();
      const mani = await crearProducto({ nombre: 'Maní' });
      const facturaId = await factura(proveedorId, mani, 'F-NC-1');
      expect(await stockDe(mani)).toBe(10);
      expect(await costoDe(mani)).toBe(1000);

      const nota = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: 'NC-1',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: facturaId,
        devuelveMercaderia: true,
        items: [{ productoId: mani, descripcion: 'Devolución maní', cantidad: 2, precioUnitario: 1000, tasaIva: '19' }],
      });

      expect(nota.status).toBe(201);
      expect(nota.body).toMatchObject({ total: 2380, rebajadoDeLaFactura: 2380 });
      expect(await stockDe(mani)).toBe(8);
      // Se devolvió al mismo precio que se pagó: el costo de lo que queda no cambia.
      expect(await costoDe(mani)).toBe(1000);
      const lista = (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as Lista;
      expect(lista.find((f) => f.id === facturaId)).toMatchObject({ estado: 'pendiente', saldo: 11900 - 2380 });
      expect(lista.find((f) => f.tipoDocumento === 'nota_credito')).toMatchObject({ estado: 'aplicada', total: 2380 });
      const kardex = (await http.get(`/inventario/movimientos/${mani}`)).body as Array<{ motivo: string }>;
      expect(kardex[0].motivo).toBe('devolucion_compra');

      const libro = (await http.get('/reportes/libros?desde=2026-08-01T00:00:00&hasta=2026-08-31T23:59:59')).body as {
        compras: Array<{ numeroDocumento: string; neto: number; iva: number; total: number; tipoDocumento: string }>;
      };
      expect(libro.compras.find((f) => f.numeroDocumento === 'NC-1')).toMatchObject({
        tipoDocumento: 'nota_credito',
        neto: -2000,
        iva: -380,
        total: -2380,
      });
    });

    it('sin devolución es una rebaja de precio: el stock queda y el costo baja', async () => {
      const proveedorId = await crearProveedor();
      const mani = await crearProducto({ nombre: 'Maní' });
      const facturaId = await factura(proveedorId, mani, 'F-NC-2');

      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: 'NC-2',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: facturaId,
        items: [{ productoId: mani, descripcion: 'Rebaja de precio', cantidad: 10, precioUnitario: 200, tasaIva: '19' }],
      });

      expect(await stockDe(mani)).toBe(10);
      // (10 × 1.000 − 2.000) / 10
      expect(await costoDe(mani)).toBe(800);
    });

    // Revisión del 28-11-2026: con 9 de las 10 ya vendidas, toda la rebaja
    // caía en la que quedaba y el costo quedaba en $0.
    it('la rebaja de precio que llega después de vender se reparte entre las unidades de la factura', async () => {
      const proveedorId = await crearProveedor();
      const mani = await crearProducto({ nombre: 'Maní' });
      const facturaId = await factura(proveedorId, mani, 'F-NC-5');
      const salida = await http.post(`/inventario/stock/${mani}/salida`).send({ cantidad: 9, motivo: 'merma' });
      expect(salida.status).toBe(201);
      expect(await stockDe(mani)).toBe(1);

      const nota = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: 'NC-5',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: facturaId,
        items: [{ productoId: mani, descripcion: 'Rebaja de precio', cantidad: 1, precioUnitario: 2000, tasaIva: '19' }],
      });

      expect(nota.status).toBe(201);
      expect(await stockDe(mani)).toBe(1);
      // $200 menos por cada una de las 10 de la factura: la que queda vale $800.
      expect(await costoDe(mani)).toBe(800);
    });

    it('si la factura ya estaba pagada, la nota no rebaja deuda y lo dice', async () => {
      const proveedorId = await crearProveedor();
      const mani = await crearProducto({ nombre: 'Maní' });
      const cuentaId = await crearCuenta();
      const facturaId = await factura(proveedorId, mani, 'F-NC-3');
      await http.patch(`/facturas-compra/${facturaId}/pagar`).send({ cuentaId, medioPago: 'efectivo' });

      const nota = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: 'NC-3',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: facturaId,
        items: [{ productoId: mani, descripcion: 'Rebaja', cantidad: 1, precioUnitario: 1000, tasaIva: '19' }],
      });

      expect(nota.status).toBe(201);
      expect(nota.body).toMatchObject({ rebajadoDeLaFactura: 0 });
    });

    it('no se aplica a la factura de otro proveedor', async () => {
      const mani = await crearProducto({ nombre: 'Maní' });
      const facturaId = await factura(await crearProveedor({ nombre: 'Uno' }), mani, 'F-NC-4');

      const nota = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor({ nombre: 'Otro' }),
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: 'NC-4',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: facturaId,
        items: [{ productoId: mani, descripcion: 'Rebaja', cantidad: 1, precioUnitario: 1000, tasaIva: '19' }],
      });

      expect(nota.status).toBe(409);
      expect((nota.body as { code: string }).code).toBe('FACTURA_DE_LA_NOTA_NO_VALIDA');
    });
  });

  describe('la ficha del proveedor viaja completa', () => {
    it('el listado trae teléfono, correo y notas', async () => {
      await crearProveedor({
        nombre: 'Con contacto',
        contacto: { telefono: '+56 9 1234 5678', email: 'ventas@proveedor.cl', notas: 'Martes' },
      });

      const listado = await http.get('/proveedores');

      const item = listado.body.find((p: { nombre: string }) => p.nombre === 'Con contacto');
      expect(item.telefono).toBe('+56 9 1234 5678');
      expect(item.email).toBe('ventas@proveedor.cl');
      expect(item.notas).toBe('Martes');
    });

    it('corregir el nombre reenviando la ficha no pierde el contacto', async () => {
      const id = await crearProveedor({
        nombre: 'Los Andes',
        contacto: { telefono: '+56 9 1234 5678', email: 'ventas@proveedor.cl', notas: 'Martes' },
      });
      const antes = (await http.get('/proveedores')).body.find(
        (p: { id: string }) => p.id === id,
      );

      // Lo que hace la pantalla: manda de vuelta lo que ya estaba, con el
      // nombre cambiado.
      const respuesta = await http.patch(`/proveedores/${id}`).send({
        nombre: 'Distribuidora Los Andes',
        rut: antes.rut,
        contacto: { telefono: antes.telefono, email: antes.email, notas: antes.notas },
      });
      expect(respuesta.status).toBe(200);

      const despues = (await http.get('/proveedores')).body.find(
        (p: { id: string }) => p.id === id,
      );
      expect(despues.nombre).toBe('Distribuidora Los Andes');
      expect(despues.telefono).toBe('+56 9 1234 5678');
      expect(despues.email).toBe('ventas@proveedor.cl');
      expect(despues.notas).toBe('Martes');
    });
  });


  // ---------------------------------------------------------------------
  // La compra de la feria (verdulería): con boleta o sin papel.
  // ---------------------------------------------------------------------
  describe('compra sin factura', () => {
    const PERIODO = 'desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59';

    async function comprar(cuerpo: Partial<Record<string, unknown>> = {}) {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34 de la feria' });
      const productoId = await crearProducto({ nombre: 'Cajón de tomates' });
      return http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        items: [
          {
            productoId,
            descripcion: 'Cajón de tomates',
            cantidad: 1,
            precioUnitario: 10000,
            tasaIva: '19',
          },
        ],
        ...cuerpo,
      });
    }

    it('la factura sigue exigiendo folio', async () => {
      const respuesta = await comprar({ tipoDocumento: 'factura' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('NUMERO_DOCUMENTO_VACIO');
    });

    it('se registra la compra que llegó sin ningún papel', async () => {
      const respuesta = await comprar({ tipoDocumento: 'sin_documento' });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body.daCreditoFiscal).toBe(false);
    });

    it('sin factura NO hay IVA que recuperar: los $10.000 son costo entero', async () => {
      const respuesta = await comprar({ tipoDocumento: 'sin_documento' });

      expect(respuesta.body).toMatchObject({ neto: 10000, iva: 0, total: 10000 });
    });

    it('la mercadería entra al stock igual: se compró de verdad', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Lechuga' });

      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          { productoId, descripcion: 'Lechuga', cantidad: 12, precioUnitario: 500, tasaIva: '19' },
        ],
      });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 12 });
    });

    it('dos compras sin papel al mismo puesto el mismo día no chocan', async () => {
      // Con el folio vacío guardado como texto, la segunda reventaba contra el
      // índice único (tenant, proveedor, folio). En la feria se le compra dos
      // veces al mismo puesto sin ningún problema.
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Papas' });
      const cuerpo = {
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          { productoId, descripcion: 'Papas', cantidad: 1, precioUnitario: 8000, tasaIva: '19' },
        ],
      };

      const primera = await http.post('/facturas-compra').send(cuerpo);
      const segunda = await http.post('/facturas-compra').send(cuerpo);

      expect(primera.status).toBe(201);
      expect(segunda.status).toBe(201);
    });

    // Revisión del 28-11-2026: sin número no había cómo saber que el segundo
    // POST era el reintento del primero, y la mercadería entraba dos veces.
    it('el reintento con la misma clave del intento es la misma compra: el stock entra una vez', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Zapallo' });
      const cuerpo = {
        claveIdempotencia: 'compra-feria-7f3a-0001',
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [{ productoId, descripcion: 'Zapallo', cantidad: 12, precioUnitario: 500, tasaIva: '19' }],
      };

      const primera = await http.post('/facturas-compra').send(cuerpo);
      const reintento = await http.post('/facturas-compra').send(cuerpo);

      expect(primera.status).toBe(201);
      expect(reintento.status).toBe(201);
      expect((reintento.body as { id: string }).id).toBe((primera.body as { id: string }).id);
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 12 });
      expect((await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body).toHaveLength(1);

      const otra = await http
        .post('/facturas-compra')
        .send({ ...cuerpo, items: [{ ...cuerpo.items[0], cantidad: 3 }] });
      expect(otra.status).toBe(409);
      expect((otra.body as { code: string }).code).toBe('CLAVE_DE_COMPRA_USADA');
    });

    it('AL LIBRO DE COMPRAS SOLO ENTRA LA FACTURA', async () => {
      // Es el punto entero: meter la compra de la feria en el libro le declara
      // al SII un crédito fiscal que el negocio no puede probar con ningún
      // papel.
      await comprar({ tipoDocumento: 'sin_documento' });
      await comprar({ tipoDocumento: 'boleta', numeroDocumento: 'B-9912' });
      await comprar({ tipoDocumento: 'factura', numeroDocumento: 'F-000123' });

      const respuesta = await http.get(`/reportes/libros?${PERIODO}`);

      expect(respuesta.body.compras).toHaveLength(1);
      expect(respuesta.body.compras[0].numeroDocumento).toBe('F-000123');
    });

    // #64 (revisión del 28-11-2026, T2 del 12-11): el libro juntaba la compra
    // con su proveedor sin mirar de qué negocio era el proveedor. Una compra
    // que apuntara a un proveedor ajeno le mostraba al contador el nombre y el
    // RUT de otro negocio.
    it('el libro de compras no trae el proveedor de otro negocio', async () => {
      const compra = await comprar({ tipoDocumento: 'factura', numeroDocumento: 'F-000124' });
      const { id: compraId } = compra.body as { id: string };
      const ajeno = '00000000-0000-4000-8000-0000000000ee';
      const datos = app.get(DataSource);
      await datos.query(
        `INSERT INTO compras_proveedores (id, tenant_id, nombre, rut) VALUES ($1, '00000000-0000-4000-8000-0000000000cc', 'Proveedor de otro negocio', '11111111-1')`,
        [ajeno],
      );
      await datos.query(`UPDATE compras_facturas SET proveedor_id = $1 WHERE id = $2`, [ajeno, compraId]);

      const libro = (await http.get(`/reportes/libros?${PERIODO}`)).body as {
        compras: Array<{ numeroDocumento: string; proveedor: string; rutProveedor: string | null }>;
      };

      // La compra sigue en el libro (su IVA crédito es del negocio), sin los datos ajenos.
      expect(libro.compras).toEqual([
        expect.objectContaining({ numeroDocumento: 'F-000124', proveedor: '', rutProveedor: null }),
      ]);
    });
  });

  // ---------------------------------------------------------------------
  // El libro de compras toma el mes chileno (hallazgo F5.2 del ciclo fiscal).
  // ---------------------------------------------------------------------
  describe('el libro de compras de noviembre', () => {
    // Producción corre en UTC: el proceso y la base. Jest no deja cambiar la
    // zona del proceso a mitad de camino, así que se le pide al driver lo que
    // hace en UTC: mandar los instantes escritos con la hora de UTC.
    const pg = jest.requireActual<{ defaults: { parseInputDatesAsUTC: boolean } }>('pg');
    afterEach(() => {
      pg.defaults.parseInputDatesAsUTC = false;
    });

    it('trae la factura del 1 de noviembre y deja fuera la del 1 de diciembre', async () => {
      // La pantalla Para el contador pide noviembre como los dos instantes de
      // Chile: desde la medianoche del 1-11 (03:00 en UTC) hasta el último
      // segundo del 30-11 (02:59 del 1-12 en UTC). La fecha de la factura es
      // un día sin hora, y Postgres cortaba el instante a día tal como venía
      // escrito: en UTC, "hasta" quedaba en el 1-12 y la factura de ese día
      // entraba al libro de noviembre.
      pg.defaults.parseInputDatesAsUTC = true;
      const sesion: Array<{ TimeZone: string }> = await app.get(DataSource).query(`SHOW timezone`);
      // En GitHub Actions la misma zona se llama "Etc/UTC".
      expect(['UTC', 'Etc/UTC']).toContain(sesion[0]?.TimeZone);
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto();
      for (const folio of ['F-0111', 'F-1130', 'F-1201']) {
        const r = await http.post('/facturas-compra').send({
          proveedorId,
          fecha: '2026-11-15T12:00:00.000Z',
          numeroDocumento: folio,
          items: [{ productoId, descripcion: 'Tomates', cantidad: 1, precioUnitario: 1000, tasaIva: '19' }],
        });
        expect(r.status).toBe(201);
      }
      await app.get(DataSource).query(
        `UPDATE compras_facturas
            SET fecha = CASE numero_documento WHEN 'F-0111' THEN DATE '2026-11-01'
                                              WHEN 'F-1130' THEN DATE '2026-11-30'
                                              ELSE DATE '2026-12-01' END`,
      );

      const libro = await http.get(
        '/reportes/libros?desde=2026-11-01T03:00:00.000Z&hasta=2026-12-01T02:59:59.999Z',
      );

      expect(libro.status).toBe(200);
      const folios = ((libro.body as { compras: unknown }).compras as Array<{ numeroDocumento: string; fecha: string }>).map(
        (f) => `${f.numeroDocumento} ${f.fecha}`,
      );
      expect(folios).toEqual(['F-0111 2026-11-01', 'F-1130 2026-11-30']);
    });
  });

  // ---------------------------------------------------------------------
  // Lo que se tira al abrir el cajón (verdulería).
  // ---------------------------------------------------------------------
  describe('descarte al recibir', () => {
    it('entra todo lo que se compró y queda vendible solo lo bueno', async () => {
      // Se pagó el cajón entero: el costo es de 20. Lo que se tiró sale como
      // merma, así el stock dice lo que hay de verdad para vender.
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Tomate' });

      const respuesta = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          {
            productoId,
            descripcion: 'Cajón de tomates',
            cantidad: 20,
            precioUnitario: 500,
            tasaIva: '19',
            descartado: 3,
          },
        ],
      });

      expect(respuesta.status).toBe(201);
      // El costo NO baja por el descarte: esa plata salió igual.
      expect(respuesta.body.total).toBe(10000);
      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 17 });
    });

    it('el descarte queda anotado como MERMA, no como un ajuste sin nombre', async () => {
      // Es lo que hace que a fin de mes se pueda contestar cuánta plata se
      // tiró, en vez de tener un stock que no cuadra y nadie sabe por qué.
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Lechuga' });

      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          {
            productoId,
            descripcion: 'Lechugas',
            cantidad: 12,
            precioUnitario: 400,
            tasaIva: '19',
            descartado: 2,
          },
        ],
      });

      const movimientos = await http.get(`/inventario/movimientos/${productoId}`);
      const merma = movimientos.body.find((m: { motivo: string }) => m.motivo === 'merma');
      expect(merma).toMatchObject({ tipo: 'salida', motivo: 'merma', cantidad: 2 });
    });

    it('sin descarte todo queda vendible, como siempre', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Zanahoria' });

      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          { productoId, descripcion: 'Zanahorias', cantidad: 8, precioUnitario: 300, tasaIva: '19' },
        ],
      });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 8 });
    });

    it('descartar más de lo que llegó no deja el stock negativo', async () => {
      // Es un número mal tipeado, no una pérdida: se acota a lo que hay.
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });
      const productoId = await crearProducto({ nombre: 'Papa' });

      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-07-10T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          {
            productoId,
            descripcion: 'Papas',
            cantidad: 10,
            precioUnitario: 700,
            tasaIva: '19',
            descartado: 50,
          },
        ],
      });

      const stock = await http.get(`/inventario/stock/${productoId}`);
      expect(stock.body).toMatchObject({ cantidad: 0 });
    });
  });

  // ---------------------------------------------------------------------
  // Los cajones que le debo a la feria (verdulería).
  // ---------------------------------------------------------------------
  describe('cajones del proveedor', () => {
    it('lo que dejó menos lo que devolví es lo que le debo', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });

      const respuesta = await http
        .post('/envases-proveedor')
        .send({ proveedorId, recibidos: 12, devueltos: 8 });

      expect(respuesta.status).toBe(201);
      const saldos = await http.get('/envases-proveedor');
      expect(saldos.body[0]).toMatchObject({ proveedor: 'Puesto 34', enPoderMio: 4 });
    });

    it('los viajes se acumulan: un cajón de marzo sigue afuera en agosto', async () => {
      // Es el punto entero: sin acumular, el saldo diría solo lo del último
      // viaje y los cajones perdidos no aparecerían nunca.
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });

      await http.post('/envases-proveedor').send({ proveedorId, recibidos: 10 });
      await http.post('/envases-proveedor').send({ proveedorId, recibidos: 10, devueltos: 6 });

      const saldos = await http.get('/envases-proveedor');
      expect(saldos.body[0]).toMatchObject({ recibidos: 20, devueltos: 6, enPoderMio: 14 });
    });

    it('devolver todo lo deja en cero, no en negativo', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });

      await http.post('/envases-proveedor').send({ proveedorId, recibidos: 5 });
      await http.post('/envases-proveedor').send({ proveedorId, devueltos: 9 });

      const saldos = await http.get('/envases-proveedor');
      expect(saldos.body[0].enPoderMio).toBe(0);
    });

    it('el que más cajones me dejó va primero', async () => {
      const uno = await crearProveedor({ nombre: 'Puesto 12' });
      const dos = await crearProveedor({ nombre: 'Puesto 34' });
      await http.post('/envases-proveedor').send({ proveedorId: uno, recibidos: 3 });
      await http.post('/envases-proveedor').send({ proveedorId: dos, recibidos: 30 });

      const saldos = await http.get('/envases-proveedor');
      expect(saldos.body.map((s: { proveedor: string }) => s.proveedor)).toEqual([
        'Puesto 34',
        'Puesto 12',
      ]);
    });

    it('un movimiento sin cajones en ninguna dirección no se guarda', async () => {
      const proveedorId = await crearProveedor({ nombre: 'Puesto 34' });

      const respuesta = await http
        .post('/envases-proveedor')
        .send({ proveedorId, recibidos: 0, devueltos: 0 });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('MOVIMIENTO_DE_ENVASES_VACIO');
    });
  });

  /**
   * RECIBIR LA FACTURA EN BULTOS.
   *
   * La factura del proveedor viene en cajas y en sacos casi siempre. El stock
   * se lleva en la unidad de venta, así que alguien tiene que hacer la cuenta.
   *
   * El motor de conversión existía desde el módulo "comprar por bulto" y la
   * carga manual de mercadería lo usaba, pero el ingreso por factura nunca le
   * pasaba la marca: la MISMA mercadería entraba distinto según por dónde se
   * cargara. Por la carga manual 50, por la factura 2. Y nada avisaba.
   *
   * Es peor que la línea que no entra: que no entre nada lo terminas notando;
   * que entre el número equivocado no lo notas nunca.
   */
  describe('recibir la factura en bultos', () => {
    /** Un producto que se compra por saco de 25 y se vende por kilo. */
    async function porSaco(unidadesPorBulto = 25): Promise<string> {
      const id = await crearProducto({ nombre: 'Harina', precio: 1200, unidad: 'kg' });
      const presentacion = await http
        .patch(`/productos/${id}/fraccionamiento`)
        .send({ presentacion: `Saco de ${unidadesPorBulto} kg`, unidadesPorBulto });
      expect(presentacion.status).toBe(200);
      return id;
    }

    async function facturar(items: Array<Record<string, unknown>>): Promise<void> {
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor(),
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: `F-${items.length}${Math.round(Number(items[0].cantidad) * 100)}`,
        items,
      });
      expect(respuesta.status).toBe(201);
    }

    const stockDe = async (id: string) =>
      Number((await http.get(`/inventario/stock/${id}`)).body.cantidad);

    it('dos sacos de 25 kg entran como 50 kg, no como 2', async () => {
      const harina = await porSaco(25);

      await facturar([
        {
          productoId: harina,
          descripcion: 'Harina saco 25 kg',
          cantidad: 2,
          precioUnitario: 20000,
          tasaIva: '19',
          enBultos: true,
        },
      ]);

      expect(await stockDe(harina)).toBe(50);
    });

    it('sin la marca entra tal cual: el que carga en unidades no ve ningún cambio', async () => {
      const harina = await porSaco(25);

      await facturar([
        {
          productoId: harina,
          descripcion: 'Harina a granel',
          cantidad: 2,
          precioUnitario: 800,
          tasaIva: '19',
        },
      ]);

      expect(await stockDe(harina)).toBe(2);
    });

    // Un producto sin presentación declarada ignora la marca en vez de fallar:
    // el que carga la factura no tiene por qué saber cuáles están configurados.
    it('un producto sin presentación declarada ignora la marca', async () => {
      const suelto = await crearProducto({ nombre: 'Tomate suelto' });

      await facturar([
        {
          productoId: suelto,
          descripcion: 'Tomates',
          cantidad: 3,
          precioUnitario: 900,
          tasaIva: '19',
          enBultos: true,
        },
      ]);

      expect(await stockDe(suelto)).toBe(3);
    });

    // Lo que se tiró al abrir el cajón va en UNIDADES DE VENTA aunque la
    // cantidad venga en bultos: nadie tira sacos enteros, tira los kilos
    // apelmazados que venían adentro. Antes el tope contra `cantidad` recortaba
    // el descarte a 2 —el número de sacos— y la merma quedaba mintiendo.
    it('lo descartado va en unidades aunque la cantidad venga en bultos', async () => {
      const harina = await porSaco(25);

      await facturar([
        {
          productoId: harina,
          descripcion: 'Harina saco 25 kg',
          cantidad: 2,
          precioUnitario: 20000,
          tasaIva: '19',
          enBultos: true,
          descartado: 3,
        },
      ]);

      // Entran los 50 y salen los 3 como merma: el stock queda en lo vendible.
      expect(await stockDe(harina)).toBe(47);
      const movimientos = await http.get(`/inventario/movimientos/${harina}`);
      const merma = movimientos.body.find((m: { motivo: string }) => m.motivo === 'merma');
      expect(Number(merma.cantidad)).toBe(3);
    });

  });

  /**
   * EL ACUSE DE RECIBO: qué de esta factura entró de verdad al inventario.
   *
   * Cargar la factura y que la mercadería entre son DOS COSAS DISTINTAS, y la
   * segunda pasaba en silencio: si el producto de un renglón no tenía ficha de
   * stock, el ingreso lo anotaba como advertencia en el log del servidor —que
   * nadie lee— y seguía con el renglón siguiente. La factura quedaba cargada,
   * con su total y su deuda al proveedor, y esa mercadería no estaba en ninguna
   * parte. La única forma de enterarse era ir producto por producto a mirar el
   * kardex.
   *
   * La respuesta sale del KARDEX y no de un registro paralelo de recepciones:
   * se pregunta donde la mercadería está o no está. Por eso también contesta
   * bien para las facturas cargadas antes de que esto existiera.
   */
  describe('el acuse de recibo de la factura', () => {
    async function facturarConItems(items: Array<Record<string, unknown>>): Promise<string> {
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor(),
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: `R-${Math.round(Math.abs(items.length * 7919))}${items.length}`,
        items,
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    const item = (productoId: string, overrides: Record<string, unknown> = {}) => ({
      productoId,
      descripcion: 'Mercadería',
      cantidad: 4,
      precioUnitario: 1000,
      tasaIva: '19',
      ...overrides,
    });

    async function acuse(facturaId: string) {
      const respuesta = await http.get(`/facturas-compra/${facturaId}/recepcion`);
      expect(respuesta.status).toBe(200);
      return respuesta.body;
    }

    // Auditoría del 12-11-2026: la nota salía con todo "sin entrar", y
    // reintentarla metía al stock como compra lo que se había devuelto.
    it('la nota de crédito no tiene recepción: ni se da por pendiente ni se reintenta', async () => {
      const proveedorId = await crearProveedor();
      const arroz = await crearProducto({ nombre: 'Arroz' });
      const factura = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-22T00:00:00.000Z',
        numeroDocumento: 'R-NOTA-1',
        items: [item(arroz, { cantidad: 10 })],
      });
      const nota = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-23T00:00:00.000Z',
        numeroDocumento: 'NC-R-1',
        tipoDocumento: 'nota_credito',
        facturaReferenciaId: (factura.body as { id: string }).id,
        devuelveMercaderia: true,
        items: [item(arroz, { cantidad: 2, descripcion: 'Devolución arroz' })],
      });
      const notaId = (nota.body as { id: string }).id;
      const stock = async () => ((await http.get(`/inventario/stock/${arroz}`)).body as { cantidad: number }).cantidad;
      expect(await stock()).toBe(8);

      const ver = await http.get(`/facturas-compra/${notaId}/recepcion`);
      const reintento = await http.post(`/facturas-compra/${notaId}/recepcion/0/reintentar`).send({});

      for (const rechazo of [ver, reintento]) {
        expect(rechazo.status).toBe(409);
        expect((rechazo.body as { code: string }).code).toBe('NOTA_DE_CREDITO_NO_TIENE_RECEPCION');
      }
      expect(await stock()).toBe(8);
    });

    // Revisión del 28-11 (#116): la base no devolvía los renglones en orden, y
    // el índice de cada uno es su referencia en el stock. Además la cantidad se
    // guardaba con dos decimales: 0,125 kg quedaba en 0,13.
    it('los renglones vuelven en el orden de la factura, con tres decimales', async () => {
      const jamon = await crearProducto({ nombre: 'Jamón', unidad: 'kg' });
      const queso = await crearProducto({ nombre: 'Queso', unidad: 'kg' });
      const pan = await crearProducto({ nombre: 'Pan' });
      const facturaId = await facturarConItems([
        item(jamon, { cantidad: 0.125 }),
        item(queso, { cantidad: 2.5 }),
        item(pan, { cantidad: 3 }),
      ]);
      // Reescribir el primer renglón lo deja al final de la tabla: así se ve
      // si el orden sale de la base o de la factura.
      await app
        .get(DataSource)
        .query(`UPDATE compras_facturas_lineas SET descripcion = descripcion WHERE factura_id = $1 AND producto_id = $2`, [
          facturaId,
          jamon,
        ]);

      const recibida = (await acuse(facturaId)) as {
        lineas: Array<{ indice: number; productoId: string; cantidadFacturada: number; cantidadIngresada: number }>;
      };

      expect(recibida.lineas.map((l) => [l.indice, l.productoId, l.cantidadFacturada, l.cantidadIngresada])).toEqual([
        [0, jamon, 0.125, 0.125],
        [1, queso, 2.5, 2.5],
        [2, pan, 3, 3],
      ]);
    });

    it('dice cuántas líneas entraron y cuántas quedaron pendientes', async () => {
      const entra = await crearProducto({ nombre: 'Tomate' });
      // El que arma la cocina no lleva existencias propias: su línea no entra.
      const noEntra = await crearProducto({ nombre: 'Salsa de la casa', sePrepara: true });
      const facturaId = await facturarConItems([item(entra), item(noEntra)]);

      const recibida = await acuse(facturaId);

      expect(recibida.resumen).toEqual({ lineas: 2, entraron: 1, pendientes: 1 });
    });

    it('por cada línea dice qué se facturó y qué entró', async () => {
      const tomate = await crearProducto({ nombre: 'Tomate' });
      const facturaId = await facturarConItems([item(tomate, { cantidad: 7 })]);

      const recibida = await acuse(facturaId);

      expect(recibida.lineas[0]).toMatchObject({
        indice: 0,
        productoId: tomate,
        cantidadFacturada: 7,
        entro: true,
        cantidadIngresada: 7,
        motivo: null,
      });
    });

    // El motivo va en el idioma del comerciante, no en el del sistema. Y este
    // caso no es un error: es la salsa que a veces se prepara y a veces se
    // compra hecha.
    it('la línea que no entró dice por qué, con las palabras del negocio', async () => {
      const salsa = await crearProducto({ nombre: 'Salsa de la casa', sePrepara: true });
      const facturaId = await facturarConItems([item(salsa)]);

      const recibida = await acuse(facturaId);

      expect(recibida.lineas[0]).toMatchObject({ entro: false, cantidadIngresada: null });
      expect(recibida.lineas[0].motivo).toContain('no lleva existencias propias');
      expect(recibida.lineas[0].motivo).toContain('sácale esa marca');
    });

    // El cuadre que hace la palabra "fidedigna": la factura dice 2 sacos y al
    // inventario entraron 50 kg. Las dos cosas son ciertas y hay que ver las
    // dos, porque el documento no puede cambiar de significado.
    it('muestra lo facturado y lo ingresado cuando la línea vino en bultos', async () => {
      const harina = await crearProducto({ nombre: 'Harina', unidad: 'kg' });
      await http
        .patch(`/productos/${harina}/fraccionamiento`)
        .send({ presentacion: 'Saco de 25 kg', unidadesPorBulto: 25 });
      const facturaId = await facturarConItems([
        item(harina, { cantidad: 2, enBultos: true, precioUnitario: 20000 }),
      ]);

      const recibida = await acuse(facturaId);

      expect(recibida.lineas[0]).toMatchObject({
        cantidadFacturada: 2,
        enBultos: true,
        entro: true,
        cantidadIngresada: 50,
      });
    });

    // El motivo por el que una línea no entra casi siempre se arregla en OTRA
    // pantalla, y el evento de la compra ya pasó y no vuelve. Sin reintento
    // habría que anular la factura y rehacerla entera para meter un renglón.
    it('resolver el motivo y reintentar mete la mercadería sin rehacer la factura', async () => {
      const salsa = await crearProducto({ nombre: 'Salsa de la casa', sePrepara: true });
      const facturaId = await facturarConItems([item(salsa, { cantidad: 6 })]);
      expect((await acuse(facturaId)).resumen).toEqual({ lineas: 1, entraron: 0, pendientes: 1 });

      // La compra hecha: le sacan la marca y su ficha se abre sola.
      const corregido = await http.patch(`/productos/${salsa}`).send({ sePrepara: false });
      expect(corregido.status).toBe(200);

      const reintento = await http.post(`/facturas-compra/${facturaId}/recepcion/0/reintentar`);

      expect(reintento.status).toBe(201);
      expect(reintento.body.resumen).toEqual({ lineas: 1, entraron: 1, pendientes: 0 });
      expect(Number((await http.get(`/inventario/stock/${salsa}`)).body.cantidad)).toBe(6);
    });

    it('reintentar dos veces no mete la mercadería dos veces', async () => {
      const salsa = await crearProducto({ nombre: 'Salsa de la casa', sePrepara: true });
      const facturaId = await facturarConItems([item(salsa, { cantidad: 6 })]);
      await http.patch(`/productos/${salsa}`).send({ sePrepara: false });

      await http.post(`/facturas-compra/${facturaId}/recepcion/0/reintentar`);
      await http.post(`/facturas-compra/${facturaId}/recepcion/0/reintentar`);

      expect(Number((await http.get(`/inventario/stock/${salsa}`)).body.cantidad)).toBe(6);
    });

    // Reintentar sin haber arreglado nada no es un error del sistema: el cuadre
    // sigue diciendo lo mismo y la pantalla no revienta.
    it('reintentar sin resolver el motivo deja el cuadre igual', async () => {
      const salsa = await crearProducto({ nombre: 'Salsa de la casa', sePrepara: true });
      const facturaId = await facturarConItems([item(salsa)]);

      const reintento = await http.post(`/facturas-compra/${facturaId}/recepcion/0/reintentar`);

      expect(reintento.status).toBe(201);
      expect(reintento.body.resumen).toEqual({ lineas: 1, entraron: 0, pendientes: 1 });
    });

    it('una factura que no existe responde 404', async () => {
      const respuesta = await http.get(
        '/facturas-compra/00000000-0000-4000-8000-000000000099/recepcion',
      );

      expect(respuesta.status).toBe(404);
    });
  });

  /**
   * EL COSTO SALE DE LA COMPRA.
   *
   * Hasta ahora el costo solo se escribía a mano: alguien lo tipeaba una vez y
   * nadie lo volvía a mirar. El margen de los reportes se calculaba contra ese
   * número, así que era ficción por partida doble — un costo de hace meses
   * contra cantidades que además estaban mal.
   *
   * Ahora cada compra lo recalcula por promedio ponderado: compraste 10 kg a
   * $800 y te quedaban 5 kg que te habían costado $600, el kilo te cuesta $733.
   * Es la única cuenta que refleja lo que de verdad tenés en la bodega.
   */
  describe('el costo se recalcula con cada compra', () => {
    // El interruptor vive en la configuración del negocio, y esta suite trunca
    // esa tabla sin volver a sembrarla. Sin la fila, el PATCH responde 404.
    // (Que el resto del bloque pase igual prueba de paso el fallback del
    // adaptador: sin configuración cargada, la función queda encendida.)
    beforeEach(async () => {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
    });

    const costoDe = async (id: string) =>
      (await http.get('/productos')).body.find((p: { id: string }) => p.id === id)?.costo ?? null;

    async function comprar(
      productoId: string,
      cantidad: number,
      precioUnitario: number,
      extra: Record<string, unknown> = {},
    ): Promise<void> {
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor(),
        fecha: '2026-08-23T00:00:00.000Z',
        numeroDocumento: `C-${cantidad}-${precioUnitario}-${Math.round(Math.random() * 1e6)}`,
        items: [
          { productoId, descripcion: 'Mercadería', cantidad, precioUnitario, tasaIva: '19', ...extra },
        ],
      });
      expect(respuesta.status).toBe(201);
    }

    // Revisión del 28-11 (#115): el historial se guardaba y nadie lo podía ver.
    it('la ficha dice de dónde salió el costo: de cuánto a cuánto y por qué compra', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg', precio: 1490, costo: 800 });
      await http.patch(`/productos/${arroz}/costo`).send({ costo: 900 });
      const proveedorId = await crearProveedor({ nombre: 'Distribuidora Martes' });
      const compra = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-11-24T12:00:00.000Z',
        numeroDocumento: 'F-7788',
        items: [{ productoId: arroz, descripcion: 'Arroz', cantidad: 10, precioUnitario: 1000, tasaIva: '19' }],
      });
      expect(compra.status).toBe(201);

      const respuesta = await http.get(`/productos/${arroz}/costos`);

      expect(respuesta.status).toBe(200);
      const cambios = respuesta.body as Array<{ antes: number | null; despues: number; origen: string; compra: unknown }>;
      expect(cambios.map((c) => [c.antes, c.despues, c.origen])).toEqual([
        [900, 1000, 'compra'],
        [800, 900, 'manual'],
      ]);
      expect(cambios[0].compra).toEqual({
        id: (compra.body as { id: string }).id,
        numero: 'F-7788',
        tipoDocumento: 'factura',
        fecha: '2026-11-24',
        proveedor: 'Distribuidora Martes',
      });
      expect(cambios[1].compra).toBeNull();
    });

    it('la primera compra fija el costo del producto que no tenía', async () => {
      // Sin costo previo no hay con qué promediar, y tratarlo como cero
      // subvaluaría el inventario para siempre.
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      expect(await costoDe(arroz)).toBeNull();

      await comprar(arroz, 10, 800);

      expect(await costoDe(arroz)).toBe(800);
    });

    // Auditoría del 19-10: la factura de $50.000 en vez de $5.000, anulada,
    // dejaba el costo inflado para siempre.
    it('anular la compra equivocada devuelve el costo a lo de antes', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 10, 5000);
      expect(await costoDe(arroz)).toBe(5000);
      const equivocada = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor(),
        fecha: '2026-08-24T00:00:00.000Z',
        numeroDocumento: 'C-EQUIVOCADA',
        items: [{ productoId: arroz, descripcion: 'Arroz', cantidad: 10, precioUnitario: 50000, tasaIva: '19' }],
      });
      expect(equivocada.status).toBe(201);
      expect(await costoDe(arroz)).toBe(27500);

      const anulada = await http.patch(`/facturas-compra/${(equivocada.body as { id: string }).id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(anulada.status).toBe(200);
      expect(await costoDe(arroz)).toBe(5000);
    });

    it('si después entró otra compra, anular no adivina el costo', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 10, 5000);
      const equivocada = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor(),
        fecha: '2026-08-24T00:00:00.000Z',
        numeroDocumento: 'C-EQUIVOCADA-2',
        items: [{ productoId: arroz, descripcion: 'Arroz', cantidad: 10, precioUnitario: 50000, tasaIva: '19' }],
      });
      await comprar(arroz, 20, 6000);
      const antes: unknown = await costoDe(arroz);

      await http.patch(`/facturas-compra/${(equivocada.body as { id: string }).id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(await costoDe(arroz)).toBe(antes);
    });

    it('la segunda compra promedia contra lo que quedaba', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 5, 600);
      expect(await costoDe(arroz)).toBe(600);

      await comprar(arroz, 10, 800);

      // (5 * 600 + 10 * 800) / 15 = 733,33 → 733
      expect(await costoDe(arroz)).toBe(733);
    });

    // LA TRAMPA DEL BULTO. El precio de la factura es POR SACO, y al stock
    // entran kilos. Multiplicar por la cantidad convertida daría $20.000 el
    // kilo: veinticinco veces el costo real, y en silencio.
    // EL PISCO ANOTADO A MANO (ILA, fase 1). El producto sabe qué impuesto a
    // las bebidas paga, la pantalla manda ese código en el renglón y el
    // servidor lo suma al costo, igual que la factura que entra desde el XML.
    type IlaPorCodigo = Array<{ codigo: string; tasa: number; monto: number }>;
    const ilaDe = async (id: string): Promise<string | null> => {
      const lista = (await http.get('/productos')).body as Array<{ id: string; codigoIla: string | null }>;
      return lista.find((p) => p.id === id)?.codigoIla ?? null;
    };

    it('el pisco de $10.000 neto anotado a mano queda con costo $13.150', async () => {
      const pisco = await crearProducto({ nombre: 'Pisco 35°', precio: 18990, codigoIla: '24' });
      expect(await ilaDe(pisco)).toBe('24');

      await comprar(pisco, 1, 10000, { codigoIla: '24' });

      expect(await costoDe(pisco)).toBe(13150);
    });

    it('la compra con impuesto a las bebidas lo cobra aparte y lo detalla por código en el libro', async () => {
      const pisco = await crearProducto({ nombre: 'Pisco 35°', precio: 18990, codigoIla: '24' });
      const proveedorId = await crearProveedor();
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-23T00:00:00.000Z',
        numeroDocumento: 'F-ILA-1',
        items: [
          { productoId: pisco, descripcion: 'PISCO 35', cantidad: 3, precioUnitario: 3333, tasaIva: '19', codigoIla: '24' },
        ],
        // El sistema calcularía $3.150 (9.999 × 31,5 %); se corrige a lo que
        // dice el papel para probar que gana el papel.
        correccionesIla: [{ codigo: '24', monto: 3151 }],
      });
      expect(respuesta.status).toBe(201);
      // El IVA sale del neto solo: 9.999 × 19 % = 1.900, nunca sobre el impuesto.
      expect(respuesta.body).toMatchObject({ neto: 9999, iva: 1900, otrosImpuestos: 3151, total: 15050 });

      const detalle: IlaPorCodigo = [{ codigo: '24', tasa: 31.5, monto: 3151 }];
      const lista = (await http.get(`/facturas-compra?proveedorId=${proveedorId}`)).body as unknown[];
      expect(lista[0]).toMatchObject({ otrosImpuestos: 3151, ilaPorCodigo: detalle });

      const libro = (await http.get('/reportes/libros?desde=2026-08-01T00:00:00&hasta=2026-08-31T23:59:59'))
        .body as { compras: Array<{ numeroDocumento: string }> };
      const fila = libro.compras.find((f) => f.numeroDocumento === 'F-ILA-1');
      expect(fila).toMatchObject({ otrosImpuestos: 3151, ilaPorCodigo: detalle });
    });

    it('la ficha cambia y saca el impuesto a las bebidas', async () => {
      const vino = await crearProducto({ nombre: 'Vino', codigoIla: '24' });
      expect((await http.patch(`/productos/${vino}`).send({ codigoIla: '25' })).status).toBe(200);
      expect(await ilaDe(vino)).toBe('25');
      expect((await http.patch(`/productos/${vino}`).send({ codigoIla: null })).status).toBe(200);
      expect(await ilaDe(vino)).toBeNull();
      expect((await http.patch(`/productos/${vino}`).send({ codigoIla: '19' })).status).toBe(400);
    });

    it('con la línea en bultos el costo queda por unidad de venta, no por bulto', async () => {
      const harina = await crearProducto({ nombre: 'Harina', unidad: 'kg' });
      await http
        .patch(`/productos/${harina}/fraccionamiento`)
        .send({ presentacion: 'Saco de 25 kg', unidadesPorBulto: 25 });

      // Dos sacos de 25 kg a $20.000 el saco: $40.000 por 50 kg.
      await comprar(harina, 2, 20000, { enBultos: true });

      expect(await costoDe(harina)).toBe(800);
    });

    it('el precio va NETO: el IVA de compra es crédito fiscal, no costo', async () => {
      // Si el IVA entrara al costo, este producto costaría 952 en vez de 800 y
      // el margen de todo lo que lo lleve saldría un 19% peor de lo que es.
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });

      await comprar(arroz, 10, 800);

      expect(await costoDe(arroz)).toBe(800);
    });

    // No quedaba nada de lo anterior, así que lo anterior no pesa. El saldo
    // negativo se comporta igual y está probado en el unitario del agregado,
    // que es donde vive la cuenta: por HTTP no se puede dejar el stock bajo
    // cero a propósito.
    it('con el saldo en cero no pondera: toma el costo de esta compra', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 10, 600);
      const vaciado = await http
        .post(`/inventario/stock/${arroz}/salida`)
        .send({ cantidad: 10, motivo: 'merma' });
      expect(vaciado.status).toBe(201);

      await comprar(arroz, 10, 900);

      expect(await costoDe(arroz)).toBe(900);
    });

    // Lo que se tiró se pagó igual, así que entra en el divisor: sacarlo haría
    // que lo perdido encareciera lo que quedó.
    it('lo descartado se pagó igual y por eso entra en la cuenta', async () => {
      const tomate = await crearProducto({ nombre: 'Tomate', unidad: 'kg' });

      await comprar(tomate, 10, 500, { descartado: 2 });

      expect(await costoDe(tomate)).toBe(500);
    });

    it('la producción y la carga manual NO tocan el costo', async () => {
      // No mandan precio, así que no ponderan. Sin esa regla haría falta una
      // lista de excepciones que alguien se olvidaría de actualizar.
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 10, 800);

      await http.post(`/inventario/stock/${arroz}/entrada`).send({ cantidad: 50, motivo: 'compra' });

      expect(await costoDe(arroz)).toBe(800);
    });

    // Hay negocios que administran el costo a mano: le suman el flete, o lo
    // dejan fijo por temporada. Para esos, una compra que les pisa el número es
    // un estorbo y no una ayuda.
    it('apagado, la compra no le toca el costo a nadie', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 10, 600);
      expect(await costoDe(arroz)).toBe(600);

      const apagado = await http.patch('/configuracion/costo-automatico').send({ activo: false });
      expect(apagado.status).toBe(200);

      await comprar(arroz, 10, 900);

      expect(await costoDe(arroz)).toBe(600);
    });

    it('nace encendido: el costo que no se actualiza nunca es el problema que esto arregla', async () => {
      const configuracion = await http.get('/configuracion');

      expect(configuracion.body.elCostoLoActualizaLaCompra).toBe(true);
    });

    // Un número que se mueve solo y no deja rastro es lo que hace que el dueño
    // deje de creerle al sistema: abre la ficha, ve un costo distinto al que
    // cargó, y no sabe si se equivocó él, si lo cambió un compañero o si fue la
    // factura del martes.
    it('cada cambio de costo queda anotado, con de dónde salió', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });
      await comprar(arroz, 10, 800);

      const historial = await app
        .get(DataSource)
        .query(
          `SELECT costo_anterior, costo_nuevo, origen FROM catalogo_historial_costos
             WHERE producto_id = $1 ORDER BY fecha`,
          [arroz],
        );

      expect(historial).toHaveLength(1);
      expect(historial[0]).toMatchObject({ costo_anterior: null, costo_nuevo: 800, origen: 'compra' });
    });

    it('el costo que se escribe a mano queda anotado como manual', async () => {
      const arroz = await crearProducto({ nombre: 'Arroz', unidad: 'kg' });

      const puesto = await http.patch(`/productos/${arroz}/costo`).send({ costo: 700 });
      expect(puesto.status).toBe(200);

      const historial = await app
        .get(DataSource)
        .query(`SELECT origen FROM catalogo_historial_costos WHERE producto_id = $1`, [arroz]);
      expect(historial).toEqual([{ origen: 'manual' }]);
    });

    // El reintento del acuse es el SEGUNDO camino por el que entra mercadería
    // de una compra. Sin el precio, subía el stock y dejaba el costo quieto.
    it('la línea que entra por reintento también mueve el costo', async () => {
      const salsa = await crearProducto({ nombre: 'Salsa', sePrepara: true, unidad: 'kg' });
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId: await crearProveedor(),
        fecha: '2026-08-23T00:00:00.000Z',
        numeroDocumento: 'C-REINTENTO-1',
        items: [
          { productoId: salsa, descripcion: 'Salsa comprada hecha', cantidad: 4, precioUnitario: 1500, tasaIva: '19' },
        ],
      });
      expect(respuesta.status).toBe(201);
      expect(await costoDe(salsa)).toBeNull();

      await http.patch(`/productos/${salsa}`).send({ sePrepara: false });
      await http.post(`/facturas-compra/${respuesta.body.id}/recepcion/0/reintentar`);

      expect(await costoDe(salsa)).toBe(1500);
    });
  });

  /**
   * LA MEMORIA DEL EMPAREJAMIENTO.
   *
   * El proveedor factura "QUESO GAUDA LAMINADO X 1KG" y en el catálogo el
   * producto se llama "Queso". Emparejarlos se rehacía en CADA factura: veinte
   * renglones, veinte búsquedas en un catálogo de ochocientos productos, todas
   * las semanas. Ahí es donde se abandona el sistema y se vuelve al cuaderno.
   *
   * Se aprende de lo que la persona YA hizo, sin pedirle nada extra: acaba de
   * emparejar esos renglones a mano para poder cargar la factura.
   */
  describe('el sistema aprende cómo factura cada proveedor', () => {
    async function facturarPara(
      proveedorId: string,
      productoId: string,
      descripcion: string,
    ): Promise<void> {
      const respuesta = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-23T00:00:00.000Z',
        numeroDocumento: `E-${Math.round(Math.random() * 1e9)}`,
        items: [{ productoId, descripcion, cantidad: 1, precioUnitario: 1000, tasaIva: '19' }],
      });
      expect(respuesta.status).toBe(201);
    }

    const aprendido = async (proveedorId: string) => {
      const respuesta = await http.get(`/facturas-compra/emparejamientos/${proveedorId}`);
      expect(respuesta.status).toBe(200);
      return respuesta.body as Array<{ textoNormalizado: string; productoId: string; enBultos: boolean | null }>;
    };

    it('registrar una factura enseña cómo llama ese proveedor a ese producto', async () => {
      const proveedorId = await crearProveedor();
      const queso = await crearProducto({ nombre: 'Queso' });

      await facturarPara(proveedorId, queso, 'QUESO GAUDA LAMINADO X 1KG');

      // También recuerda si venía en bultos, para proponerlo igual la próxima vez.
      expect(await aprendido(proveedorId)).toEqual([
        { textoNormalizado: 'QUESO GAUDA LAMINADO X 1KG', productoId: queso, enBultos: false },
      ]);
    });

    // El mismo artículo llega escrito distinto según quién tipeó la factura.
    // Sin emparejar mayúsculas ni colapsar los espacios de más, no se
    // reconocería nunca.
    it('reconoce el mismo texto escrito distinto', async () => {
      const proveedorId = await crearProveedor();
      const queso = await crearProducto({ nombre: 'Queso' });

      await facturarPara(proveedorId, queso, '  queso gauda   1kg ');

      expect((await aprendido(proveedorId))[0].textoNormalizado).toBe('QUESO GAUDA 1KG');
    });

    // El comerciante cambió de opinión, o el producto se desdobló: la última vez
    // que lo emparejó a mano es la que vale. Y sobre todo, la carga de la
    // factura NO puede romperse por querer recordar algo.
    it('la segunda vez pisa la elección anterior, no revienta', async () => {
      const proveedorId = await crearProveedor();
      const viejo = await crearProducto({ nombre: 'Queso gauda' });
      const nuevo = await crearProducto({ nombre: 'Queso gauda laminado' });
      await facturarPara(proveedorId, viejo, 'QUESO GAUDA 1KG');

      await facturarPara(proveedorId, nuevo, 'QUESO GAUDA 1KG');

      const memoria = await aprendido(proveedorId);
      expect(memoria).toHaveLength(1);
      expect(memoria[0].productoId).toBe(nuevo);
    });

    // Dos proveedores llaman distinto a la misma mercadería, y peor: el mismo
    // texto puede significar cosas distintas en dos listas de precios.
    it('lo aprendido de un proveedor no se le aplica a otro', async () => {
      const uno = await crearProveedor({ nombre: 'Lácteos del Sur' });
      const otro = await crearProveedor({ nombre: 'Distribuidora Norte' });
      const queso = await crearProducto({ nombre: 'Queso' });
      await facturarPara(uno, queso, 'QUESO GAUDA 1KG');

      expect(await aprendido(otro)).toEqual([]);
    });

    // El genérico que pone la pantalla cuando nadie escribió nada enseñaría MAL:
    // emparejaría cualquier renglón sin texto con el último producto que se
    // haya cargado como "Mercadería".
    it('el renglón sin texto propio no enseña nada', async () => {
      const proveedorId = await crearProveedor();
      const queso = await crearProducto({ nombre: 'Queso' });

      await facturarPara(proveedorId, queso, 'Mercadería');

      expect(await aprendido(proveedorId)).toEqual([]);
    });

    it('un texto más largo que la columna se rechaza en la validación, no en la base', async () => {
      const proveedorId = await crearProveedor();
      const queso = await crearProducto({ nombre: 'Queso' });

      const respuesta = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-08-23T00:00:00.000Z',
        numeroDocumento: 'E-LARGO',
        items: [
          { productoId: queso, descripcion: 'Q'.repeat(300), cantidad: 1, precioUnitario: 1000, tasaIva: '19' },
        ],
      });

      expect(respuesta.status).toBe(400);
    });
  });

  /**
   * CARGAR ALGO REPETIDO NO ES UN ERROR DEL SISTEMA.
   *
   * El mismo RUT de proveedor, la misma factura dos veces o la factura anulada
   * que se vuelve a cargar con su número real respondían 500, y la pantalla
   * decía "El sistema tuvo un problema" por algo que la persona entiende y
   * arregla sola si le dicen qué pasó. Y el proveedor quitado no tenía vuelta:
   * no aparecía en la lista ni se podía crear de nuevo.
   */
  describe('lo repetido se dice en palabras, no como error del sistema', () => {
    const factura = (proveedorId: string, productoId: string, numeroDocumento: string) => ({
      proveedorId,
      fecha: '2026-09-15T00:00:00.000Z',
      numeroDocumento,
      items: [{ productoId, descripcion: 'Pan amasado', cantidad: 10, precioUnitario: 1500, tasaIva: '19' }],
    });

    /**
     * EL CUERPO DE LA RESPUESTA, DICHO EN TIPOS.
     *
     * `supertest` entrega `body` como `any`, así que leerlo propiedad por
     * propiedad no comprueba nada y encima llena el lint de avisos. Estos tres
     * lo nombran una vez: lo que importa acá es que el rechazo traiga `code` y
     * `message`, no la forma entera del recurso.
     */
    const rechazo = (r: { body: unknown }) => r.body as { code: string; message: string };
    const creada = (r: { body: unknown }) => r.body as { id: string };
    const facturas = (r: { body: unknown }) => r.body as { estado: string }[];

    it('crear un proveedor con un RUT que ya está en la lista responde 409 y dice de quién es', async () => {
      await crearProveedor({ nombre: 'Panadería La Espiga', rut: '76.123.456-0' });

      const respuesta = await http.post('/proveedores').send({ nombre: 'La Espiga', rut: '76123456-0' });

      expect(respuesta.status).toBe(409);
      expect(rechazo(respuesta).code).toBe('RUT_PROVEEDOR_DUPLICADO');
      expect(rechazo(respuesta).message).toBe(
        'El RUT 76.123.456-0 ya lo tiene "Panadería La Espiga". Búscalo en la lista de proveedores.',
      );
    });

    it('crear con el RUT de un proveedor quitado responde 409 y dice que se puede volver a poner', async () => {
      const id = await crearProveedor({ nombre: 'Cecinas del Sur', rut: '76.123.456-0' });
      await http.patch(`/proveedores/${id}/desactivar`);

      const respuesta = await http.post('/proveedores').send({ nombre: 'Cecinas Sur', rut: '76.123.456-0' });

      expect(respuesta.status).toBe(409);
      expect(rechazo(respuesta).code).toBe('RUT_DE_PROVEEDOR_QUITADO');
      expect(rechazo(respuesta).message).toMatch(/"Cecinas del Sur", que quitaste de la lista/);
    });

    it('ponerle a un proveedor el RUT de otro responde 409, no 500', async () => {
      await crearProveedor({ nombre: 'Cecinas del Sur', rut: '76.123.456-0' });
      const otro = await crearProveedor({ nombre: 'Otro' });

      const respuesta = await http.patch(`/proveedores/${otro}`).send({ nombre: 'Otro', rut: '76.123.456-0' });

      expect(respuesta.status).toBe(409);
      expect(rechazo(respuesta).code).toBe('RUT_PROVEEDOR_DUPLICADO');
    });

    it('el proveedor quitado se vuelve a poner en la lista, con sus facturas', async () => {
      const id = await crearProveedor({ nombre: 'Cecinas del Sur', rut: '76.123.456-0' });
      const productoId = await crearProducto({ nombre: 'Jamón' });
      await http.post('/facturas-compra').send(factura(id, productoId, '881'));
      await http.patch(`/proveedores/${id}/desactivar`);
      expect((await http.get('/proveedores')).body).toEqual([]);

      const respuesta = await http.patch(`/proveedores/${id}/activar`);

      expect(respuesta.status).toBe(200);
      expect((await http.get('/proveedores')).body).toEqual([
        expect.objectContaining({ id, nombre: 'Cecinas del Sur', activo: true }),
      ]);
      const suyas = await http.get('/facturas-compra').query({ proveedorId: id });
      expect(suyas.body).toEqual([expect.objectContaining({ numeroDocumento: '881' })]);
    });

    it('reactivar uno que ya está en la lista responde 409 con palabras', async () => {
      const id = await crearProveedor();

      const respuesta = await http.patch(`/proveedores/${id}/activar`);

      expect(respuesta.status).toBe(409);
      expect(rechazo(respuesta).code).toBe('PROVEEDOR_YA_ACTIVO');
    });

    it('la lista con los quitados trae el nombre del quitado: sus facturas pendientes siguen diciendo de quién son', async () => {
      await crearProveedor({ nombre: 'En la lista' });
      const quitado = await crearProveedor({ nombre: 'Cecinas del Sur' });
      await http.patch(`/proveedores/${quitado}/desactivar`);

      const siempre = await http.get('/proveedores');
      const conQuitados = await http.get('/proveedores').query({ incluirQuitados: 'true' });

      expect(siempre.body).toHaveLength(1);
      expect(conQuitados.status).toBe(200);
      expect(conQuitados.body).toHaveLength(2);
      expect(conQuitados.body).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: quitado, nombre: 'Cecinas del Sur', activo: false })]),
      );
    });

    it('cargar la misma factura dos veces responde 409 en español y la mercadería entra una sola vez', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto({ nombre: 'Pan amasado' });
      expect((await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'))).status).toBe(201);

      const segunda = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));

      expect(segunda.status).toBe(409);
      expect(rechazo(segunda).code).toBe('FACTURA_COMPRA_REPETIDA');
      expect(rechazo(segunda).message).toMatch(/^La factura N° 4512 de ese proveedor ya está cargada/);
      expect((await http.get(`/inventario/stock/${productoId}`)).body).toMatchObject({ cantidad: 10 });
      expect((await http.get('/facturas-compra')).body).toHaveLength(1);
    });

    it('la factura anulada se vuelve a cargar con su número real', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto({ nombre: 'Pan amasado' });
      const mal = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));
      expect((await http.patch(`/facturas-compra/${creada(mal).id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);

      const bien = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));

      expect(bien.status).toBe(201);
      const suyas = await http.get('/facturas-compra').query({ proveedorId });
      expect(facturas(suyas).map((f) => f.estado).sort()).toEqual(['anulada', 'pendiente']);
      expect(bien.body).toMatchObject({ neto: 15000, total: 17850 });
    });

    it('con la anulada ya recargada, una tercera carga del mismo número vuelve a chocar', async () => {
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto({ nombre: 'Pan amasado' });
      const mal = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));
      await http.patch(`/facturas-compra/${creada(mal).id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });
      await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));

      const tercera = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));

      expect(tercera.status).toBe(409);
      expect(rechazo(tercera).code).toBe('FACTURA_COMPRA_REPETIDA');
    });

    it('una boleta y una factura del mismo proveedor con el mismo número entran las dos', async () => {
      // Cada papel lleva su propia numeración. El índice viejo no miraba el
      // tipo y dejaba afuera la segunda con "La factura N° 100 ya está cargada".
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto({ nombre: 'Pan amasado' });
      const laFactura = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '100'));
      expect(laFactura.status).toBe(201);

      const laBoleta = await http
        .post('/facturas-compra')
        .send({ ...factura(proveedorId, productoId, '100'), tipoDocumento: 'boleta' });

      expect(laBoleta.status).toBe(201);
      const otraBoleta = await http
        .post('/facturas-compra')
        .send({ ...factura(proveedorId, productoId, '100'), tipoDocumento: 'boleta' });
      expect(otraBoleta.status).toBe(409);
      expect(rechazo(otraBoleta).message).toMatch(/^La boleta N° 100 de ese proveedor ya está cargada/);
    });

    it('una factura vieja que el sistema ya no sabe leer no revienta la carga nueva', async () => {
      // Para saber si el número está tomado basta con preguntar si existe.
      // Antes se armaba la factura vieja entera, y un dato viejo que el dominio
      // no reconoce convertía la carga nueva en un error ajeno.
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto({ nombre: 'Pan amasado' });
      const vieja = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));
      await app
        .get(DataSource)
        .query(`UPDATE compras_facturas_lineas SET tasa_iva = '10' WHERE factura_id = $1`, [creada(vieja).id]);

      const nueva = await http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'));

      expect(nueva.status).toBe(409);
      expect(rechazo(nueva).code).toBe('FACTURA_COMPRA_REPETIDA');
    });

    it('corregir un proveedor con el RUT de uno quitado responde 409 y dice cómo guardarlo', async () => {
      // El proveedor parche sin RUT que se creó cuando el RUT no se podía
      // reusar. Corregirlo no es crearlo: el mensaje no lo manda a crear nada.
      const quitado = await crearProveedor({ nombre: 'Cecinas del Sur', rut: '76.123.456-0' });
      await http.patch(`/proveedores/${quitado}/desactivar`);
      const parche = await crearProveedor({ nombre: 'Cecinas Sur' });

      const respuesta = await http.patch(`/proveedores/${parche}`).send({ nombre: 'Cecinas Sur', rut: '76.123.456-0' });

      expect(respuesta.status).toBe(409);
      expect(rechazo(respuesta).code).toBe('RUT_DE_PROVEEDOR_QUITADO');
      expect(rechazo(respuesta).message).toMatch(/Para guardar este, deja el RUT vacío\.$/);
    });

    it('dos personas cargando la misma factura a la vez: una entra y la otra lee 409, nunca 500', async () => {
      // Las dos preguntan antes y las dos ven el camino libre: ahí decide el
      // índice de la base, y el filtro tiene que contarlo igual de claro.
      const proveedorId = await crearProveedor();
      const productoId = await crearProducto({ nombre: 'Pan amasado' });

      const respuestas = await Promise.all(
        [1, 2, 3].map(() => http.post('/facturas-compra').send(factura(proveedorId, productoId, '4512'))),
      );

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      for (const r of respuestas.filter((x) => x.status === 409)) {
        expect(rechazo(r).code).toBe('FACTURA_COMPRA_REPETIDA');
      }
    });

    it('dos personas creando el mismo proveedor a la vez: una entra y la otra lee 409, nunca 500', async () => {
      const respuestas = await Promise.all(
        [1, 2, 3].map(() => http.post('/proveedores').send({ nombre: 'Cecinas del Sur', rut: '76.123.456-0' })),
      );

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      for (const r of respuestas.filter((x) => x.status === 409)) {
        expect(rechazo(r).code).toBe('RUT_PROVEEDOR_DUPLICADO');
      }
    });
  });
});
