/**
 * G · LA REVERSA QUE REPARA DE MÁS, Y LA CUENTA CREADA DOS VECES.
 *
 * Dos hallazgos de la revisión adversaria sobre `feat/regularizar-concurrencia`:
 *
 * 1. `revertir()` verificaba sus propias dos mitades pero NUNCA que la IDA
 *    hubiera aplicado. Desde que "cuenta apagada" es un fracaso definitivo
 *    existe un estado nuevo y frecuente: cobro 'pagado' con su
 *    `cobro.registrado` fracasado — la plata no entró a ninguna caja. Anular
 *    ese cobro (que es exactamente lo que el dueño hace para limpiar: los 15
 *    cobros por $53.391 del 23-08 esperan eso) debitaba la caja por plata que
 *    jamás entró Y volvía a cargar la deuda: el cliente debiendo el DOBLE y la
 *    caja corta, en silencio.
 * 2. `TypeOrmCuentaRepository.guardar` decidía insert-o-update con un `findOne`
 *    SIN lock: dos creaciones simultáneas de la misma cuenta veían las dos
 *    `null`, las dos insertaban, y la segunda subía como violación de clave
 *    primaria cruda — un 500.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_g \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/g-
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { Cuenta } from '@modules/tesoreria/domain/entities/cuenta.entity';
import { TipoCuenta } from '@modules/tesoreria/domain/value-objects/tipo-cuenta.vo';
import { CuentaRepository } from '@modules/tesoreria/domain/repositories/cuenta.repository';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
} from '../utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';
import { ventaParaCobrar } from '../utils/venta-para-cobrar';

describe('G — la reversa del cobro y la cuenta duplicada', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    // El poller no levanta filas más frescas que el margen; acá se lo invoca a
    // mano y las filas recién nacieron.
    process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG = '0';
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    delete process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG;
    await cerrarApp(app);
  });

  const sql = (texto: string, params: unknown[] = []) => dataSource.query(texto, params);

  /**
   * Retiene la fila de la caja mientras corre `accion` (revisión del 28-11):
   * el camino rápido del cobro espera su candado, se rinde a los 5 s y deja la
   * ida en el buzón, como cuando la caja está tomada por una venta que sube.
   * Desde que el cobro mira la cuenta antes de anotarse, es la forma de que la
   * cuenta se apague ENTRE el cobro y su ida, que es lo que estos tests cuidan.
   */
  async function conLaCajaTomada<T>(cuentaId: string, accion: () => PromiseLike<T>): Promise<T> {
    const tomada = dataSource.createQueryRunner();
    await tomada.connect();
    await tomada.startTransaction();
    try {
      await tomada.query(`SELECT id FROM tesoreria_cajas WHERE id = $1 FOR UPDATE`, [cuentaId]);
      return await accion();
    } finally {
      await tomada.rollbackTransaction();
      await tomada.release();
    }
  }

  const crearCuenta = async (nombre = 'Caja mostrador'): Promise<string> => {
    const respuesta = await http.post('/cuentas').send({ nombre, tipo: 'caja', saldoInicial: 0 });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  };

  const registrarCliente = async (nombre = 'Vecino Del Barrio'): Promise<string> => {
    const respuesta = await http.post('/clientes').send({ nombre });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  };

  const saldoDeCaja = async (cuentaId: string) => (await http.get(`/cuentas/${cuentaId}`)).body.saldo;
  const deudaDe = async (clienteId: string) =>
    (await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor;

  const filaDeOutbox = async (aggregateId: string, eventName: string) => {
    const filas = await sql(
      `SELECT attempts, last_error, published_at, fracasado_en
         FROM outbox_events WHERE aggregate_id = $1 AND event_name = $2`,
      [aggregateId, eventName],
    );
    return filas[0] ?? null;
  };

  describe('no se devuelve plata que nunca entró', () => {
    /**
     * EL INCIDENTE DEL 23-08 TAL CUAL, con el paso que lo vuelve permanente:
     * el cobro apunta a una caja apagada y su `cobro.registrado` fracasa
     * definitivo (la plata no entró a ninguna parte); el dueño REACTIVA la
     * caja —es lo que el propio mensaje de la bandeja le pide— y, sin reencolar
     * la ida, "limpia" anulando el cobro. Ahí la reversa ya no encuentra la
     * cuenta apagada que la frenaba, y antes debitaba plata que jamás entró.
     */
    it('anular un cobro cuya IDA fracasó no debita la caja ni vuelve a cargar la deuda', async () => {
      const clienteId = await registrarCliente();
      const cajaApagada = await crearCuenta('Caja vieja');
      const ventaId = await ventaParaCobrar(dataSource, clienteId);

      // La caja se apaga entre el cobro y su ida (desde el 28-11 tiene que
      // estar activa al anotar el cobro).
      const cobro = await conLaCajaTomada(cajaApagada, () =>
        http.post('/cobros').send({
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'efectivo',
          cuentaDestinoId: cajaApagada,
          imputaciones: [{ ventaId, monto: 8000, saldoPendiente: 8000 }],
        }),
      );
      expect(cobro.status).toBe(201);
      expect((await http.patch(`/cuentas/${cajaApagada}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
      await app.get(ProcesarOutboxPendienteUseCase).execute(50);
      // La ida está fracasada: la plata nunca entró.
      expect((await filaDeOutbox(cobro.body.id, 'cobro.registrado')).fracasado_en).not.toBeNull();
      expect(await saldoDeCaja(cajaApagada)).toBe(0);
      expect(await deudaDe(clienteId)).toBe(0);

      // El dueño reactiva la caja y anula el cobro para limpiar.
      expect((await http.patch(`/cuentas/${cajaApagada}/activar`)).status).toBe(200);
      expect((await http.patch(`/cobros/${cobro.body.id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
      await app.get(ProcesarOutboxPendienteUseCase).execute(50);

      // ANTES: la caja quedaba en -8.000 y el cliente cargado con una
      // 'anulacion' de $8.000 que nadie le debía — debiendo el DOBLE, porque
      // el cargo de la venta sigue y el abono nunca llegó. La reversa no
      // repara lo que no pasó.
      expect(await saldoDeCaja(cajaApagada)).toBe(0);
      expect(await deudaDe(clienteId)).toBe(0);
      const movimientos = await sql(
        `SELECT count(*)::int AS filas FROM tesoreria_movimientos_caja WHERE referencia_id = $1`,
        [`${cobro.body.id}:anulacion`],
      );
      expect(movimientos[0].filas).toBe(0);

      // Y el fracaso queda VISIBLE, junto al de su ida: es el par que hay que
      // mirar en la bandeja, no un 200 que tapa el problema.
      const anulacion = await filaDeOutbox(cobro.body.id, 'cobro.anulado');
      expect(anulacion.published_at).toBeNull();
      expect(anulacion.last_error).toContain('llegó antes que el cobro mismo');
    });

    it('la reversa que llega ANTES que su ida converge: reintentada después, revierte una sola vez', async () => {
      // El caso transitorio: el cajero anula de inmediato y `cobro.anulado`
      // se despacha antes que `cobro.registrado`. Reintentar es la respuesta
      // correcta — y por eso el error NO es definitivo.
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const cobro = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [
          { ventaId: await ventaParaCobrar(dataSource, clienteId, '00000000-0000-4000-8000-000000000051'), monto: 8000, saldoPendiente: 8000 },
        ],
      });
      expect(cobro.status).toBe(201);
      expect(await saldoDeCaja(cuentaId)).toBe(8000);

      // Se borra la ida del kardex y se repone el saldo a mano: el estado
      // exacto de "la ida todavía no aterrizó".
      await sql(`DELETE FROM tesoreria_movimientos_caja WHERE referencia_id = $1`, [`cobro:${cobro.body.id}`]);
      await sql(`UPDATE tesoreria_cajas SET saldo_actual = 0 WHERE id = $1`, [cuentaId]);

      expect((await http.patch(`/cobros/${cobro.body.id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
      await app.get(ProcesarOutboxPendienteUseCase).execute(50);
      // La reversa no pudo (y no rompió nada): la fila espera reintento, sin
      // rendirse — `fracasado_en` sigue vacío.
      const enEspera = await filaDeOutbox(cobro.body.id, 'cobro.anulado');
      expect(enEspera.published_at).toBeNull();
      expect(enEspera.fracasado_en).toBeNull();
      expect(enEspera.attempts).toBeGreaterThan(0);
      expect(await saldoDeCaja(cuentaId)).toBe(0);
    });
  });

  describe('crear la misma cuenta dos veces (hallazgo de la PK cruda)', () => {
    /**
     * La carrera es del REPOSITORIO: el `POST /cuentas` inventa un id nuevo en
     * cada llamada, así que el choque hay que provocarlo donde vive — el doble
     * clic del sembrado, o el front que trae el id puesto.
     *
     * El interleaving se fuerza con una transacción a mano que inserta la fila
     * y NO commitea: el `findOne` sin lock de `guardar` la lee como
     * inexistente (todavía no está commiteada), decide INSERT, y su INSERT se
     * queda esperando en la clave primaria hasta que la otra transacción
     * commitea. Es exactamente el orden que producía el 500, y así no depende
     * de la suerte del scheduler.
     */
    it('guardar una cuenta que otra transacción está insertando no revienta con la PK', async () => {
      const cuentas = app.get(CuentaRepository);
      const cuenta = Cuenta.crear({ nombre: 'Caja fuerte', tipo: TipoCuenta.CAJA });

      const otra = dataSource.createQueryRunner();
      await otra.connect();
      await otra.startTransaction();
      await otra.manager.query(
        `INSERT INTO tesoreria_cajas (id, tenant_id, nombre, tipo, sucursal_id, saldo_actual, activa, es_principal)
         VALUES ($1, $2, 'Caja fuerte', 'caja', $3, 0, true, false)`,
        [cuenta.id.toString(), TENANT_ID_PRUEBA, SUCURSAL_ID_PRUEBA],
      );

      const guardado = TenantContext.run(entorno.tenantId, () =>
        SucursalContext.runEn(SUCURSAL_ID_PRUEBA, () => cuentas.guardar(cuenta)),
      );
      // Un respiro para que `guardar` llegue a trabarse en la clave primaria.
      await new Promise((seguir) => setTimeout(seguir, 300));
      await otra.commitTransaction();
      await otra.release();

      // Antes: QueryFailedError 23505 sobre la PK — un 500 crudo por un doble
      // clic. Ahora la base decide y el perdedor sigue por el UPDATE.
      await expect(guardado).resolves.toBeUndefined();
      const filas = await sql(
        `SELECT id, nombre, sucursal_id FROM tesoreria_cajas WHERE tenant_id = $1 AND nombre = 'Caja fuerte'`,
        [TENANT_ID_PRUEBA],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0].id).toBe(cuenta.id.toString());
      // Y el local sigue siendo el que puso el INSERT ganador.
      expect(filas[0].sucursal_id).toBe(SUCURSAL_ID_PRUEBA);
    });

    it('guardar una cuenta que ya existe sigue siendo una actualización, sin tocar el saldo', async () => {
      const cuentaId = await crearCuenta('Caja mostrador');
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({
        delta: 12000,
        concepto: 'Cobro del turno',
        medioPago: 'efectivo',
        referenciaId: 'g-cuenta:cobro',
      });

      // Renombrar pasa por el mismo `guardar`: la rama del UPDATE selectivo.
      expect((await http.patch(`/cuentas/${cuentaId}/topes`).send({ fondoFijo: 5000 })).status).toBe(200);

      const [fila] = await sql(`SELECT saldo_actual, fondo_fijo FROM tesoreria_cajas WHERE id = $1`, [cuentaId]);
      expect(Number(fila.saldo_actual)).toBe(12000); // el saldo no lo escribe `guardar`
      expect(Number(fila.fondo_fijo)).toBe(5000);
    });
  });
});
