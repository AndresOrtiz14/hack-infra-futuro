/**
 * PAQUETE C · LOS TRES HALLAZGOS RESTANTES DEL STOCK, contra Postgres real.
 *
 * - El stock mínimo no pisa el saldo: la venta que cae en el medio del PATCH
 *   no desaparece (hallazgo P2 del informe).
 * - El costo ponderado corre bajo el candado del producto con su propia marca:
 *   dos facturas a la vez no se pisan, la reentrega no pondera dos veces, y el
 *   reintento de una compra caída entre el movimiento y el costo LO COMPLETA
 *   (la escena determinística del hallazgo).
 * - La compra cargada sin local elegido se rechaza al guardar con un error de
 *   negocio claro, en vez de fallar tres saltos después en un proceso de fondo.
 */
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
} from '../utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RegistrarEntradaStockUseCase } from '@modules/inventario/application/registrar-entrada-stock.use-case';
import { StockRepository } from '@modules/inventario/domain/repositories/stock.repository';
import { MotivoMovimiento } from '@modules/inventario/domain/value-objects/motivo-movimiento.vo';

describe('Concurrencia C · mínimo, costo y compra sin local', () => {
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

  async function crearProducto(nombre = 'Coca-Cola 1,5L'): Promise<string> {
    const respuesta = await http.post('/productos').send({ nombre, precio: 2000, tasaIva: '19' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  const fichaDe = async (productoId: string) => {
    const respuesta = await http.get(`/inventario/stock/${productoId}`);
    return respuesta.body as { cantidad: number; stockMinimo: number };
  };

  const enContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    TenantContext.run(TENANT_ID_PRUEBA, () => SucursalContext.runEn(SUCURSAL_ID_PRUEBA, fn));

  describe('el stock mínimo no pisa el saldo', () => {
    it('cambiar el mínimo mientras la caja vende deja el saldo de la VENTA, no el de antes', async () => {
      // La escena del hallazgo: el dueño le pone mínimo 10 a la Coca mientras
      // la caja vende tres. Antes, el PATCH reescribía la ficha entera con el
      // saldo leído sin lock: las tres botellas vendidas reaparecían y el
      // kardex quedaba desmintiendo a la ficha.
      const coca = await crearProducto();
      await http.post(`/inventario/stock/${coca}/entrada`).send({ cantidad: 40, motivo: 'compra' });

      const [minimo, venta] = await Promise.all([
        http.patch(`/inventario/stock/${coca}/minimo`).send({ stockMinimo: 10 }),
        http.post(`/inventario/stock/${coca}/salida`).send({ cantidad: 3, motivo: 'venta' }),
      ]);
      expect(minimo.status).toBe(200);
      expect(venta.status).toBe(201);

      const ficha = await fichaDe(coca);
      expect(ficha.cantidad).toBe(37);
      expect(ficha.stockMinimo).toBe(10);

      // Y el libro y la ficha dicen LO MISMO: el último movimiento dejó el
      // saldo resultante que la ficha muestra.
      const [ultimo] = await dataSource.query(
        `SELECT cantidad_resultante::float AS saldo FROM inventario_movimientos
          WHERE producto_id = $1 ORDER BY fecha DESC LIMIT 1`,
        [coca],
      );
      expect(ultimo.saldo).toBe(37);
    });
  });

  describe('el costo ponderado bajo el candado, con su marca', () => {
    const costoDe = async (productoId: string): Promise<number | null> => {
      const [fila] = await dataSource.query(`SELECT costo FROM catalogo_productos WHERE id = $1`, [
        productoId,
      ]);
      return fila.costo === null ? null : Number(fila.costo);
    };

    async function productoConCostoYStock(costo: number, stock: number): Promise<string> {
      const id = await crearProducto('Harina');
      await dataSource.query(`UPDATE catalogo_productos SET costo = $1 WHERE id = $2`, [costo, id]);
      await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad: stock, motivo: 'compra' });
      return id;
    }

    it('dos facturas del mismo producto cargadas A LA VEZ ponderan las dos: ninguna pisa a la otra', async () => {
      // Saldo 5 a $600. Entran 10 por $8.000 y 5 por $5.000, en paralelo.
      // Según cuál pondere primero el resultado es $800 o $767 (el saldo
      // previo de cada una es el de SU movimiento, y las ponderaciones pueden
      // correr invertidas respecto de los movimientos) — los DOS números
      // cuentan las dos facturas. Lo que no puede pasar es lo de antes: la
      // escritura sin lock perdía una entera, y quedaba $733 o $700.
      const harina = await productoConCostoYStock(600, 5);
      const entrada = app.get(RegistrarEntradaStockUseCase);

      await Promise.all([
        enContexto(() =>
          entrada.execute({
            productoId: harina,
            cantidad: 10,
            motivo: 'compra',
            referenciaId: 'compra:f-uno:0',
            precioUnitarioNeto: 800,
          }),
        ),
        enContexto(() =>
          entrada.execute({
            productoId: harina,
            cantidad: 5,
            motivo: 'compra',
            referenciaId: 'compra:f-dos:0',
            precioUnitarioNeto: 1000,
          }),
        ),
      ]);

      expect([767, 800]).toContain(await costoDe(harina));
      const marcas = await dataSource.query(
        `SELECT count(*)::int AS n FROM catalogo_historial_costos WHERE referencia_id IS NOT NULL`,
      );
      expect(marcas[0].n).toBe(2);
    });

    it('la reentrega de la misma compra NO pondera dos veces: la marca la reconoce', async () => {
      const harina = await productoConCostoYStock(600, 5);
      const entrada = app.get(RegistrarEntradaStockUseCase);
      const compra = {
        productoId: harina,
        cantidad: 10,
        motivo: 'compra',
        referenciaId: 'compra:f-tres:0',
        precioUnitarioNeto: 800,
      };

      await enContexto(() => entrada.execute(compra));
      // (5*600 + 8000) / 15 = 733
      expect(await costoDe(harina)).toBe(733);

      // El outbox reentrega el mismo evento: el movimiento sale por "ya
      // estaba" Y la ponderación, que ya corrió, no vuelve a correr.
      const resultado = await enContexto(() => entrada.execute(compra));
      expect(resultado).toBe('ya-estaba');
      expect(await costoDe(harina)).toBe(733);
      expect((await fichaDe(harina)).cantidad).toBe(15);
    });

    it('la escena determinística del hallazgo: el proceso cae entre el movimiento y el costo, y el REINTENTO lo completa', async () => {
      // Se simula la caída aplicando SOLO el movimiento (lo que quedaba
      // commiteado cuando el proceso moría): la mercadería entró, el costo no
      // se tocó. Antes, la reentrega salía por "ya-aplicado" ANTES de llegar
      // al recálculo, y el costo no se recuperaba NUNCA.
      const harina = await productoConCostoYStock(600, 5);
      const stocks = app.get(StockRepository);
      await enContexto(async () => {
        await stocks.aplicarMovimientoAtomico(
          UniqueEntityId.desde(harina),
          'compra:f-caida:0',
          (stock) => stock.registrarEntrada(10, MotivoMovimiento.desdeCodigo('compra'), 'compra:f-caida:0'),
        );
      });
      expect(await costoDe(harina)).toBe(600); // el costo quedó sin recalcular
      expect((await fichaDe(harina)).cantidad).toBe(15); // la mercadería sí entró

      // La reentrega del evento, con los mismos datos de la compra.
      const entrada = app.get(RegistrarEntradaStockUseCase);
      const resultado = await enContexto(() =>
        entrada.execute({
          productoId: harina,
          cantidad: 10,
          motivo: 'compra',
          referenciaId: 'compra:f-caida:0',
          precioUnitarioNeto: 800,
        }),
      );

      expect(resultado).toBe('ya-estaba');
      expect((await fichaDe(harina)).cantidad).toBe(15); // sin duplicar stock
      expect(await costoDe(harina)).toBe(733); // y el costo POR FIN se recalculó
    });
  });

  describe('la compra consolidada no entra al limbo', () => {
    it('cargar la factura sin local elegido responde el error de negocio claro, y NO guarda nada', async () => {
      // El dueño multi-local parado en "Todos los locales". Antes la factura
      // se guardaba con su evento sin local: el poller no abría scope y la
      // entrada de stock reventaba para siempre en un proceso de fondo — la
      // mercadería no entraba nunca y la pantalla no decía nada.
      const proveedor = await http.post('/proveedores').send({ nombre: 'Distribuidora Los Andes' });
      const productoId = await crearProducto('Caja de tomates');

      // Una request SIN X-Sucursal: exactamente lo que manda el front en el
      // consolidado, o un cliente de la API que no eligió local.
      const token = firmarTokenDePruebas(entorno.tenantId);
      const respuesta = await request(app.getHttpServer())
        .post('/facturas-compra')
        .set('X-Tenant', entorno.tenantId)
        .set('Authorization', `Bearer ${token}`)
        .send({
          proveedorId: proveedor.body.id,
          fecha: '2026-08-25T00:00:00.000Z',
          tipoDocumento: 'sin_documento',
          items: [
            {
              productoId,
              descripcion: 'Caja de tomates',
              cantidad: 5,
              precioUnitario: 10000,
              tasaIva: '19',
            },
          ],
        });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('SIN_SUCURSAL_ACTIVA');
      expect(respuesta.body.message).toContain('local');

      // Nada quedó a medias: ni la factura, ni el evento que iba a girar para
      // siempre en el buzón.
      const [facturas] = await dataSource.query(`SELECT count(*)::int AS n FROM compras_facturas`);
      expect(facturas.n).toBe(0);
      const [eventos] = await dataSource.query(
        `SELECT count(*)::int AS n FROM outbox_events WHERE event_name = 'compra.ingresada'`,
      );
      expect(eventos.n).toBe(0);
    });

    it('con el local elegido, la misma factura entra y mueve el stock como siempre', async () => {
      const proveedor = await http.post('/proveedores').send({ nombre: 'Distribuidora Los Andes' });
      const productoId = await crearProducto('Caja de tomates');

      const respuesta = await http.post('/facturas-compra').send({
        proveedorId: proveedor.body.id,
        fecha: '2026-08-25T00:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [
          { productoId, descripcion: 'Caja de tomates', cantidad: 5, precioUnitario: 10000, tasaIva: '19' },
        ],
      });

      expect(respuesta.status).toBe(201);
      expect((await fichaDe(productoId)).cantidad).toBe(5);
    });
  });
});
