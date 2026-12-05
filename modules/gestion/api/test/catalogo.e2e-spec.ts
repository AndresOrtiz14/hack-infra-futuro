/**
 * Suite de integración HTTP del módulo `catalogo` (soporte): ciclo de vida de
 * `Producto` (POST /productos, GET /productos, PATCH precio/costo,
 * activar/desactivar, renombrar) y de `PrecioCliente` (PUT/GET/DELETE
 * `/precios-cliente`). Ver `src/modules/soporte/catalogo/infrastructure/http/`
 * para los controllers y DTOs exactos que ejercitan estos tests.
 */
import { INestApplication } from '@nestjs/common';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { Producto } from '@modules/catalogo/domain/entities/producto.entity';
import { CodigoProducto } from '@modules/catalogo/domain/value-objects/codigo-producto.vo';

describe('Catálogo (productos y precios por cliente) — E2E HTTP', () => {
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

  /** Crea un producto vía la API y devuelve su id: precondición para el resto de los tests. */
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

  describe('POST /productos', () => {
    // POST /productos — crea un producto válido y devuelve su id.
    it('crea un producto y devuelve el id', async () => {
      const respuesta = await http.post('/productos').send({
        nombre: 'Cerveza Cristal 1L',
        precio: 2490,
        tasaIva: '19',
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });
    });

    // POST /productos — stockMinimo decimal (0.5, producto a granel/kg) se acepta: la
    // columna es numeric y el dominio solo exige un número finito >= 0, sin exigir entero.
    it('acepta un stockMinimo decimal (0.5)', async () => {
      const respuesta = await http.post('/productos').send({
        nombre: 'Tomate',
        precio: 1200,
        tasaIva: '19',
        stockMinimo: 0.5,
      });

      expect(respuesta.status).toBe(201);
    });

    // POST /productos — precio como string (en vez de number) es rechazado por el
    // ValidationPipe global (whitelist+transform, @IsInt en CrearProductoDto.precio).
    it('rechaza un precio en formato string con 400', async () => {
      const respuesta = await http.post('/productos').send({
        nombre: 'Cerveza Cristal 1L',
        precio: '2490',
        tasaIva: '19',
      });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('GET /productos', () => {
    // GET /productos — lista solo los productos activos del tenant, con el shape del DTO.
    it('lista los productos creados', async () => {
      await crearProducto({ nombre: 'Cerveza Cristal 1L', precio: 2490 });
      await crearProducto({ nombre: 'Fanta 1.5L', precio: 1990, codigo: 'FANTA15' });

      const respuesta = await http.get('/productos');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(2);
      expect(respuesta.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ nombre: 'Cerveza Cristal 1L', precio: 2490, activo: true, codigo: null }),
          expect.objectContaining({ nombre: 'Fanta 1.5L', precio: 1990, activo: true, codigo: 'FANTA15' }),
        ]),
      );
    });
  });

  describe('PATCH /productos/:id/precio', () => {
    // PATCH /productos/:id/precio — actualiza el precio base (RN-08); el listado refleja el cambio.
    it('actualiza el precio base de un producto', async () => {
      const id = await crearProducto({ precio: 2490 });

      const respuesta = await http.patch(`/productos/${id}/precio`).send({ precio: 2990 });
      expect(respuesta.status).toBe(200);

      const listado = await http.get('/productos');
      expect(listado.body[0]).toMatchObject({ id, precio: 2990 });
    });

    // Auditoría del 03-11-2026: el precio pegado al viejo ($22.900 → $229.002.290)
    // se guardaba con Enter. Ahora contesta 409 con los dos números, y se
    // guarda solo si viene confirmado.
    it('un precio de más de 3 veces el de antes pide confirmarlo', async () => {
      const id = await crearProducto({ precio: 22900 });

      const sinConfirmar = await http.patch(`/productos/${id}/precio`).send({ precio: 229002290 });
      expect(sinConfirmar.status).toBe(409);
      expect(sinConfirmar.body).toMatchObject({
        code: 'PRECIO_FUERA_DE_RANGO',
        precioNuevo: 229002290,
        precioAnterior: 22900,
        motivo: 'mucho-mas-que-antes',
      });
      expect((await http.get('/productos')).body[0]).toMatchObject({ id, precio: 22900 });

      const confirmado = await http
        .patch(`/productos/${id}/precio`)
        .send({ precio: 229002290, confirmarPrecio: true });
      expect(confirmado.status).toBe(200);
      expect((await http.get('/productos')).body[0]).toMatchObject({ id, precio: 229002290 });
    });

    // PATCH /productos/:id/precio — id inexistente responde 404 (ProductoNoEncontradoException).
    it('responde 404 si el producto no existe', async () => {
      const respuesta = await http.patch('/productos/00000000-0000-4000-8000-000000000099/precio').send({ precio: 2990 });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('PATCH /productos/:id/costo', () => {
    // PATCH /productos/:id/costo — define el costo del producto (RN-05).
    it('actualiza el costo de un producto', async () => {
      const id = await crearProducto();

      const respuesta = await http.patch(`/productos/${id}/costo`).send({ costo: 1200 });

      expect(respuesta.status).toBe(200);
    });

    // PATCH /productos/:id/costo — sin body deja el costo sin definir (null), no lo rechaza.
    it('sin body deja el costo sin definir', async () => {
      const id = await crearProducto({ costo: 1200 });

      const respuesta = await http.patch(`/productos/${id}/costo`).send({});

      expect(respuesta.status).toBe(200);
    });
  });

  describe('activar/desactivar', () => {
    // POST /productos/:id/desactivar — oculta el producto sin borrar su historial (RN-09/RN-10).
    it('desactiva un producto y luego lo activa de nuevo', async () => {
      const id = await crearProducto();

      const desactivado = await http.post(`/productos/${id}/desactivar`);
      expect(desactivado.status).toBe(201);

      const listadoTrasDesactivar = await http.get('/productos');
      expect(listadoTrasDesactivar.body).toHaveLength(0); // GET /productos solo lista activos

      // POST /productos/:id/activar — vuelve a ofrecer el producto en el catálogo (RN-09).
      const activado = await http.post(`/productos/${id}/activar`);
      expect(activado.status).toBe(201);

      const listadoTrasActivar = await http.get('/productos');
      expect(listadoTrasActivar.body).toHaveLength(1);
    });
  });

  describe('PATCH /productos/:id/nombre', () => {
    // PATCH /productos/:id/nombre — renombra un producto (RN-01: el nombre nunca queda vacío).
    it('renombra un producto', async () => {
      const id = await crearProducto({ nombre: 'Cerveza Cristal 1L' });

      const respuesta = await http.patch(`/productos/${id}/nombre`).send({ nuevoNombre: 'Cerveza Cristal 1L retornable' });
      expect(respuesta.status).toBe(200);

      const listado = await http.get('/productos');
      expect(listado.body[0].nombre).toBe('Cerveza Cristal 1L retornable');
    });

    // PATCH /productos/:id/nombre — nombre vacío es rechazado por el ValidationPipe (MinLength(1)).
    it('rechaza un nombre vacío con 400', async () => {
      const id = await crearProducto();

      const respuesta = await http.patch(`/productos/${id}/nombre`).send({ nuevoNombre: '' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('PATCH /productos/:id — corregir la ficha completa', () => {
    // El caso de todos los días: el producto se cargó mal y hay que arreglarlo
    // sin perder su historial de ventas ni su stock.
    it('corrige código, unidad, IVA y stock mínimo en una sola llamada', async () => {
      const id = await crearProducto({ codigo: 'VIEJO', unidad: 'un', stockMinimo: 3 });

      const respuesta = await http.patch(`/productos/${id}`).send({
        codigo: '7801234567890',
        unidad: 'kg',
        tasaIva: '0',
        stockMinimo: 12,
        nombre: 'Tomate a granel',
        precio: 1890,
      });

      expect(respuesta.status).toBe(200);
      const lista = await http.get('/productos');
      expect(lista.body.find((p: { id: string }) => p.id === id)).toMatchObject({
        nombre: 'Tomate a granel',
        codigo: '7801234567890',
        unidad: 'kg',
        tasaIva: '0',
        stockMinimo: 12,
        precio: 1890,
      });
    });

    // Reenviar la ficha entera desde el formulario incluye el propio código.
    it('reenviar el mismo código no choca contra sí mismo', async () => {
      const id = await crearProducto({ codigo: 'CRISTAL1L' });

      const respuesta = await http.patch(`/productos/${id}`).send({ codigo: 'CRISTAL1L', precio: 2990 });

      expect(respuesta.status).toBe(200);
    });

    it('null le saca el código al producto', async () => {
      const id = await crearProducto({ codigo: 'MALCARGADO' });

      await http.patch(`/productos/${id}`).send({ codigo: null });

      const lista = await http.get('/productos');
      expect(lista.body.find((p: { id: string }) => p.id === id).codigo).toBeNull();
    });

    it('lo que no viene no se toca', async () => {
      const id = await crearProducto({ codigo: 'ABC', costo: 1200 });

      await http.patch(`/productos/${id}`).send({ precio: 3000 });

      const lista = await http.get('/productos');
      expect(lista.body.find((p: { id: string }) => p.id === id)).toMatchObject({
        codigo: 'ABC',
        costo: 1200,
        nombre: 'Cerveza Cristal 1L',
      });
    });

    it('no deja pisar el código de otro producto y dice de quién es', async () => {
      await crearProducto({ nombre: 'Pisco Capel', codigo: 'CAPEL700' });
      const id = await crearProducto({ nombre: 'Cerveza' });

      const respuesta = await http.patch(`/productos/${id}`).send({ codigo: 'CAPEL700' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.message).toContain('Pisco Capel');
    });

    it('cuando el dueño del código está desactivado, sugiere activarlo', async () => {
      const viejo = await crearProducto({ nombre: 'Leche 1L', codigo: 'LECHE' });
      await http.post(`/productos/${viejo}/desactivar`);
      const id = await crearProducto({ nombre: 'Leche entera' });

      const respuesta = await http.patch(`/productos/${id}`).send({ codigo: 'LECHE' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.message).toMatch(/desactivado/i);
    });

    it('un campo inválido no guarda ninguno de los otros', async () => {
      const id = await crearProducto({ nombre: 'Pan' });

      const respuesta = await http.patch(`/productos/${id}`).send({ nombre: 'Pan de molde', stockMinimo: -5 });

      expect(respuesta.status).toBe(400);
      const lista = await http.get('/productos');
      expect(lista.body.find((p: { id: string }) => p.id === id).nombre).toBe('Pan');
    });

    it('404 si el producto no existe', async () => {
      const respuesta = await http
        .patch('/productos/00000000-0000-4000-8000-000000000099')
        .send({ nombre: 'X' });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('ciclo de precios por cliente', () => {
    const clienteId = 'b2c3d4e5-0000-0000-0000-000000000000';

    // GET /precios-cliente/resolver — sin precio especial, resuelve al precio de lista del producto.
    it('resuelve al precio de lista cuando el cliente no tiene precio especial', async () => {
      const productoId = await crearProducto({ precio: 2490 });

      const respuesta = await http
        .get('/precios-cliente/resolver')
        .query({ productoId, clienteId });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual({ productoId, precio: 2490, especial: false, escalonDesde: null });
    });

    // PUT /precios-cliente — fija (crea) el precio especial de un producto para un cliente (RN-11).
    it('fija un precio especial y GET /precios-cliente/resolver lo devuelve como especial', async () => {
      const productoId = await crearProducto({ precio: 2490 });

      const fijado = await http.put('/precios-cliente').send({ productoId, clienteId, precio: 2200 });
      expect(fijado.status).toBe(200);

      const resuelto = await http.get('/precios-cliente/resolver').query({ productoId, clienteId });
      expect(resuelto.status).toBe(200);
      expect(resuelto.body).toEqual({ productoId, precio: 2200, especial: true, escalonDesde: null });
    });

    // DELETE /precios-cliente — quita el precio especial: el cliente vuelve a pagar el precio de lista (RN-12).
    it('quita el precio especial y el cliente vuelve al precio de lista', async () => {
      const productoId = await crearProducto({ precio: 2490 });
      await http.put('/precios-cliente').send({ productoId, clienteId, precio: 2200 });

      const quitado = await http
        .delete('/precios-cliente')
        .query({ productoId, clienteId });
      expect(quitado.status).toBe(200);

      const resuelto = await http.get('/precios-cliente/resolver').query({ productoId, clienteId });
      expect(resuelto.body).toEqual({ productoId, precio: 2490, especial: false, escalonDesde: null });
    });

    // Auditoría del 12-11-2026: con el pactado en $0 el tope de descuento dejaba de comparar.
    it('el precio especial en $0 no se acepta y deja el que tenía', async () => {
      const productoId = await crearProducto({ precio: 2490 });
      await http.put('/precios-cliente').send({ productoId, clienteId, precio: 2200 });

      const enCero = await http.put('/precios-cliente').send({ productoId, clienteId, precio: 0 });

      expect(enCero.status).toBe(409);
      expect((enCero.body as { code: string }).code).toBe('PRECIO_CLIENTE_EN_CERO');
      const resuelto = await http.get('/precios-cliente/resolver').query({ productoId, clienteId });
      expect(resuelto.body).toEqual({ productoId, precio: 2200, especial: true, escalonDesde: null });
    });
  });

  describe('404 — producto inexistente', () => {
    // GET /precios-cliente/resolver — producto inexistente y sin precio especial responde 404
    // (ResolverPrecioUseCase solo cae al ProductoRepository cuando no hay override, y no lo encuentra).
    it('resolver precio de un producto inexistente responde 404', async () => {
      const respuesta = await http
        .get('/precios-cliente/resolver')
        .query({ productoId: '00000000-0000-4000-8000-000000000099' });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('id con formato inválido (no UUID)', () => {
    // GET /precios-cliente/resolver — un productoId que NO tiene forma de UUID (ej. un slug
    // escrito a mano) revienta en el driver de Postgres al llegar a la columna `uuid` del
    // repositorio (código 22P02, invalid_text_representation). Antes del fix de esta suite (ver
    // error-de-negocio.filter.ts), ese QueryFailedError caía al catch-all del filtro y respondía
    // 500 "ERROR_INTERNO" para lo que en realidad es un error de INPUT del cliente; ahora el
    // filtro lo traduce a 400 (código ID_INVALIDO).
    it('responde 400 (no 500) cuando el id no tiene formato de UUID', async () => {
      const respuesta = await http.get('/precios-cliente/resolver').query({ productoId: 'esto-no-es-un-uuid' });

      expect(respuesta.status).toBe(400);
      expect(respuesta.body.code).toBe('ID_INVALIDO');
    });
  });

  /**
   * El precio del día: re-preciar muchos productos de una, con el precio
   * anterior a la vista.
   *
   * Lo que importa que quede probado es el historial —sin el precio de ayer, la
   * pantalla no sirve para decidir— y que el lote NO sea todo o nada: si un
   * producto falla, los demás se guardan igual.
   */
  describe('precio del día', () => {
    it('guarda varios precios de una sola vez', async () => {
      const uno = await crearProducto({ nombre: 'Tomate', precio: 1000 });
      const dos = await crearProducto({ nombre: 'Lechuga', precio: 800 });

      const respuesta = await http.patch('/productos/precios').send({
        precios: [
          { productoId: uno, precio: 1200 },
          { productoId: dos, precio: 900 },
        ],
      });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body.actualizados).toBe(2);
      expect(respuesta.body.fallidos).toHaveLength(0);
      const precios = await http.get('/productos/precios');
      const tomate = precios.body.find((p: { nombre: string }) => p.nombre === 'Tomate');
      expect(tomate.precio).toBe(1200);
    });

    it('guarda el costo de hoy junto al precio, o solo el costo', async () => {
      // El verdulero vuelve del mercado con lo que pagó esa mañana: sin el
      // costo de hoy, "cuánto deja" se calcula con el de ayer.
      const uno = await crearProducto({ nombre: 'Tomate', precio: 1000 });
      const dos = await crearProducto({ nombre: 'Lechuga', precio: 800 });

      const respuesta = await http.patch('/productos/precios').send({
        precios: [
          { productoId: uno, precio: 1300, costo: 700 },
          { productoId: dos, costo: 450 },
        ],
      });

      expect(respuesta.body).toEqual({ actualizados: 2, fallidos: [] });
      const precios = (await http.get('/productos/precios')).body as Array<{ productoId: string; precio: number; costo: number }>;
      expect(precios.find((p) => p.productoId === uno)).toMatchObject({ precio: 1300, costo: 700 });
      expect(precios.find((p) => p.productoId === dos)).toMatchObject({ precio: 800, costo: 450 });
    });

    // Auditorías del 12-11-2026 (S21 y S29): la Coca-Cola quedó en $0 sin una pregunta.
    it('un precio en $0 no se guarda: vuelve en fallidos y los demás se guardan', async () => {
      const coca = await crearProducto({ nombre: 'Coca-Cola', precio: 1990 });
      const pan = await crearProducto({ nombre: 'Pan', precio: 2290 });

      const respuesta = await http.patch('/productos/precios').send({
        precios: [
          { productoId: coca, precio: 0 },
          { productoId: pan, precio: 2390 },
        ],
      });

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ actualizados: 1, fallidos: [{ productoId: coca }] });
      const precios = (await http.get('/productos/precios')).body as Array<{ productoId: string; precio: number }>;
      expect(precios.find((p) => p.productoId === coca)?.precio).toBe(1990);
      expect(precios.find((p) => p.productoId === pan)?.precio).toBe(2390);
    });

    it('la planilla trae la categoría, para filtrar por estante', async () => {
      await crearProducto({ nombre: 'Tomate', precio: 1000, categoria: 'Verduras' });

      const precios = (await http.get('/productos/precios')).body as Array<{ nombre: string; categoria: string | null }>;

      expect(precios.find((p) => p.nombre === 'Tomate')?.categoria).toBe('Verduras');
    });

    it('guarda el precio anterior para poder comparar', async () => {
      // Es la columna "Antes" de la pantalla: sin ella se tipea a ciegas.
      const id = await crearProducto({ nombre: 'Tomate', precio: 1000 });

      await http.patch('/productos/precios').send({ precios: [{ productoId: id, precio: 1500 }] });

      const precios = await http.get('/productos/precios');
      const tomate = precios.body.find((p: { productoId: string }) => p.productoId === id);
      expect(tomate.precioAnterior).toBe(1000);
      expect(tomate.cambiadoEl).not.toBeNull();
    });

    it('el producto que nunca cambió de precio no inventa un anterior', async () => {
      const id = await crearProducto({ nombre: 'Tomate', precio: 1000 });

      const precios = await http.get('/productos/precios');

      const tomate = precios.body.find((p: { productoId: string }) => p.productoId === id);
      expect(tomate.precioAnterior).toBeNull();
      expect(tomate.cambiadoEl).toBeNull();
    });

    it('el último cambio pisa al anterior, no se acumulan', async () => {
      const id = await crearProducto({ nombre: 'Tomate', precio: 1000 });
      await http.patch('/productos/precios').send({ precios: [{ productoId: id, precio: 1500 }] });
      await http.patch('/productos/precios').send({ precios: [{ productoId: id, precio: 2000 }] });

      const precios = await http.get('/productos/precios');

      const tomate = precios.body.find((p: { productoId: string }) => p.productoId === id);
      expect(tomate.precio).toBe(2000);
      expect(tomate.precioAnterior).toBe(1500);
    });

    it('NO es todo o nada: un producto que falla no arrastra a los demás', async () => {
      // Lo contrario obligaría a re-tipear los que sí estaban bien, que es peor
      // que el problema que resuelve.
      const bueno = await crearProducto({ nombre: 'Tomate', precio: 1000 });

      const respuesta = await http.patch('/productos/precios').send({
        precios: [
          { productoId: bueno, precio: 1200 },
          { productoId: '00000000-0000-4000-8000-000000000099', precio: 500 },
        ],
      });

      expect(respuesta.body.actualizados).toBe(1);
      expect(respuesta.body.fallidos).toHaveLength(1);
      const precios = await http.get('/productos/precios');
      const tomate = precios.body.find((p: { productoId: string }) => p.productoId === bueno);
      expect(tomate.precio).toBe(1200);
    });

    it('mandar el mismo precio no ensucia el historial', async () => {
      // El agregado no publica el evento si el precio no cambió, así que no hay
      // fila nueva: si no, el historial se llenaría de cambios que no lo son.
      const id = await crearProducto({ nombre: 'Tomate', precio: 1000 });

      await http.patch('/productos/precios').send({ precios: [{ productoId: id, precio: 1000 }] });

      const precios = await http.get('/productos/precios');
      const tomate = precios.body.find((p: { productoId: string }) => p.productoId === id);
      expect(tomate.precioAnterior).toBeNull();
    });
  });


  /**
   * La importación: el gancho de migración.
   *
   * Lo que se protege: que una fila mala NO voltee el archivo, que volver a
   * subir el mismo archivo no duplique nada, y que los números se lean como los
   * escribe un Excel chileno.
   */
  describe('POST /productos/importar', () => {
    async function importar(filas: unknown[]) {
      const respuesta = await http.post('/productos/importar').send({ filas });
      expect(respuesta.status).toBe(201);
      return respuesta.body;
    }

    it('carga la lista completa de una', async () => {
      const resumen = await importar([
        { nombre: 'Coca Cola 1.5L', precio: '1.990' },
        { nombre: 'Pan amasado', precio: '2500', tasaIva: '19' },
      ]);

      expect(resumen.creados).toBe(2);
      expect(resumen.errores).toBe(0);
      const catalogo = await http.get('/productos');
      const coca = catalogo.body.find((p: { nombre: string }) => p.nombre === 'Coca Cola 1.5L');
      // "1.990" es mil novecientos noventa, no uno con noventa y nueve.
      expect(coca.precio).toBe(1990);
    });

    it('una fila mala NO voltea el archivo: se reporta y sigue', async () => {
      // Un listado de 200 productos con un precio mal escrito no puede obligar
      // a corregir el Excel y empezar de nuevo.
      const resumen = await importar([
        { nombre: 'Coca Cola 1.5L', precio: '1.990' },
        { nombre: 'Producto roto', precio: 'ochocientos' },
        { nombre: 'Pan amasado', precio: '2500' },
      ]);

      expect(resumen.creados).toBe(2);
      expect(resumen.errores).toBe(1);
      const fallada = resumen.filas.find((f: { resultado: string }) => f.resultado === 'error');
      expect(fallada.fila).toBe(2);
      expect(fallada.motivo).toContain('ochocientos');
    });

    it('subir el MISMO archivo dos veces no duplica nada', async () => {
      const filas = [{ nombre: 'Coca Cola 1.5L', precio: '1.990' }];
      await importar(filas);

      const segunda = await importar(filas);

      expect(segunda.creados).toBe(0);
      expect(segunda.actualizados).toBe(1);
      const catalogo = await http.get('/productos');
      expect(
        catalogo.body.filter((p: { nombre: string }) => p.nombre === 'Coca Cola 1.5L'),
      ).toHaveLength(1);
    });

    it('el mismo producto repetido DENTRO del archivo tampoco se duplica', async () => {
      const resumen = await importar([
        { nombre: 'Coca Cola 1.5L', precio: '1.990' },
        { nombre: 'coca cola 1.5l ', precio: '2.190' },
      ]);

      expect(resumen.creados).toBe(1);
      expect(resumen.actualizados).toBe(1);
      const catalogo = await http.get('/productos');
      const coca = catalogo.body.find((p: { nombre: string }) => p.nombre === 'Coca Cola 1.5L');
      expect(coca.precio).toBe(2190);
    });

    it('reconoce el producto por su código de barras aunque cambie el nombre', async () => {
      await importar([{ nombre: 'Coca Cola', precio: '1.990', codigo: '7802345000012' }]);

      const segunda = await importar([
        { nombre: 'Coca Cola 1.5 litros', precio: '2.190', codigo: '7802345000012' },
      ]);

      expect(segunda.actualizados).toBe(1);
      const catalogo = await http.get('/productos');
      expect(catalogo.body).toHaveLength(1);
      expect(catalogo.body[0].precio).toBe(2190);
    });

    it('actualizar NO pisa lo que el comerciante configuró a mano', async () => {
      // El Excel viene sin unidad ni stock mínimo; pisarlos con vacíos borraría
      // lo que se cargó después de la primera importación.
      await importar([{ nombre: 'Queso', precio: '8.990', unidad: 'kg', stockMinimo: '3' }]);

      await importar([{ nombre: 'Queso', precio: '9.490' }]);

      const catalogo = await http.get('/productos');
      const queso = catalogo.body[0];
      expect(queso.precio).toBe(9490);
      expect(queso.unidad).toBe('kg');
      expect(Number(queso.stockMinimo)).toBe(3);
    });

    it('sin columna de IVA asume 19: lo exento es la excepción', async () => {
      await importar([{ nombre: 'Coca Cola 1.5L', precio: '1.990' }]);

      const catalogo = await http.get('/productos');
      expect(catalogo.body[0].tasaIva).toBe('19');
    });

    it('el que importa queda con stock abierto, como cualquier producto nuevo', async () => {
      // Si no, el primer movimiento de stock falla y nadie entiende por qué.
      await importar([{ nombre: 'Coca Cola 1.5L', precio: '1.990' }]);

      const stocks = await http.get('/inventario/stock');
      expect(stocks.body).toHaveLength(1);
    });

    /**
     * Las columnas que llegaron con la migración de una botillería (16-ago):
     * la marca, si es alcohol, los otros códigos de barra y el escalón
     * mayorista. Sin ellas, 2.000 productos migrados quedaban sin la restricción
     * horaria y con la pistola sin encontrar el segundo envase.
     */
    it('trae la marca, si es alcohol y los otros códigos de barra', async () => {
      const resumen = await importar([
        {
          nombre: 'Whisky Johnnie Walker Rojo 750 ml',
          precio: '14.900',
          codigo: '5000267014005',
          marca: 'Johnnie Walker',
          categoria: 'Whisky',
          esAlcohol: 'sí',
          codigosAlternativos: '5000267014074 | 5000267014081',
        },
        { nombre: 'Coca Cola 1.5L', precio: '1.990', codigo: '7801610001', esAlcohol: 'no' },
      ]);

      expect(resumen.creados).toBe(2);
      expect(resumen.errores).toBe(0);
      const catalogo = await http.get('/productos');
      const whisky = catalogo.body.find((p: { codigo: string }) => p.codigo === '5000267014005');
      expect(whisky.marca).toBe('Johnnie Walker');
      expect(whisky.categoria).toBe('Whisky');
      expect(whisky.esAlcohol).toBe(true);
      expect(whisky.codigosAlternativos.sort()).toEqual(['5000267014074', '5000267014081']);
      const coca = catalogo.body.find((p: { codigo: string }) => p.codigo === '7801610001');
      expect(coca.esAlcohol).toBe(false);
      expect(coca.codigosAlternativos).toEqual([]);
    });

    it('reconoce el producto por CUALQUIERA de sus códigos, no solo el principal', async () => {
      await importar([
        { nombre: 'Bigtime Ultra Clean Mint', precio: '1.600', codigo: '7794612413848', codigosAlternativos: '7802225153409' },
      ]);

      // La segunda lista viene con el otro envase como código principal.
      const segunda = await importar([
        { nombre: 'Bigtime Ultra Clean Mint', precio: '1.650', codigo: '7802225153409' },
      ]);

      expect(segunda.creados).toBe(0);
      expect(segunda.actualizados).toBe(1);
      const catalogo = await http.get('/productos');
      expect(catalogo.body).toHaveLength(1);
      expect(catalogo.body[0].precio).toBe(1650);
    });

    it('subir el mismo archivo dos veces no duplica los códigos alternativos', async () => {
      const filas = [
        { nombre: 'Bolsa de regalo', precio: '1.200', codigo: '1907019504156', codigosAlternativos: '2016226641925, 5690164401895' },
      ];
      await importar(filas);
      await importar(filas);

      const catalogo = await http.get('/productos');
      expect(catalogo.body).toHaveLength(1);
      expect(catalogo.body[0].codigosAlternativos.sort()).toEqual(['2016226641925', '5690164401895']);
    });

    it('no le roba un código a otro producto: carga la fila igual y avisa de quién es', async () => {
      await importar([{ nombre: 'Coca Cola 1.5L', precio: '1.990', codigo: '7801610001' }]);

      const resumen = await importar([
        { nombre: 'Coca Cola Zero 1.5L', precio: '1.990', codigo: '7801610002', codigosAlternativos: '7801610001' },
      ]);

      expect(resumen.creados).toBe(1);
      expect(resumen.errores).toBe(0);
      const fila = resumen.filas[0];
      expect(fila.aviso).toContain('7801610001');
      expect(fila.aviso).toContain('Coca Cola 1.5L');
      const catalogo = await http.get('/productos');
      const zero = catalogo.body.find((p: { codigo: string }) => p.codigo === '7801610002');
      expect(zero.codigosAlternativos).toEqual([]);
    });

    it('actualizar aplica lo que la fila trae y respeta lo que no trae', async () => {
      await importar([
        { nombre: 'Pisco Capel 35 750 ml', precio: '6.900', marca: 'Capel', categoria: 'Pisco', esAlcohol: 'sí' },
      ]);

      // La lista de precios nueva no trae marca, categoría ni alcohol: no los borra.
      await importar([{ nombre: 'Pisco Capel 35 750 ml', precio: '7.200' }]);

      const catalogo = await http.get('/productos');
      const pisco = catalogo.body[0];
      expect(pisco.precio).toBe(7200);
      expect(pisco.marca).toBe('Capel');
      expect(pisco.categoria).toBe('Pisco');
      expect(pisco.esAlcohol).toBe(true);
    });

    it('un sí/no que no se entiende es un error de ESA fila, no del archivo', async () => {
      const resumen = await importar([
        { nombre: 'Coca Cola 1.5L', precio: '1.990', esAlcohol: 'no' },
        { nombre: 'Ron Havana Club 750 ml', precio: '8.400', esAlcohol: 'quizás' },
      ]);

      expect(resumen.creados).toBe(1);
      expect(resumen.errores).toBe(1);
      const fallada = resumen.filas.find((f: { resultado: string }) => f.resultado === 'error');
      expect(fallada.fila).toBe(2);
      expect(fallada.motivo).toContain('quizás');
    });

    it('el precio mayorista necesita saber desde cuántas unidades', async () => {
      const resumen = await importar([
        // Sin el "desde" no se puede aplicar: la fila se carga igual, sin
        // mayorista y con aviso. Rechazarla dejaría el producto sin cargar por
        // un dato que el sistema viejo ni siquiera tenía.
        { nombre: 'Cerveza Cristal Lata 350 ml', precio: '1.100', precioMayorista: '950' },
        // Con los dos, queda como escalón de la lista mayorista.
        { nombre: 'Cerveza Escudo Lata 470 ml', precio: '1.200', precioMayorista: '1.000', mayoristaDesde: '6' },
      ]);

      expect(resumen.errores).toBe(0);
      expect(resumen.creados).toBe(2);
      expect(resumen.filas[0].aviso).toContain('Mayorista desde');
      expect(resumen.filas[1].aviso).toBeUndefined();
      const catalogo = await http.get('/productos');
      const cristal = catalogo.body.find((p: { nombre: string }) => p.nombre === 'Cerveza Cristal Lata 350 ml');
      expect(cristal.escalonesDePrecio).toEqual([]);
      const escudo = catalogo.body.find((p: { nombre: string }) => p.nombre === 'Cerveza Escudo Lata 470 ml');
      expect(escudo.escalonesDePrecio).toEqual([{ desde: 6, precio: 1000 }]);
    });
  });


  /**
   * El archivo más grande que el importador promete aceptar: 2.000 filas con
   * todas sus columnas. Son unos 500 KB de JSON, y el tope por defecto de
   * Express es 100 KB: el catálogo entero de una botillería volvía como
   * "entity too large" (un 500 genérico) sin llegar al caso de uso. Se
   * descubrió cargando 2.145 productos de verdad, y este test lo deja clavado.
   */
  describe('POST /productos/importar con el archivo más grande que promete', () => {
    it('acepta 2.000 filas con todas las columnas de una sola vez', async () => {
      const filas = Array.from({ length: 2000 }, (_, i) => ({
        nombre: `Producto de prueba número ${i} con un nombre largo como los de verdad 750 ml`,
        precio: '1.990',
        costo: '1.200',
        codigo: `78${String(i).padStart(11, '0')}`,
        unidad: 'un',
        tasaIva: '19',
        marca: 'Marca de prueba',
        categoria: 'Categoría de prueba',
        esAlcohol: 'no',
        codigosAlternativos: `79${String(i).padStart(11, '0')} | 77${String(i).padStart(11, '0')}`,
        precioMayorista: '1.790',
        mayoristaDesde: '6',
      }));

      const respuesta = await http.post('/productos/importar').send({ filas });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body.creados).toBe(2000);
      expect(respuesta.body.errores).toBe(0);
    }, 120000);
  });

  /**
   * La categoría del producto: la góndola y el informe ("Cervezas", "Confites").
   * Texto libre, como la marca. Llegó con la migración de una botillería que
   * tenía 26 categorías y ningún lugar donde ponerlas.
   */
  describe('la categoría del producto', () => {
    it('se guarda al crear, se lista, se corrige y se saca con vacío', async () => {
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Cerveza Cristal Lata 350 ml', precio: 1100, tasaIva: '19', categoria: 'Cervezas' });
      expect(creado.status).toBe(201);

      let lista = await http.get('/productos');
      expect(lista.body[0].categoria).toBe('Cervezas');

      const corregido = await http.patch(`/productos/${creado.body.id}`).send({ categoria: 'Cervezas nacionales' });
      expect(corregido.status).toBe(200);
      lista = await http.get('/productos');
      expect(lista.body[0].categoria).toBe('Cervezas nacionales');

      // Vacío la saca: el que borra el campo la está sacando.
      await http.patch(`/productos/${creado.body.id}`).send({ categoria: '' });
      lista = await http.get('/productos');
      expect(lista.body[0].categoria).toBeNull();
    });

    it('sin categoría queda en null, y corregir otra cosa no la toca', async () => {
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Hielo 1 kg', precio: 1250, tasaIva: '19' });
      let lista = await http.get('/productos');
      expect(lista.body[0].categoria).toBeNull();

      await http.patch(`/productos/${creado.body.id}`).send({ categoria: 'Varios' });
      await http.patch(`/productos/${creado.body.id}`).send({ precio: 1300 });
      lista = await http.get('/productos');
      expect(lista.body[0].categoria).toBe('Varios');
      expect(lista.body[0].precio).toBe(1300);
    });
  });

  /**
   * El plato que arma la cocina.
   *
   * Lo que se protege: que NO se le abra ficha de stock. Un plato no tiene
   * existencias propias —no hay "seis lomos en el depósito"—, y contarlas hacía
   * dos cosas feas: su ficha se hundía en negativo un poco más con cada venta,
   * y la pantalla de Stock pedía reponer lo único que un restaurant no repone.
   */
  describe('un plato que se prepara no lleva stock', () => {
    it('no se le abre ficha al crearlo', async () => {
      const plato = await http
        .post('/productos')
        .send({ nombre: 'Lomo a lo pobre', precio: 12900, tasaIva: '19', sePrepara: true });
      expect(plato.status).toBe(201);

      const stocks = await http.get('/inventario/stock');

      expect(stocks.body.map((s: { productoId: string }) => s.productoId)).not.toContain(
        plato.body.id,
      );
    });

    it('un producto normal SÍ abre ficha, como siempre', async () => {
      const producto = await http
        .post('/productos')
        .send({ nombre: 'Coca Cola 1.5L', precio: 1990, tasaIva: '19' });

      const stocks = await http.get('/inventario/stock');

      expect(stocks.body.map((s: { productoId: string }) => s.productoId)).toContain(
        producto.body.id,
      );
    });

    it('se puede marcar después, cuando el plato ya existía', async () => {
      const plato = await http
        .post('/productos')
        .send({ nombre: 'Lomo a lo pobre', precio: 12900, tasaIva: '19' });

      const marcado = await http.patch(`/productos/${plato.body.id}`).send({ sePrepara: true });

      expect(marcado.status).toBe(200);
      const catalogo = await http.get('/productos');
      expect(catalogo.body.find((p: { id: string }) => p.id === plato.body.id).sePrepara).toBe(true);
    });
  });


  /**
   * El alta rápida desde el mostrador: la pistola lee algo que no está cargado.
   *
   * Lo que se protege: que el producto quede cargado DE VERDAD y con su código,
   * para que la próxima vez la pistola lo encuentre. Mientras se cobre como
   * renglón suelto, ese producto no existe para el stock ni para los reportes.
   */
  describe('cargar un producto con el código escaneado', () => {
    it('queda cargado con su código y se encuentra buscándolo', async () => {
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Coca Cola 1.5L', precio: 2490, tasaIva: '19', codigo: '7801234567890' });

      expect(creado.status).toBe(201);
      const catalogo = await http.get('/productos');
      const cargado = catalogo.body.find((p: { id: string }) => p.id === creado.body.id);
      expect(cargado.codigo).toBe('7801234567890');
      expect(cargado.precio).toBe(2490);
    });

    it('le abre ficha de stock, para que aparezca en Stock y se cuente', async () => {
      // Es la mitad del punto: un producto que se vende sin ficha nunca cuadra.
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Coca Cola 1.5L', precio: 2490, tasaIva: '19', codigo: '7801234567890' });

      const stocks = await http.get('/inventario/stock');

      expect(stocks.body.map((s: { productoId: string }) => s.productoId)).toContain(
        creado.body.id,
      );
    });

    it('un código repetido lo dice, en vez de crear dos productos iguales', async () => {
      // El cajero corrige el código sin perder lo que ya escribió.
      await http
        .post('/productos')
        .send({ nombre: 'Coca Cola 1.5L', precio: 2490, tasaIva: '19', codigo: '7801234567890' });

      const segundo = await http
        .post('/productos')
        .send({ nombre: 'Otra cosa', precio: 990, tasaIva: '19', codigo: '7801234567890' });

      expect(segundo.status).toBe(409);
      const catalogo = await http.get('/productos');
      expect(catalogo.body.filter((p: { codigo: string | null }) => p.codigo === '7801234567890')).toHaveLength(1);
    });

    it('vendido, descuenta stock como cualquier producto del catálogo', async () => {
      // Acá está la diferencia con el renglón suelto: el renglón libre no mueve
      // stock, y por eso el inventario nunca cuadraba.
      const creado = await http
        .post('/productos')
        .send({ nombre: 'Coca Cola 1.5L', precio: 2490, tasaIva: '19', codigo: '7801234567890' });
      const clienteId = (await http.post('/clientes').send({ nombre: 'Mostrador' })).body.id;
      const venta = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
      });
      await http.post(`/ventas/${venta.body.id}/lineas`).send({
        linea: {
          productoId: creado.body.id,
          descripcion: 'Coca Cola 1.5L',
          cantidad: 2,
          precioUnitarioBruto: 2490,
          tasaIva: '19',
        },
      });
      const emitida = await http.post(`/ventas/${venta.body.id}/emitir`).send({});
      expect(emitida.status).toBe(201);

      const stocks = await http.get('/inventario/stock');
      const ficha = stocks.body.find(
        (s: { productoId: string }) => s.productoId === creado.body.id,
      );
      // Nunca entró y salieron dos: queda en -2, que es la señal de "cuenta y
      // ajusta". Es honesto: se vendió algo que nadie registró que llegó.
      expect(Number(ficha.cantidad)).toBe(-2);
    });
  });

  /**
   * LA MISMA MERCADERÍA CON MÁS DE UN CÓDIGO DE BARRAS.
   *
   * En el almacén conviven el envase viejo y el nuevo, el importado y el
   * nacional. Cada uno trae su código. Con uno solo por ficha, la pistola no
   * encontraba el segundo y el cajero daba de alta el producto otra vez: la
   * misma mercadería en dos fichas, con el stock partido en dos.
   */
  describe('varios códigos de barra para el mismo producto', () => {
    it('la pistola encuentra el producto por el código nuevo', async () => {
      const id = await crearProducto({ nombre: 'Bebida 1,5 L', codigo: '7801' });

      const sumado = await http.post(`/productos/${id}/codigos`).send({ codigo: '7802' });

      expect(sumado.status).toBe(201);
      const productos = await http.get('/productos');
      const ficha = productos.body.find((p: { id: string }) => p.id === id);
      expect(ficha.codigo).toBe('7801');
      expect(ficha.codigosAlternativos).toEqual(['7802']);
    });

    it('el código de OTRO producto no se puede robar', async () => {
      // Dos fichas que responden al mismo código rompen la búsqueda por lector
      // para las dos, que es justo lo que esto viene a evitar.
      await crearProducto({ nombre: 'Bebida 1,5 L', codigo: '7801' });
      const otro = await crearProducto({ nombre: 'Galletas', codigo: '9001' });

      const choque = await http.post(`/productos/${otro}/codigos`).send({ codigo: '7801' });

      expect(choque.status).toBe(409);
      expect(choque.body.code).toBe('CODIGO_PRODUCTO_DUPLICADO');
    });

    it('el UPC de 12 y su EAN-13 con cero adelante son el mismo código: no se crea otra ficha con el gemelo', async () => {
      // La pistola manda uno u otro según cómo esté configurada.
      await crearProducto({ nombre: 'Salsa importada', codigo: '049000028911' });

      const conElEan = await http.post('/productos').send({ nombre: 'Salsa (otra vez)', precio: 1990, tasaIva: '19', codigo: '0049000028911' });
      expect(conElEan.status).toBe(409);
      expect(conElEan.body.code).toBe('CODIGO_PRODUCTO_DUPLICADO');

      // Y al revés, también como código alternativo de otro producto.
      const otro = await crearProducto({ nombre: 'Galletas', codigo: '9001' });
      await crearProducto({ nombre: 'Jugo importado', codigo: '0012000001086' });
      const comoAlternativo = await http.post(`/productos/${otro}/codigos`).send({ codigo: '012000001086' });
      expect(comoAlternativo.status).toBe(409);
      expect(comoAlternativo.body.code).toBe('CODIGO_PRODUCTO_DUPLICADO');
    });

    it('al mismo producto sí se le puede poner su propio gemelo como otro código', async () => {
      const id = await crearProducto({ nombre: 'Salsa importada', codigo: '049000028911' });

      const sumado = await http.post(`/productos/${id}/codigos`).send({ codigo: '0049000028911' });

      expect(sumado.status).toBe(201);
    });

    it('tampoco se puede crear un producto nuevo con un código alternativo de otro', async () => {
      // Es el caso que parte el stock: el cajero escanea el envase nuevo, no lo
      // encuentra en el buscador, y da de alta la mercadería por segunda vez.
      const id = await crearProducto({ nombre: 'Bebida 1,5 L', codigo: '7801' });
      await http.post(`/productos/${id}/codigos`).send({ codigo: '7802' });

      const duplicado = await http.post('/productos').send({
        nombre: 'Bebida 1,5 L (envase nuevo)',
        precio: 1990,
        tasaIva: '19',
        codigo: '7802',
      });

      expect(duplicado.status).toBe(409);
      expect(duplicado.body.code).toBe('CODIGO_PRODUCTO_DUPLICADO');
    });

    it('sacar el código principal asciende al otro en vez de dejar la ficha sin código', async () => {
      const id = await crearProducto({ nombre: 'Bebida 1,5 L', codigo: '7801' });
      await http.post(`/productos/${id}/codigos`).send({ codigo: '7802' });

      const sacado = await http.delete(`/productos/${id}/codigos/7801`);

      expect(sacado.status).toBe(200);
      const productos = await http.get('/productos');
      const ficha = productos.body.find((p: { id: string }) => p.id === id);
      expect(ficha.codigo).toBe('7802');
      expect(ficha.codigosAlternativos).toEqual([]);
    });
  });

  /**
   * QUÉ PRECIO LE HAGO A ESTE CLIENTE.
   *
   * En una distribuidora es media negociación. Fijar y quitar ya se podía por
   * la API, pero no había forma de VER lo que estaba puesto, así que la función
   * existía y no se podía usar: nadie se acuerda de memoria a quién le hizo qué
   * precio.
   */
  describe('los precios especiales de un cliente', () => {
    const cliente = 'd4e5f6a7-0000-0000-0000-000000000000';

    it('trae el precio especial con el de lista al lado, para poder comparar', async () => {
      const productoId = await crearProducto({ nombre: 'Cerveza caja', precio: 12000 });
      await http.put('/precios-cliente').send({ productoId, clienteId: cliente, precio: 10500 });

      const respuesta = await http.get(`/precios-cliente?clienteId=${cliente}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(1);
      expect(respuesta.body[0]).toMatchObject({
        nombre: 'Cerveza caja',
        precioLista: 12000,
        precio: 10500,
        diferencia: 1500,
      });
    });

    it('un precio MÁS caro que la lista se ve como diferencia negativa', async () => {
      // Suele ser un error de tipeo, y sin marcarlo el cliente lo descubre en la
      // factura.
      const productoId = await crearProducto({ nombre: 'Cerveza caja', precio: 12000 });
      await http.put('/precios-cliente').send({ productoId, clienteId: cliente, precio: 13000 });

      const respuesta = await http.get(`/precios-cliente?clienteId=${cliente}`);

      expect(respuesta.body[0].diferencia).toBe(-1000);
    });

    it('el cliente sin precios especiales devuelve la lista vacía', async () => {
      const respuesta = await http.get(`/precios-cliente?clienteId=${cliente}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toEqual([]);
    });

    it('quitado el precio, el cliente desaparece de la lista y vuelve al de lista', async () => {
      const productoId = await crearProducto({ nombre: 'Cerveza caja', precio: 12000 });
      await http.put('/precios-cliente').send({ productoId, clienteId: cliente, precio: 10500 });

      await http.delete(`/precios-cliente?clienteId=${cliente}&productoId=${productoId}`);

      const respuesta = await http.get(`/precios-cliente?clienteId=${cliente}`);
      expect(respuesta.body).toHaveLength(0);
      const resuelto = await http
        .get('/precios-cliente/resolver')
        .query({ productoId, clienteId: cliente });
      expect(resuelto.body.precio).toBe(12000);
    });

    it('los precios de OTRO cliente no se mezclan', async () => {
      const otro = 'd4e5f6a7-1111-1111-1111-111111111111';
      const productoId = await crearProducto({ nombre: 'Cerveza caja', precio: 12000 });
      await http.put('/precios-cliente').send({ productoId, clienteId: cliente, precio: 10500 });

      const respuesta = await http.get(`/precios-cliente?clienteId=${otro}`);

      expect(respuesta.body).toHaveLength(0);
    });
  });

  /**
   * DOS PERSONAS EDITAN EL MISMO PRODUCTO A LA VEZ (revisión del 28-11, #118).
   *
   * Guardar reescribía la fila entera con lo que se había leído: la segunda en
   * guardar devolvía al de antes lo que cambió la primera. Las dos "pantallas"
   * se arman leyendo el producto dos veces antes de que ninguna guarde.
   */
  describe('guardar un producto no pisa lo que otro cambió a la vez', () => {
    const enElNegocio = <T>(fn: () => Promise<T>): Promise<T> => TenantContext.run(TENANT_ID_PRUEBA, fn);
    const leerDosVeces = async (id: string): Promise<[Producto, Producto]> => {
      const repo = app.get(ProductoRepository);
      const una = await enElNegocio(() => repo.buscarPorId(UniqueEntityId.desde(id)));
      const otra = await enElNegocio(() => repo.buscarPorId(UniqueEntityId.desde(id)));
      return [una as Producto, otra as Producto];
    };
    const guardar = (producto: Producto) => enElNegocio(() => app.get(ProductoRepository).guardar(producto));
    const ficha = async (id: string) =>
      ((await http.get(`/productos/${id}`)).body as { precio: number; stockMinimo: number; costo: number | null; codigosAlternativos: string[] });

    it('una cambia el precio y la otra el stock mínimo: quedan los dos', async () => {
      const id = await crearProducto();
      const [laDelPrecio, laDelMinimo] = await leerDosVeces(id);

      laDelPrecio.actualizarPrecio(Money.desdePesos(2690));
      await guardar(laDelPrecio);
      laDelMinimo.corregir({ stockMinimo: 12 });
      await guardar(laDelMinimo);

      expect(await ficha(id)).toMatchObject({ precio: 2690, stockMinimo: 12 });
    });

    it('el costo que movió una compra mientras alguien editaba el nombre no vuelve al de antes', async () => {
      const id = await crearProducto({ costo: 1200 });
      const [laDelNombre] = await leerDosVeces(id);
      // La compra pondera el costo por su camino, con candado.
      await http.patch(`/productos/${id}/costo`).send({ costo: 1500 });

      laDelNombre.renombrar('Cerveza Cristal 1 L retornable');
      await guardar(laDelNombre);

      expect((await ficha(id)).costo).toBe(1500);
    });

    it('el código que otro agregó a la vez no se borra', async () => {
      const id = await crearProducto({ codigo: '7800000000017' });
      const [laDelCodigo, laDelPrecio] = await leerDosVeces(id);

      laDelCodigo.agregarCodigo(CodigoProducto.crear('7801234567890'));
      await guardar(laDelCodigo);
      laDelPrecio.actualizarPrecio(Money.desdePesos(2590));
      await guardar(laDelPrecio);

      expect(await ficha(id)).toMatchObject({ precio: 2590, codigosAlternativos: ['7801234567890'] });
    });
  });
});
