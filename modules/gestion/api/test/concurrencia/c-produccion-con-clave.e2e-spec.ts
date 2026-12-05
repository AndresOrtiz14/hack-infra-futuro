/**
 * PAQUETE C · PRUEBA 11 DEL INFORME DE CONCURRENCIA.
 *
 * "Dos registros de producción del mismo producto en el mismo minuto, con ids
 * de carga distintos, entran los dos. Y dos con el mismo id de carga entran
 * una vez, informando 'ya estaba' y no 'registrado'. Hoy: el minuto colisiona
 * y el sistema miente en los dos casos."
 *
 * Y el mismo agujero en los movimientos manuales: entrada, salida y ajuste con
 * `claveIdempotencia`, contra el índice único parcial real de Postgres — los
 * dobles toques se disparan EN PARALELO de verdad (Promise.all sobre HTTP).
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
} from '../utils/app-de-pruebas';

describe('Concurrencia C · la producción no se corta al minuto, y lo manual lleva clave', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function crearProducto(nombre = 'Marraqueta'): Promise<string> {
    const respuesta = await http.post('/productos').send({ nombre, precio: 500, tasaIva: '19' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  const saldoDe = async (productoId: string): Promise<number> => {
    const respuesta = await http.get(`/inventario/stock/${productoId}`);
    return Number(respuesta.body.cantidad);
  };

  const movimientosCon = async (patron: string): Promise<number> => {
    const filas = await dataSource.query(
      `SELECT count(*)::int AS n FROM inventario_movimientos WHERE referencia_id LIKE $1`,
      [patron],
    );
    return filas[0].n;
  };

  describe('producción', () => {
    it('dos horneadas del mismo producto en el mismo minuto, con claves DISTINTAS, entran las dos', async () => {
      // Las 20 marraquetas y las 10 de la bandeja mal contada, cuarenta
      // segundos después. Antes la referencia era la fecha al minuto: la
      // segunda se descartaba como duplicado y la pantalla decía "registrado".
      const pan = await crearProducto();

      const primera = await http
        .post('/inventario/produccion')
        .send({ items: [{ productoId: pan, cantidad: 20 }], claveIdempotencia: 'carga-aaaa-0001' });
      const segunda = await http
        .post('/inventario/produccion')
        .send({ items: [{ productoId: pan, cantidad: 10 }], claveIdempotencia: 'carga-bbbb-0002' });

      expect(primera.body).toMatchObject({ registrados: 1, yaEstaban: 0 });
      expect(segunda.body).toMatchObject({ registrados: 1, yaEstaban: 0 });
      expect(await saldoDe(pan)).toBe(30);
    });

    it('la MISMA clave disparada dos veces EN PARALELO entra una: la otra dice "ya estaba", no "registrado"', async () => {
      const pan = await crearProducto();
      const carga = { items: [{ productoId: pan, cantidad: 20 }], claveIdempotencia: 'carga-cccc-0003' };

      // El doble toque real: dos requests idénticas compitiendo contra la
      // misma ficha. El candado de la fila serializa; la que llega segunda ve
      // la referencia adentro del lock y sale por "ya estaba".
      const [una, otra] = await Promise.all([
        http.post('/inventario/produccion').send(carga),
        http.post('/inventario/produccion').send(carga),
      ]);

      expect(una.status).toBe(201);
      expect(otra.status).toBe(201);
      expect(una.body.registrados + otra.body.registrados).toBe(1);
      expect(una.body.yaEstaban + otra.body.yaEstaban).toBe(1);
      expect(await saldoDe(pan)).toBe(20);
      expect(await movimientosCon('produccion:carga-cccc-0003%')).toBe(1);
    });

    it('el reintento secuencial de la misma carga responde "ya estaba" y no vuelve a sumar', async () => {
      const pan = await crearProducto();
      const carga = { items: [{ productoId: pan, cantidad: 20 }], claveIdempotencia: 'carga-dddd-0004' };

      await http.post('/inventario/produccion').send(carga);
      const reintento = await http.post('/inventario/produccion').send(carga);

      // La mentira del hallazgo: antes esto respondía registrados: 1.
      expect(reintento.body).toMatchObject({ registrados: 0, yaEstaban: 1 });
      expect(await saldoDe(pan)).toBe(20);
    });
  });

  describe('movimientos manuales con clave', () => {
    it('la merma con doble toque descuenta UNA vez: dos POST paralelos con la misma clave', async () => {
      // Los 5 kg de tomate podrido con el wifi yendo y viniendo: antes salían
      // 10 kg y el informe de pérdidas cerraba con una merma inventada.
      const tomate = await crearProducto('Tomate');
      await http.post(`/inventario/stock/${tomate}/entrada`).send({ cantidad: 20, motivo: 'compra' });

      const merma = { cantidad: 5, motivo: 'merma', claveIdempotencia: 'merma-2026-0001' };
      const [una, otra] = await Promise.all([
        http.post(`/inventario/stock/${tomate}/salida`).send(merma),
        http.post(`/inventario/stock/${tomate}/salida`).send(merma),
      ]);

      expect(una.status).toBe(201);
      expect(otra.status).toBe(201);
      expect(await saldoDe(tomate)).toBe(15);
      expect(await movimientosCon('salida-manual:merma-2026-0001')).toBe(1);
    });

    it('la carga de mercadería con doble toque suma UNA vez', async () => {
      const harina = await crearProducto('Harina');

      const carga = { cantidad: 25, motivo: 'compra', claveIdempotencia: 'entrada-2026-0001' };
      await Promise.all([
        http.post(`/inventario/stock/${harina}/entrada`).send(carga),
        http.post(`/inventario/stock/${harina}/entrada`).send(carga),
      ]);

      expect(await saldoDe(harina)).toBe(25);
      expect(await movimientosCon('entrada-manual:entrada-2026-0001')).toBe(1);
    });

    it('el ajuste con doble toque aplica UNA vez, y la clave no se cruza entre operaciones', async () => {
      const azucar = await crearProducto('Azúcar');
      await http.post(`/inventario/stock/${azucar}/entrada`).send({ cantidad: 10, motivo: 'compra' });

      const conteo = { cantidadNueva: 8, claveIdempotencia: 'conteo-2026-0001' };
      const [una, otra] = await Promise.all([
        http.post(`/inventario/stock/${azucar}/ajuste`).send(conteo),
        http.post(`/inventario/stock/${azucar}/ajuste`).send(conteo),
      ]);
      expect(una.status).toBe(201);
      expect(otra.status).toBe(201);
      expect(await saldoDe(azucar)).toBe(8);
      expect(await movimientosCon('ajuste-manual:conteo-2026-0001')).toBe(1);

      // La MISMA clave usada después en una salida NO se descarta como "ya
      // estaba" del ajuste: el prefijo por operación las separa.
      const salida = await http
        .post(`/inventario/stock/${azucar}/salida`)
        .send({ cantidad: 3, motivo: 'merma', claveIdempotencia: 'conteo-2026-0001' });
      expect(salida.status).toBe(201);
      expect(await saldoDe(azucar)).toBe(5);
    });

    it('sin clave, lo manual sigue funcionando exactamente como antes (nunca idempotente)', async () => {
      const arroz = await crearProducto('Arroz');
      await http.post(`/inventario/stock/${arroz}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      await http.post(`/inventario/stock/${arroz}/entrada`).send({ cantidad: 10, motivo: 'compra' });
      expect(await saldoDe(arroz)).toBe(20);
    });
  });
});
