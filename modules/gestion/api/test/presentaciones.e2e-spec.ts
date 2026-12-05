/**
 * LA LATA, EL SIX-PACK Y LA CAJA EN UN SOLO PRODUCTO, Y EL SKU — E2E HTTP.
 *
 * Contra la base de verdad: la lista de presentaciones con sus códigos, las
 * rutas viejas (bulto, pack, segunda unidad) traducidas a presentaciones, la
 * compra en una presentación (10 cajas de 24 son 240 latas, y el costo de la
 * lata sale de dividir), juntar fichas cargadas por separado (stock, códigos y
 * bitácora), el SKU único por negocio, y la migración que pasa lo ya cargado.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, ClienteDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { LasPresentacionesDelProducto1786200000000 } from '../src/shared/infrastructure/nest/migrations/1786200000000-LasPresentacionesDelProducto';

interface PresentacionListada {
  id: string;
  nombre: string;
  equivalencia: number;
  precio: number | null;
  precioDeVenta: number;
  codigo: string | null;
  codigos: string[];
  paraVender: boolean;
  paraComprar: boolean;
}

describe('Presentaciones del producto y SKU — E2E HTTP', () => {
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

  async function crearProducto(overrides: Record<string, unknown> = {}): Promise<string> {
    const respuesta = await http
      .post('/productos')
      .send({ nombre: 'Cristal lata 470', precio: 1200, tasaIva: '19', ...overrides });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  async function producto(id: string) {
    const lista = (await http.get('/productos?todos=true')).body as Array<Record<string, unknown> & { id: string }>;
    return lista.find((p) => p.id === id) as unknown as Record<string, unknown> & {
      presentaciones: PresentacionListada[];
      sku: string | null;
      activo: boolean;
      codigo: string | null;
      codigosAlternativos: string[];
      costo: number | null;
    };
  }

  async function stock(id: string): Promise<number> {
    const respuesta = await http.get(`/inventario/stock/${id}`);
    expect(respuesta.status).toBe(200);
    return Number(respuesta.body.cantidad);
  }

  const SIX = { nombre: 'Six-pack', equivalencia: 6, precio: 6500, codigo: '7802100000012', paraVender: true, paraComprar: false };
  const CAJA = { nombre: 'Caja', equivalencia: 24, precio: 24000, codigo: '17802100000009', paraVender: true, paraComprar: true };

  describe('la lista de presentaciones', () => {
    it('la ficha guarda el six-pack y la caja con su código, y el listado los trae', async () => {
      const lata = await crearProducto({ codigo: '7802100000005' });
      const respuesta = await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [SIX, CAJA] });
      expect(respuesta.status).toBe(200);

      const ficha = await producto(lata);
      expect(ficha.presentaciones.map((p) => [p.nombre, p.equivalencia, p.precioDeVenta, p.codigo, p.paraComprar])).toEqual([
        ['Six-pack', 6, 6500, '7802100000012', false],
        ['Caja', 24, 24000, '17802100000009', true],
      ]);
      // La caja que sirve para comprar se sigue leyendo como el bulto de antes.
      expect(ficha).toMatchObject({ presentacion: 'Caja', unidadesPorBulto: 24 });
    });

    it('el código de la caja no se puede usar en otro producto, en ningún sentido', async () => {
      const lata = await crearProducto({ codigo: '7802100000005' });
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [CAJA] });

      const otro = await http.post('/productos').send({ nombre: 'Escudo', precio: 1000, tasaIva: '19', codigo: '17802100000009' });
      expect(otro.status).toBe(409);
      expect(otro.body.message).toContain('Cristal lata 470');

      const escudo = await crearProducto({ nombre: 'Escudo' });
      const robo = await http.put(`/productos/${escudo}/presentaciones`).send({ presentaciones: [CAJA] });
      expect(robo.status).toBe(409);
      expect(robo.body.code).toBe('CODIGO_PRODUCTO_DUPLICADO');
    });

    it('sacar todas deja el producto como siempre', async () => {
      const lata = await crearProducto();
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [SIX, CAJA] });
      expect((await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [] })).status).toBe(200);
      const ficha = await producto(lata);
      expect(ficha.presentaciones).toEqual([]);
      expect(ficha).toMatchObject({ presentacion: null, unidadesPorBulto: null });
    });

    it('cambiar el precio de una presentación queda en la bitácora, como el del producto (revisión del 24-10)', async () => {
      const lata = await crearProducto();
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [SIX] });
      const six = (await producto(lata)).presentaciones[0];
      expect(
        (await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [{ ...SIX, id: six.id, precio: 5000 }] })).status,
      ).toBe(200);
      // Guardar la ficha sin tocar el precio no anota nada.
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [{ ...SIX, id: six.id, precio: 5000 }] });
      expect((await http.post(`/productos/${lata}/presentaciones`).send(CAJA)).status).toBe(201);

      const bitacora = (await http.get('/auditoria?que=producto.precio')).body as { registros: Array<{ detalle: string }> };
      expect(bitacora.registros.map((r) => r.detalle).sort()).toEqual(
        [
          'Puso el precio de "Six-pack" en $6.500',
          'Cambió el precio de "Six-pack" de $6.500 a $5.000',
          'Puso el precio de "Caja" en $24.000',
        ].sort(),
      );
    });

    it('lo mal escrito se contesta en palabras', async () => {
      const lata = await crearProducto();
      const respuesta = await http
        .put(`/productos/${lata}/presentaciones`)
        .send({ presentaciones: [SIX, { ...CAJA, nombre: 'six-pack', codigo: null }] });
      expect(respuesta.status).toBe(409);
      expect(respuesta.body.message).toContain('hay dos que se llaman');
    });
  });

  describe('las rutas viejas, traducidas', () => {
    it('el pack y la segunda unidad se escriben y se leen como antes, ahora como presentaciones', async () => {
      const palta = await crearProducto({ nombre: 'Palta', precio: 2400, unidad: 'kg' });
      expect((await http.patch(`/productos/${palta}/pack`).send({ unidades: 6, precio: 6500 })).status).toBe(200);
      expect(
        (await http.patch(`/productos/${palta}/unidad-alternativa`).send({ unidad: 'unidad', precio: 600, equivalencia: 0.25 })).status,
      ).toBe(200);
      const ficha = await producto(palta);
      expect(ficha).toMatchObject({
        unidadesPorPack: 6,
        precioPack: 6500,
        unidadAlternativa: 'unidad',
        precioUnidadAlternativa: 600,
        equivalenciaUnidadAlternativa: 0.25,
      });
      expect(ficha.presentaciones.map((p) => p.nombre)).toEqual(['Pack de 6', 'unidad']);
    });
  });

  describe('comprar en una presentación', () => {
    it('10 cajas de 24 suman 240 latas y el costo de la lata sale de dividir', async () => {
      const lata = await crearProducto({ codigo: '7802100000005' });
      await http
        .put(`/productos/${lata}/presentaciones`)
        .send({ presentaciones: [{ ...CAJA, nombre: 'Caja de 12', equivalencia: 12, codigo: null }, CAJA] });
      const caja24 = (await producto(lata)).presentaciones.find((p) => p.nombre === 'Caja') as PresentacionListada;
      const proveedorId = (await http.post('/proveedores').send({ nombre: 'Distribuidora CCU' })).body.id;

      const compra = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-10-20T00:00:00.000Z',
        numeroDocumento: 'F-CAJAS-1',
        items: [
          { productoId: lata, descripcion: 'CRISTAL 470 CJ24', cantidad: 10, precioUnitario: 19200, tasaIva: '19', presentacionId: caja24.id },
        ],
      });
      expect(compra.status).toBe(201);

      expect(await stock(lata)).toBe(240);
      // $192.000 netos por 240 latas: $800 la lata.
      expect((await producto(lata)).costo).toBe(800);
      // Lo de siempre sigue igual: "en bultos" sin decir cuál es la primera para comprar.
      await http.post(`/inventario/stock/${lata}/entrada`).send({ cantidad: 1, motivo: 'compra', enBultos: true });
      expect(await stock(lata)).toBe(252);
    });

    it('una caja que ya no está en la ficha se rechaza, en vez de entrar como unidades sueltas (revisión del 24-10)', async () => {
      const lata = await crearProducto();
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [CAJA] });
      const caja = (await producto(lata)).presentaciones[0];
      // Alguien saca la caja de la ficha mientras la factura se está cargando.
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [] });
      const proveedorId = (await http.post('/proveedores').send({ nombre: 'Distribuidora CCU' })).body.id;

      const compra = await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-10-20T00:00:00.000Z',
        numeroDocumento: 'F-CAJA-BORRADA',
        items: [{ productoId: lata, descripcion: 'CRISTAL 470 CJ24', cantidad: 10, precioUnitario: 19200, tasaIva: '19', presentacionId: caja.id }],
      });

      expect(compra.status).toBeGreaterThanOrEqual(400);
      expect(compra.status).toBeLessThan(500);
      expect(compra.body.code).toBe('PRESENTACION_DE_LA_COMPRA_NO_EXISTE');
      expect(compra.body.message).toContain('Vuelve a elegir en qué viene');
      expect(await stock(lata)).toBe(0);
      expect((await producto(lata)).costo).toBeNull();
    });

    it('lo que el proveedor factura en una caja se recuerda con su caja', async () => {
      const lata = await crearProducto();
      await http.put(`/productos/${lata}/presentaciones`).send({ presentaciones: [CAJA] });
      const caja = (await producto(lata)).presentaciones[0];
      const proveedorId = (await http.post('/proveedores').send({ nombre: 'Distribuidora CCU' })).body.id;
      await http.post('/facturas-compra').send({
        proveedorId,
        fecha: '2026-10-20T00:00:00.000Z',
        numeroDocumento: 'F-CAJAS-2',
        items: [{ productoId: lata, descripcion: 'CRISTAL 470 CJ24', cantidad: 2, precioUnitario: 19200, tasaIva: '19', presentacionId: caja.id }],
      });
      const aprendido = (await http.get(`/facturas-compra/emparejamientos/${proveedorId}`)).body as Array<Record<string, unknown>>;
      expect(aprendido).toEqual([
        expect.objectContaining({ textoNormalizado: 'CRISTAL 470 CJ24', productoId: lata, enBultos: true, presentacionId: caja.id }),
      ]);
    });
  });

  describe('juntar fichas cargadas por separado', () => {
    it('el six-pack con su stock pasa a ser presentación de la lata: stock convertido, códigos, ficha vieja inactiva y bitácora', async () => {
      const lata = await crearProducto({ codigo: '7802100000005' });
      const seis = await crearProducto({ nombre: 'Cristal six-pack', precio: 6500, codigo: '7802100000012' });
      await http.post(`/inventario/stock/${lata}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await http.post(`/inventario/stock/${seis}/entrada`).send({ cantidad: 4, motivo: 'compra' });

      const respuesta = await http
        .post(`/productos/${seis}/juntar`)
        .send({ productoBaseId: lata, nombre: 'Six-pack', equivalencia: 6, paraVender: true, paraComprar: false });
      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ nombre: 'Six-pack', equivalencia: 6, precioDeVenta: 6500, codigo: '7802100000012' });

      expect(await stock(lata)).toBe(34);
      expect(await stock(seis)).toBe(0);
      const viejo = await producto(seis);
      expect(viejo).toMatchObject({ activo: false, codigo: null, codigosAlternativos: [] });
      expect((await producto(lata)).presentaciones.map((p) => p.codigo)).toEqual(['7802100000012']);

      const bitacora = (await http.get('/auditoria?que=producto.juntado')).body as { registros: Array<{ detalle: string }> };
      expect(bitacora.registros).toHaveLength(1);
      expect(bitacora.registros[0].detalle).toContain('Juntó "Cristal six-pack" en "Cristal lata 470" como "Six-pack"');

      // Y el kardex dice por qué se movió.
      const kardex = (await http.get(`/inventario/movimientos/${lata}`)).body as Array<{ motivo: string }>;
      expect(kardex.map((m) => m.motivo)).toContain('presentacion');
    });

    it('el SKU de la ficha vieja pasa a la base si no tiene, o se libera, y el Excel ya no toca la desactivada (revisión del 24-10)', async () => {
      const lata = await crearProducto();
      const seis = await crearProducto({ nombre: 'Cristal six-pack', precio: 6500, sku: 'CR-SIX' });
      expect((await http.post(`/productos/${seis}/juntar`).send({ productoBaseId: lata, equivalencia: 6, paraVender: true, paraComprar: false })).status).toBe(201);
      expect((await producto(seis)).sku).toBeNull();
      expect((await producto(lata)).sku).toBe('CR-SIX');
      const excel = await http.post('/productos/importar').send({ filas: [{ nombre: 'Cristal lata', precio: '1.300', sku: 'cr-six' }] });
      expect(excel.body).toMatchObject({ actualizados: 1, creados: 0 });
      expect((await producto(lata)).precio).toBe(1300);
      expect((await producto(seis)).precio).toBe(6500);

      // Si la base ya tiene SKU, el de la vieja se libera.
      const escudo = await crearProducto({ nombre: 'Escudo lata', sku: 'ES-LATA' });
      const caja = await crearProducto({ nombre: 'Escudo caja', precio: 24000, sku: 'ES-CAJA' });
      expect((await http.post(`/productos/${caja}/juntar`).send({ productoBaseId: escudo, equivalencia: 24, paraVender: true, paraComprar: true })).status).toBe(201);
      expect((await producto(caja)).sku).toBeNull();
      expect((await producto(escudo)).sku).toBe('ES-LATA');
    });

    it('no junta un producto consigo mismo', async () => {
      const lata = await crearProducto();
      const respuesta = await http
        .post(`/productos/${lata}/juntar`)
        .send({ productoBaseId: lata, equivalencia: 6, paraVender: true, paraComprar: false });
      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('NO_SE_PUEDE_JUNTAR');
    });
  });

  describe('el SKU', () => {
    it('se guarda en mayúsculas, es único por negocio y viaja en el listado', async () => {
      const lata = await crearProducto({ sku: 'cr-470' });
      expect((await producto(lata)).sku).toBe('CR-470');

      const repetido = await http.post('/productos').send({ nombre: 'Otra', precio: 1, tasaIva: '19', sku: 'CR-470' });
      expect(repetido.status).toBe(409);
      expect(repetido.body.code).toBe('SKU_DUPLICADO');

      const escudo = await crearProducto({ nombre: 'Escudo' });
      expect((await http.patch(`/productos/${escudo}`).send({ sku: 'ES-350' })).status).toBe(200);
      expect((await http.patch(`/productos/${escudo}`).send({ sku: 'cr-470' })).status).toBe(409);
      expect((await http.patch(`/productos/${escudo}`).send({ sku: null })).status).toBe(200);
      expect((await producto(escudo)).sku).toBeNull();
    });

    it('entra por el Excel y reconoce la fila la segunda vez', async () => {
      const primera = await http.post('/productos/importar').send({ filas: [{ nombre: 'Cristal 470', precio: '1.200', sku: 'CR-470' }] });
      expect(primera.body.creados).toBe(1);
      const segunda = await http.post('/productos/importar').send({ filas: [{ nombre: 'Cristal lata', precio: '1.300', sku: 'cr-470' }] });
      expect(segunda.body.actualizados).toBe(1);
      const lista = (await http.get('/productos')).body as Array<{ sku: string; precio: number }>;
      expect(lista).toEqual([expect.objectContaining({ sku: 'CR-470', precio: 1300 })]);
    });
  });

  describe('la migración', () => {
    it('pasa el bulto, el pack y la segunda unidad ya cargados a presentaciones, y volver a correrla no duplica', async () => {
      const id = await crearProducto({ nombre: 'Cerveza lata' });
      const dataSource = app.get(DataSource);
      // Lo que dejaba el código de antes: las columnas viejas llenas, sin presentaciones.
      await dataSource.query(
        `UPDATE "catalogo_productos"
            SET "presentacion" = 'Caja de 24', "unidades_por_bulto" = 24,
                "unidades_por_pack" = 6, "precio_pack" = 6500,
                "unidad_alternativa" = 'Caja de 24', "precio_unidad_alternativa" = 24000,
                "equivalencia_unidad_alternativa" = 24
          WHERE "id" = $1`,
        [id],
      );
      const queryRunner = dataSource.createQueryRunner();
      try {
        await new LasPresentacionesDelProducto1786200000000().up(queryRunner);
        await new LasPresentacionesDelProducto1786200000000().up(queryRunner);
      } finally {
        await queryRunner.release();
      }
      // En la tabla, no solo leídas de las columnas viejas: tres, no seis.
      const filas = await dataSource.query(
        `SELECT "origen" FROM "catalogo_producto_presentaciones" WHERE "producto_id" = $1 ORDER BY "orden"`,
        [id],
      );
      expect(filas.map((f: { origen: string }) => f.origen)).toEqual(['bulto', 'pack', 'alternativa']);

      const ficha = await producto(id);
      expect(ficha.presentaciones.map((p) => [p.nombre, p.equivalencia, p.precio, p.paraVender, p.paraComprar])).toEqual([
        ['Caja de 24', 24, null, false, true],
        ['Pack de 6', 6, 6500, true, false],
        // El nombre repetido se distingue, para que la ficha pueda guardarse.
        ['Caja de 24 (venta)', 24, 24000, true, false],
      ]);
      expect(ficha).toMatchObject({ unidadesPorBulto: 24, unidadesPorPack: 6, precioPack: 6500 });
      // Y la ficha la puede volver a guardar tal cual.
      const guardar = await http.put(`/productos/${id}/presentaciones`).send({
        presentaciones: ficha.presentaciones.map(({ id: pid, nombre, equivalencia, precio, paraVender, paraComprar }) => ({
          id: pid,
          nombre,
          equivalencia,
          precio,
          paraVender,
          paraComprar,
        })),
      });
      expect(guardar.status).toBe(200);
    });

    it('nombres que solo cambian en mayúsculas quedan distintos y la ficha se deja guardar (revisión del 24-10)', async () => {
      const id = await crearProducto({ nombre: 'Cerveza lata' });
      const dataSource = app.get(DataSource);
      // El bulto se llama "Pack de 6", hay un pack de 6 y la segunda unidad se
      // llama "pack de 6": antes quedaban "Pack de 6 (venta)" y "pack de 6 (venta)".
      await dataSource.query(
        `UPDATE "catalogo_productos"
            SET "presentacion" = 'Pack de 6', "unidades_por_bulto" = 6,
                "unidades_por_pack" = 6, "precio_pack" = 6500,
                "unidad_alternativa" = 'pack de 6', "precio_unidad_alternativa" = 6400,
                "equivalencia_unidad_alternativa" = 6
          WHERE "id" = $1`,
        [id],
      );
      const queryRunner = dataSource.createQueryRunner();
      try {
        await new LasPresentacionesDelProducto1786200000000().up(queryRunner);
      } finally {
        await queryRunner.release();
      }
      const ficha = await producto(id);
      const nombres = ficha.presentaciones.map((p) => p.nombre);
      expect(nombres).toEqual(['Pack de 6', 'Pack de 6 (venta)', 'pack de 6 (venta 2)']);
      expect(new Set(nombres.map((n) => n.toLowerCase())).size).toBe(3);
      const guardar = await http.put(`/productos/${id}/presentaciones`).send({
        presentaciones: ficha.presentaciones.map(({ id: pid, nombre, equivalencia, precio, paraVender, paraComprar }) => ({
          id: pid,
          nombre,
          equivalencia,
          precio,
          paraVender,
          paraComprar,
        })),
      });
      expect(guardar.status).toBe(200);
    });
  });
});
