/**
 * PAQUETE H · LOS HALLAZGOS DE STOCK DE LA REVISIÓN ADVERSARIA DEL 25-08,
 * contra Postgres real.
 *
 * Los tres son de la misma familia —una reentrega que llega tarde, o dos veces,
 * y encuentra el mundo distinto de como lo dejó— y ninguno se ve con los tests
 * que ya existían, porque todos ellos prueban la reentrega inmediata sobre un
 * negocio que nadie tocó en el medio:
 *
 *  1. La ponderación "sin cambio" no dejaba marca. La compra al MISMO precio
 *     del costo vigente (mismo proveedor, misma lista: el caso más común) salía
 *     sin escribir el renglón que es la marca de idempotencia, y su reentrega
 *     tardía volvía a ponderar sobre un costo que otra compra ya había movido.
 *  2. El reintento tardío mezclaba épocas: saldo previo histórico contra costo
 *     actual, y las unidades de la compra del medio desaparecían del divisor.
 *  3. La producción SIN clave volvió a ser vulnerable al doble toque. Desde el
 *     29-11-2026 la clave de carga es obligatoria: sin ella no se anota.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_h \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/h-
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
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RegistrarEntradaStockUseCase } from '@modules/inventario/application/registrar-entrada-stock.use-case';
import { StockRepository } from '@modules/inventario/domain/repositories/stock.repository';
import { MotivoMovimiento } from '@modules/inventario/domain/value-objects/motivo-movimiento.vo';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';

describe('Concurrencia H · el costo que vuelve tarde, y la horneada que se toca dos veces', () => {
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

  const enContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.runEn(SUCURSAL_ID_PRUEBA, fn));

  async function crearProducto(nombre: string): Promise<string> {
    const respuesta = await http.post('/productos').send({ nombre, precio: 2000, tasaIva: '19' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  const costoDe = async (productoId: string): Promise<number | null> => {
    const [fila] = await dataSource.query(`SELECT costo FROM catalogo_productos WHERE id = $1`, [
      productoId,
    ]);
    return fila.costo === null ? null : Number(fila.costo);
  };

  const saldoDe = async (productoId: string): Promise<number> =>
    Number((await http.get(`/inventario/stock/${productoId}`)).body.cantidad);

  /** Un renglon del historial de costos, tal como lo devuelve la consulta. */
  interface RenglonDeHistorial {
    referencia_id: string | null;
    costo_anterior: number | null;
    costo_nuevo: number;
    sin_cambio: boolean;
  }

  const historialDe = async (productoId: string): Promise<RenglonDeHistorial[]> =>
    (await dataSource.query(
      `SELECT referencia_id, costo_anterior, costo_nuevo, sin_cambio
         FROM catalogo_historial_costos WHERE producto_id = $1 ORDER BY fecha`,
      [productoId],
    )) as RenglonDeHistorial[];

  /** Producto con costo y saldo ya cargados, como el que lleva meses andando. */
  async function productoConCostoYStock(
    nombre: string,
    costo: number | null,
    stock: number,
  ): Promise<string> {
    const id = await crearProducto(nombre);
    if (costo !== null) {
      await dataSource.query(`UPDATE catalogo_productos SET costo = $1 WHERE id = $2`, [costo, id]);
    }
    if (stock > 0) {
      await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad: stock, motivo: 'compra' });
    }
    return id;
  }

  describe('H1 · la ponderación que no movió el costo igual deja su marca', () => {
    it('la compra al MISMO precio escribe su renglón, marcado como sin cambio', async () => {
      const harina = await productoConCostoYStock('Harina', 600, 5);
      const entrada = app.get(RegistrarEntradaStockUseCase);

      // 10 kilos a $600, que es exactamente el costo que ya tenía.
      await enContexto(() =>
        entrada.execute({
          productoId: harina,
          cantidad: 10,
          motivo: 'compra',
          referenciaId: 'compra:f-igual:0',
          precioUnitarioNeto: 600,
        }),
      );

      expect(await costoDe(harina)).toBe(600);
      const historial = await historialDe(harina);
      expect(historial).toHaveLength(1);
      expect(historial[0]).toMatchObject({
        referencia_id: 'compra:f-igual:0',
        costo_anterior: 600,
        costo_nuevo: 600,
        // La marca del sistema, no un cambio para mostrarle al comerciante.
        sin_cambio: true,
      });
    });

    it('LA ESCENA DE LOS TRES TIEMPOS: F1 al mismo precio, F2 mueve el costo, y la reentrega tardía de F1 no lo pisa', async () => {
      const harina = await productoConCostoYStock('Harina', 600, 5);
      const entrada = app.get(RegistrarEntradaStockUseCase);
      const f1 = {
        productoId: harina,
        cantidad: 10,
        motivo: 'compra',
        referenciaId: 'compra:f1:0',
        precioUnitarioNeto: 600,
      };

      // 1. F1 entra al mismo precio de siempre: el costo no se mueve.
      await enContexto(() => entrada.execute(f1));
      expect(await costoDe(harina)).toBe(600);

      // 2. Otra factura, más cara, sí lo mueve. (15 * 600 + 5000) / 20 = 700
      await enContexto(() =>
        entrada.execute({
          productoId: harina,
          cantidad: 5,
          motivo: 'compra',
          referenciaId: 'compra:f2:0',
          precioUnitarioNeto: 1000,
        }),
      );
      expect(await costoDe(harina)).toBe(700);

      // 3. El buzón reentrega F1: su evento había quedado pendiente porque otra
      //    línea de la misma factura falló, y la marca de publicado del buzón es
      //    por EVENTO, así que el reintento vuelve a correr esta línea también.
      const reentrega = await enContexto(() => entrada.execute(f1));

      expect(reentrega).toBe('ya-estaba');
      // Sin la marca, esto reponderaba con el precio viejo de F1 contra el costo
      // nuevo y el costo retrocedía. Las unidades de F1 ya están adentro del
      // saldo con el que ponderó F2: contarlas de nuevo es contarlas dos veces.
      expect(await costoDe(harina)).toBe(700);
      expect(await saldoDe(harina)).toBe(20);
      // Y el historial visible sigue teniendo UN solo cambio de verdad.
      const cambios = (await historialDe(harina)).filter((h) => !h.sin_cambio);
      expect(cambios.map((c) => c.costo_nuevo)).toEqual([700]);
    });
  });

  describe('H2 · el reintento tardío no pondera con el saldo de otra época', () => {
    it('E1 cae antes de ponderar, E2 corre entera, y el reintento de E1 cuenta LAS DOS compras', async () => {
      // Producto sin costo cargado: la primera compra lo fija.
      const levadura = await productoConCostoYStock('Levadura', null, 0);
      const stocks = app.get(StockRepository);
      const entrada = app.get(RegistrarEntradaStockUseCase);

      // 1. E1: 10 a $100. Se simula la caída aplicando SOLO el movimiento, que
      //    es lo que quedaba commiteado cuando el proceso moría.
      await enContexto(() =>
        stocks.aplicarMovimientoAtomico(UniqueEntityId.desde(levadura), 'compra:e1:0', (stock) =>
          stock.registrarEntrada(10, MotivoMovimiento.desdeCodigo('compra'), 'compra:e1:0'),
        ),
      );
      expect(await costoDe(levadura)).toBeNull();
      expect(await saldoDe(levadura)).toBe(10);

      // 2. E2: 10 a $200, entera. Su saldo previo incluye las unidades de E1,
      //    que todavía no están valorizadas: el costo queda en $200.
      await enContexto(() =>
        entrada.execute({
          productoId: levadura,
          cantidad: 10,
          motivo: 'compra',
          referenciaId: 'compra:e2:0',
          precioUnitarioNeto: 200,
        }),
      );
      expect(await costoDe(levadura)).toBe(200);

      // 3. El buzón reentrega E1, tarde.
      const reintento = await enContexto(() =>
        entrada.execute({
          productoId: levadura,
          cantidad: 10,
          motivo: 'compra',
          referenciaId: 'compra:e1:0',
          precioUnitarioNeto: 100,
        }),
      );

      expect(reintento).toBe('ya-estaba');
      expect(await saldoDe(levadura)).toBe(20);
      // (10 * 200 + 1000) / 20 = 150. Con el saldo previo HISTÓRICO de E1 (0),
      // la cuenta decía "no hay con qué promediar" y el costo quedaba en $100:
      // las diez unidades de E2 se caían del divisor.
      expect(await costoDe(levadura)).toBe(150);
    });
  });

  describe('H3 · la horneada exige su clave de carga, y la misma clave no se anota dos veces', () => {
    it('sin clave no se anota nada: la carga se rechaza entera', async () => {
      // Antes, sin clave, el servidor armaba la identidad con el contenido y
      // el minuto: dos envíos iguales que caían en minutos distintos (con la
      // máquina cargada pasó en esta misma prueba) eran dos horneadas, con los
      // insumos de la receta descontados dos veces (29-11-2026).
      const pan = await crearProducto('Marraqueta');

      const sinClave = await http.post('/inventario/produccion').send({ items: [{ productoId: pan, cantidad: 20 }] });

      expect(sinClave.status).toBe(409);
      expect(sinClave.body).toMatchObject({ code: 'PRODUCCION_SIN_CLAVE' });
      expect(await saldoDe(pan)).toBe(0);
    });

    it('los dos POST EN PARALELO con la misma clave anotan UNA horneada: el candado de la ficha los serializa', async () => {
      const pan = await crearProducto('Hallulla');
      const carga = { items: [{ productoId: pan, cantidad: 12 }], claveIdempotencia: 'carga-h3-paralelo' };

      const [una, otra] = await Promise.all([
        http.post('/inventario/produccion').send(carga),
        http.post('/inventario/produccion').send(carga),
      ]);

      expect(una.status).toBe(201);
      expect(otra.status).toBe(201);
      expect(una.body.registrados + otra.body.registrados).toBe(1);
      expect(una.body.yaEstaban + otra.body.yaEstaban).toBe(1);
      expect(await saldoDe(pan)).toBe(12);
    });

    it('la bandeja corregida SIGUE entrando: otra clave es otra carga', async () => {
      const pan = await crearProducto('Dobladita');
      await http
        .post('/inventario/produccion')
        .send({ items: [{ productoId: pan, cantidad: 20 }], claveIdempotencia: 'carga-h3-primera' });
      const correccion = await http
        .post('/inventario/produccion')
        .send({ items: [{ productoId: pan, cantidad: 10 }], claveIdempotencia: 'carga-h3-correccion' });

      expect(correccion.body).toMatchObject({ registrados: 1, yaEstaban: 0 });
      expect(await saldoDe(pan)).toBe(30);
    });

    it('dos renglones del MISMO producto en una carga entran los dos, y el reintento del lote sigue sin duplicar', async () => {
      // La bandeja grande y la chica, anotadas por separado en la misma
      // horneada: sin el índice de línea compartían referencia entre sí y la
      // segunda se descartaba como duplicada de la primera.
      const pan = await crearProducto('Baguette');
      const carga = {
        items: [
          { productoId: pan, cantidad: 20 },
          { productoId: pan, cantidad: 12 },
        ],
        claveIdempotencia: 'carga-h3-0001',
      };

      const primera = await http.post('/inventario/produccion').send(carga);
      expect(primera.body).toMatchObject({ registrados: 2, yaEstaban: 0 });
      expect(await saldoDe(pan)).toBe(32);

      const reintento = await http.post('/inventario/produccion').send(carga);
      expect(reintento.body).toMatchObject({ registrados: 0, yaEstaban: 2 });
      expect(await saldoDe(pan)).toBe(32);
    });
  });
  describe('H4 · el costo del producto con receta sigue al de sus insumos (29-11-2026)', () => {
    it('sube la harina en una compra y, al pasar el buzón, el pan cuesta lo nuevo', async () => {
      // Antes el costo del pan se escribía solo al guardar la receta: subía la
      // harina y Productos y Reportes seguían con el costo viejo.
      const harina = await productoConCostoYStock('Harina', 600, 5);
      const pan = await crearProducto('Pan amasado');
      const receta = await http.put(`/productos/${pan}/receta`).send({ insumos: [{ insumoId: harina, cantidad: 0.5 }] });
      expect(receta.status).toBe(200);
      expect(await costoDe(pan)).toBe(300);

      // 5 a $1.000 sobre 5 a $600: la harina queda en $800.
      await enContexto(() =>
        app.get(RegistrarEntradaStockUseCase).execute({
          productoId: harina,
          cantidad: 5,
          motivo: 'compra',
          referenciaId: 'compra:h4:0',
          precioUnitarioNeto: 1000,
        }),
      );
      expect(await costoDe(harina)).toBe(800);
      // El aviso va solo por el buzón, que deja pasar un minuto por si llegó por
      // el camino rápido: acá se lo adelanta.
      await dataSource.query(
        `UPDATE outbox_events SET created_at = now() - interval '1 hour'
          WHERE event_name = 'producto.costo-actualizado' AND published_at IS NULL`,
      );
      await app.get(ProcesarOutboxPendienteUseCase).execute(50);

      expect(await costoDe(pan)).toBe(400);
      // El aviso de la compra no duplica su renglón del historial.
      expect((await historialDe(harina)).filter((h) => !h.sin_cambio)).toHaveLength(1);
    });
  });
});
