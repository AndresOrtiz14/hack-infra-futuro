/**
 * PAQUETE C · PRUEBA 10 DEL INFORME DE CONCURRENCIA.
 *
 * "Una receta con un insumo que explota a 0,000 descuenta todos los insumos o
 * ninguno, y el evento queda pendiente para reintentar. Hoy: descuenta los
 * primeros y se traga el error."
 *
 * Corre contra Postgres real (base propia vía DATABASE_URL_TEST): lo que se
 * prueba acá son TRANSACCIONES, no lógica en memoria — el lote todo-o-nada de
 * `aplicarMovimientosAtomicos`, y que el fallo definitivo termina FRACASADO en
 * el buzón con su motivo, en vez de girar para siempre o (peor) marcarse como
 * publicado con el descuento a medias.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, IsNull, Not } from 'typeorm';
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
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { OutboxEventOrmEntity } from '@shared/infrastructure/outbox/outbox-event.orm-entity';
import { RegistrarSalidasStockUseCase } from '@modules/inventario/application/registrar-salidas-stock.use-case';

describe('Concurrencia C · la receta descuenta todo o nada', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
    // El poller no levanta filas más frescas que el margen del camino rápido;
    // en el test no hay camino rápido compitiendo y no hay tiempo que esperar.
    process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG = '0';
  });

  beforeEach(async () => {
    await limpiarTablas(app);
  });

  afterAll(async () => {
    delete process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG;
    await cerrarApp(app);
  });

  async function crearProducto(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/productos').send({
      nombre: 'Producto de prueba',
      precio: 1000,
      tasaIva: '19',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  async function insumoConStock(nombre: string, cantidad: number, unidad = 'kg'): Promise<string> {
    const id = await crearProducto({ nombre, unidad });
    await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad, motivo: 'compra' });
    return id;
  }

  const saldoDe = async (productoId: string): Promise<number> => {
    const respuesta = await http.get(`/inventario/stock/${productoId}`);
    return Number(respuesta.body.cantidad);
  };

  const enContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.runEn(SUCURSAL_ID_PRUEBA, fn));

  it('la pizca que explota a 0,000 no revienta el plato: el resto de la receta baja entero', async () => {
    // 20 g de harina y 0,3 g de azafrán por marraqueta. Producida UNA, el
    // azafrán explota a 0,0003 kg -> 0,000: antes ese renglón reventaba con la
    // harina ya descontada (o nada descontado, según el orden), en CADA plato.
    const harina = await insumoConStock('Harina', 50);
    const azafran = await insumoConStock('Azafrán', 1);
    const pan = await crearProducto({ nombre: 'Marraqueta' });
    const receta = await http.put(`/productos/${pan}/receta`).send({
      insumos: [
        { insumoId: harina, cantidad: 20, unidad: 'g' },
        { insumoId: azafran, cantidad: 0.3, unidad: 'g' },
      ],
    });
    expect(receta.status).toBe(200);

    const respuesta = await http
      .post('/inventario/produccion')
      .send({ items: [{ productoId: pan, cantidad: 1 }], claveIdempotencia: 'horneada-0001' });
    expect(respuesta.status).toBe(201);
    expect(respuesta.body.registrados).toBe(1);

    // La producción entró, la harina bajó, el azafrán se salteó con aviso.
    expect(await saldoDe(pan)).toBe(1);
    expect(await saldoDe(harina)).toBeCloseTo(49.98, 3);
    expect(await saldoDe(azafran)).toBe(1);
  });

  it('todo o nada contra Postgres: si un renglón del lote revienta, NINGÚN insumo queda descontado', async () => {
    const pan = await insumoConStock('Pan', 10);
    const carne = await insumoConStock('Carne', 8);
    const lote = app.get(RegistrarSalidasStockUseCase);

    // El segundo renglón lleva una cantidad imposible (NaN): el dominio lo
    // rechaza DESPUÉS de que el primero ya se aplicó dentro de la transacción.
    // Sin el lote atómico, el pan quedaba descontado y la carne no.
    await expect(
      enContexto(() =>
        lote.execute({
          salidas: [
            { productoId: pan, cantidad: 2, referenciaId: 'receta:c10:pan' },
            { productoId: carne, cantidad: Number.NaN, referenciaId: 'receta:c10:carne' },
          ],
          motivo: 'receta',
          permitirNegativo: true,
        }),
      ),
    ).rejects.toThrow();

    // Nada salió, y tampoco quedó ninguna marca a medias: el reintento del
    // lote corregido puede entrar completo.
    expect(await saldoDe(pan)).toBe(10);
    expect(await saldoDe(carne)).toBe(8);
    const marcas = await dataSource.query(
      `SELECT count(*)::int AS n FROM inventario_movimientos WHERE referencia_id LIKE 'receta:c10:%'`,
    );
    expect(marcas[0].n).toBe(0);
  });

  it('el descuento que no puede tener éxito FRACASA con motivo en el buzón: no gira para siempre ni se marca publicado', async () => {
    // Una receta imposible: gramos contra litros no se convierte sin densidad,
    // y eso no lo arregla ningún reintento. Antes el handler se tragaba el
    // error y el poller marcaba el evento como publicado: el descuento a
    // medias no se recuperaba nunca.
    //
    // Desde el 19-10 una receta así no se puede GUARDAR (se revisa al guardar),
    // así que se arma como pasa con las viejas: la receta se guardó bien, en
    // ml contra litros, y después alguien cambió el insumo a kilos.
    const aceite = await insumoConStock('Aceite', 10, 'lt');
    const pan = await crearProducto({ nombre: 'Marraqueta' });
    const guardada = await http.put(`/productos/${pan}/receta`).send({
      insumos: [{ insumoId: aceite, cantidad: 20, unidad: 'ml' }],
    });
    expect(guardada.status).toBe(200);
    expect((await http.patch(`/productos/${aceite}`).send({ unidad: 'kg' })).status).toBe(200);

    // El camino rápido traga el error a propósito (la horneada no se frena),
    // pero la fila del evento tiene que quedar PENDIENTE, no publicada.
    const respuesta = await http
      .post('/inventario/produccion')
      .send({ items: [{ productoId: pan, cantidad: 5 }], claveIdempotencia: 'horneada-0002' });
    expect(respuesta.status).toBe(201);
    expect(await saldoDe(pan)).toBe(5);

    const outbox = dataSource.getRepository(OutboxEventOrmEntity);
    const pendiente = await outbox.findOne({
      where: { eventName: 'stock.ajustado', publishedAt: IsNull() },
    });
    expect(pendiente).not.toBeNull();

    // El poller redespacha: el handler lanza ErrorDefinitivoDeEvento y la fila
    // sale del lote FRACASADA en su primer intento, con el motivo escrito para
    // la bandeja — no diez reintentos de algo que nunca va a funcionar.
    const corrida = await app.get(ProcesarOutboxPendienteUseCase).execute(50);
    expect(corrida.fracasados).toBeGreaterThanOrEqual(1);

    const fracasada = await outbox.findOne({
      where: { eventName: 'stock.ajustado', fracasadoEn: Not(IsNull()) },
    });
    expect(fracasada).not.toBeNull();
    expect(fracasada!.attempts).toBe(1);
    expect(fracasada!.lastError).toContain('no lo va a arreglar');
  });
});
