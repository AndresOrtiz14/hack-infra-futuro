/**
 * B2 — LOS COBROS Y LA DEUDA DEL CLIENTE: carreras reales contra Postgres.
 *
 * Cada describe de este archivo fija uno de los hallazgos de la auditoría de
 * concurrencia del 24-08 (informe, sección 3.1): son pruebas que ANTES del
 * arreglo fallaban, ejecutadas contra la app Nest real y la base real, con
 * `Promise.all` donde la carrera es de verdad y no un doble en memoria.
 *
 * Se corre con base propia para no pisar otras corridas:
 *   DATABASE_URL_TEST=...gestio_test_b2 npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/b2
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
} from '../utils/app-de-pruebas';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { ventaParaCobrar } from '../utils/venta-para-cobrar';

describe('B2 — los cobros y la deuda del cliente (concurrencia e idempotencia)', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;
  let dataSource: DataSource;

  beforeAll(async () => {
    // El poller no levanta filas más frescas que el margen (le deja la primera
    // entrega al camino rápido). Acá el poller se invoca a mano y las filas
    // recién nacieron: sin esto, ninguna corrida procesaría nada.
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

  /** Crea una cuenta de tesorería vía la API y devuelve su id. */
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

  async function crearCuenta(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/cuentas').send({
      nombre: 'Caja mostrador',
      tipo: 'caja',
      saldoInicial: 0,
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Registra un cliente (dispara `cliente.creado`, que abre su cta cte en $0). */
  async function registrarCliente(nombre = 'Vecino Del Barrio'): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Una venta a crédito emitida: deja el cargo en la cta cte del cliente. */
  async function ventaEmitida(clienteId: string, total: number): Promise<string> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'credito',
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
    });
    expect(borrador.status).toBe(201);
    expect((await http.post(`/ventas/${borrador.body.id}/emitir`)).status).toBe(201);
    return borrador.body.id;
  }

  const saldoDeCaja = async (cuentaId: string) => (await http.get(`/cuentas/${cuentaId}`)).body.saldo;
  const deudaDe = async (clienteId: string) =>
    (await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor;

  /** La fila del outbox de un agregado (para mirar reintentos y fracasos). */
  async function filaDeOutbox(aggregateId: string, eventName: string) {
    const filas = await dataSource.query(
      `SELECT attempts, last_error, published_at, fracasado_en
         FROM outbox_events WHERE aggregate_id = $1 AND event_name = $2`,
      [aggregateId, eventName],
    );
    return filas[0] ?? null;
  }

  describe('la caja apagada (o inexistente) es un fracaso definitivo, no un reintento eterno', () => {
    /**
     * LA CAUSA DEL 23-08: alguien desactivó la caja que seguía siendo el
     * destino del efectivo. Cada cobro quedaba "pagado", la plata no entraba a
     * ninguna cuenta, y el evento reintentaba con backoff para siempre sin que
     * nadie se enterara. "Cuenta apagada" no es transitorio: el buzón tiene
     * que rendirse al PRIMER intento y avisar.
     */
    it('cobrar hacia una caja desactivada fracasa la fila al primer intento, nombrando la caja y el medio', async () => {
      const clienteId = await registrarCliente();
      const cajaApagada = await crearCuenta({ nombre: 'Caja vieja' });
      const ventaId = await ventaParaCobrar(dataSource, clienteId);

      // El POST responde 201 (el camino rápido traga el error del handler):
      // el punto es que el fracaso se vuelva VISIBLE por el buzón, no invisible.
      // Desde el 28-11 la caja tiene que estar activa al anotar el cobro, así
      // que se apaga entre el cobro y su ida, con la caja tomada.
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

      const fila = await filaDeOutbox(cobro.body.id, 'cobro.registrado');
      expect(fila).not.toBeNull();
      // Antes: attempts subía sin techo y fracasado_en no existía como estado.
      expect(fila.fracasado_en).not.toBeNull();
      expect(fila.published_at).toBeNull();
      expect(fila.attempts).toBe(1); // se rindió al PRIMER intento, sin las tres horas de backoff
      // El motivo se escribe para la persona que mira la bandeja de fracasos.
      expect(fila.last_error).toContain('Caja vieja');
      expect(fila.last_error).toContain('efectivo');

      // Y nada se movió: ni la caja ni la deuda del cliente.
      expect((await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor).toBe(0);

      // Con la caja ya apagada, el cobro siguiente ni se anota: se ve al tiro.
      const otro = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cajaApagada,
        imputaciones: [{ ventaId: await ventaParaCobrar(dataSource, clienteId), monto: 8000, saldoPendiente: 8000 }],
      });
      expect(otro.status).toBe(409);
      expect(otro.body.code).toBe('CUENTA_INACTIVA');
    });

    it('cobrar hacia una cuenta que no existe se rechaza antes de anotar nada (antes quedaba "pagado" sin plata)', async () => {
      const clienteId = await registrarCliente();
      const cuentaFantasma = '00000000-0000-4000-8000-00000000dead';

      // Antes el cobro quedaba "pagado", la venta pagada y la plata en ninguna
      // caja: recién el buzón lo descubría. Desde el 28-11 la cuenta se mira
      // contra la base antes de guardar.
      const cobro = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'transferencia',
        cuentaDestinoId: cuentaFantasma,
        imputaciones: [{ ventaId: await ventaParaCobrar(dataSource, clienteId), monto: 8000, saldoPendiente: 8000 }],
      });
      expect(cobro.status).toBe(404);
      expect(cobro.body.code).toBe('CUENTA_NO_ENCONTRADA');
      const [{ filas }] = await dataSource.query<Array<{ filas: number }>>(
        `SELECT count(*)::int AS filas FROM tesoreria_cobros WHERE cliente_id = $1`,
        [clienteId],
      );
      expect(filas).toBe(0);
    });
  });

  describe('la anulación de un cobro es todo o nada (prueba 9 del informe)', () => {
    /** Un cobro completo aplicado: caja acreditada y deuda saldada. */
    async function cobroAplicado(): Promise<{ clienteId: string; cuentaId: string; cobroId: string }> {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const ventaId = await ventaEmitida(clienteId, 10000);
      const cobro = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId, monto: 10000, saldoPendiente: 10000 }],
      });
      expect(cobro.status).toBe(201);
      expect(await saldoDeCaja(cuentaId)).toBe(10000);
      expect(await deudaDe(clienteId)).toBe(0);
      return { clienteId, cuentaId, cobroId: cobro.body.id };
    }

    /**
     * Rompe la SEGUNDA mitad de la reversa (el cargo que devuelve la deuda) a
     * nivel de la base, que es donde un despliegue o una caída cortan de
     * verdad: un trigger que rechaza el insert del movimiento de anulación.
     */
    async function conElCargoDeReversionRoto(fn: () => Promise<void>): Promise<void> {
      await dataSource.query(`
        CREATE OR REPLACE FUNCTION b2_corta_la_reversion() RETURNS trigger AS $$
        BEGIN
          IF NEW.referencia_id LIKE '%:anulacion' THEN
            RAISE EXCEPTION 'b2: se cayó el proceso entre las dos mitades';
          END IF;
          RETURN NEW;
        END $$ LANGUAGE plpgsql;
        CREATE TRIGGER b2_corta_la_reversion BEFORE INSERT ON tesoreria_movimientos_cta_cte
        FOR EACH ROW EXECUTE FUNCTION b2_corta_la_reversion();
      `);
      try {
        await fn();
      } finally {
        await dataSource.query(
          `DROP TRIGGER IF EXISTS b2_corta_la_reversion ON tesoreria_movimientos_cta_cte;
           DROP FUNCTION IF EXISTS b2_corta_la_reversion();`,
        );
      }
    }

    it('si el segundo paso lanza, la caja Y la deuda quedan como estaban (antes: caja descontada, deuda sin volver)', async () => {
      const { clienteId, cuentaId, cobroId } = await cobroAplicado();

      await conElCargoDeReversionRoto(async () => {
        // El PATCH responde 200 (el camino rápido traga el error del handler);
        // lo que se fija acá es el ESTADO: o se revierten las dos mitades o
        // ninguna.
        expect((await http.patch(`/cobros/${cobroId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);

        // Antes: la caja ya estaba en 0 (su transacción commiteó sola) y la
        // deuda seguía en 0 — un faltante en el arqueo y un deudor borrado.
        expect(await saldoDeCaja(cuentaId)).toBe(10000);
        expect(await deudaDe(clienteId)).toBe(0);
      });

      // Con la base sana de nuevo, la reentrega del outbox completa la reversa
      // ENTERA desde un estado limpio.
      await app.get(ProcesarOutboxPendienteUseCase).execute(50);
      expect(await saldoDeCaja(cuentaId)).toBe(0);
      expect(await deudaDe(clienteId)).toBe(10000);
    });

    it('una anulación que quedó a medias ANTES de este cambio se repara: la deuda vuelve sin debitar la caja de nuevo', async () => {
      const { clienteId, cuentaId, cobroId } = await cobroAplicado();

      // El estado torcido que dejaba el código viejo: la primera transacción
      // (debitar la caja) commiteó y la segunda (cargar la deuda) nunca corrió.
      await dataSource.query(
        `UPDATE tesoreria_cajas SET saldo_actual = saldo_actual - 10000 WHERE id = $1`,
        [cuentaId],
      );
      await dataSource.query(
        `INSERT INTO tesoreria_movimientos_caja
           (id, tenant_id, cuenta_id, delta, concepto, saldo_resultante, fecha, medio_pago, referencia_id)
         VALUES (gen_random_uuid(), $1, $2, -10000, 'Anulación cobro (a medias)', 0, now(), NULL, $3)`,
        [entorno.tenantId, cuentaId, `${cobroId}:anulacion`],
      );
      expect(await saldoDeCaja(cuentaId)).toBe(0);
      expect(await deudaDe(clienteId)).toBe(0); // el deudor "desaparecido"

      // La anulación de verdad: el espejo atómico reconoce la mitad hecha y
      // completa SOLO la que falta.
      expect((await http.patch(`/cobros/${cobroId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);

      expect(await saldoDeCaja(cuentaId)).toBe(0); // no se debitó dos veces
      expect(await deudaDe(clienteId)).toBe(10000); // la deuda volvió
    });
  });

  describe('cobrar la libreta: una transacción, con la clave del que llama', () => {
    async function clienteQueDebe(monto: number): Promise<string> {
      const clienteId = await registrarCliente();
      const cargado = await http
        .post(`/cuentas-corrientes/${clienteId}/cargos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto, claveIdempotencia: `cuaderno-${clienteId}` });
      expect(cargado.status).toBe(201);
      return clienteId;
    }

    it('dos toques de Cobrar con la misma clave, EN PARALELO, son un solo pago: un abono y un movimiento de caja', async () => {
      // El escenario real: la respuesta demora, el cajero toca otra vez. Antes
      // la referencia se inventaba adentro (uuid nuevo por llamada), así que la
      // deuda bajaba $40.000 habiendo pagado $20.000 y la caja recibía el doble.
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta();

      const pagar = () =>
        http
          .post(`/cuentas-corrientes/${clienteId}/pagos`)
          .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'pago-vecino-1' });
      const [primero, segundo] = await Promise.all([pagar(), pagar()]);

      expect(primero.status).toBe(201);
      expect(segundo.status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(10000); // bajó UNA vez
      expect(await saldoDeCaja(cuentaId)).toBe(20000); // entró UNA vez

      const movimientos = await dataSource.query(
        `SELECT count(*)::int AS filas FROM tesoreria_movimientos_caja WHERE cuenta_id = $1 AND delta = 20000`,
        [cuentaId],
      );
      expect(movimientos[0].filas).toBe(1);
    });

    it('si la caja no puede recibir la plata, la deuda TAMPOCO baja (antes quedaba a medias)', async () => {
      // Antes eran dos transacciones: la deuda bajaba, el movimiento de caja
      // lanzaba, y el pago quedaba a medias a propósito ("sobrante visible").
      // Ahora es una transacción: o pasan las dos cosas o no pasa ninguna.
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta({ nombre: 'Caja apagada' });
      expect((await http.patch(`/cuentas/${cuentaId}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);

      const pago = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'pago-caja-apagada' });

      expect(pago.status).toBe(409); // el cajero se entera en la misma respuesta
      expect(await deudaDe(clienteId)).toBe(30000); // la deuda NO bajó
    });
  });

  describe('el cobro lleva clave (prueba 7 del informe)', () => {
    it('dos POST de cobro con la misma clave, EN PARALELO, dejan un solo cobro y un solo movimiento de caja', async () => {
      // Antes el DTO ni siquiera aceptaba el campo: el reintento del cajero
      // (wifi caído al confirmar) registraba DOS cobros, la caja se acreditaba
      // dos veces y el cierre le imputaba al cajero un faltante que no cometió.
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const ventaId = await ventaEmitida(clienteId, 30000);

      const cobrar = () =>
        http.post('/cobros').send({
          claveIdempotencia: 'cobro-mostrador-1',
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'efectivo',
          cuentaDestinoId: cuentaId,
          imputaciones: [{ ventaId, monto: 30000, saldoPendiente: 30000 }],
        });
      const [primero, segundo] = await Promise.all([cobrar(), cobrar()]);

      expect(primero.status).toBe(201);
      expect(segundo.status).toBe(201);
      // Las dos respuestas hablan del MISMO cobro.
      expect(segundo.body.id).toBe(primero.body.id);

      const cobros = await dataSource.query(
        `SELECT count(*)::int AS filas FROM tesoreria_cobros WHERE cliente_id = $1`,
        [clienteId],
      );
      expect(cobros[0].filas).toBe(1);
      expect(await saldoDeCaja(cuentaId)).toBe(30000); // UNA acreditación
      expect(await deudaDe(clienteId)).toBe(0); // UN abono

      const movimientos = await dataSource.query(
        `SELECT count(*)::int AS filas FROM tesoreria_movimientos_caja WHERE cuenta_id = $1 AND delta = 30000`,
        [cuentaId],
      );
      expect(movimientos[0].filas).toBe(1);
    });
  });

  describe('la sobre imputación se comprueba bajo candado (prueba 8 del informe)', () => {
    it('dos cobros paralelos de $10.000 sobre una venta de $10.000: uno pasa y el otro es rechazado', async () => {
      // El mostrador cobra la boleta y, al mismo tiempo, la oficina registra
      // la transferencia de la misma boleta. Antes los dos leían pendiente
      // $10.000 en una foto sin candado y los dos pasaban: $20.000 imputados,
      // deuda en -$10.000 y una caja que nadie sabía explicar.
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const ventaId = await ventaEmitida(clienteId, 10000);

      const cobrar = (clave: string) =>
        http.post('/cobros').send({
          claveIdempotencia: clave,
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'efectivo',
          cuentaDestinoId: cuentaId,
          imputaciones: [{ ventaId, monto: 10000, saldoPendiente: 10000 }],
        });
      const respuestas = await Promise.all([cobrar('mostrador-1'), cobrar('oficina-1')]);
      const estados = respuestas.map((r) => r.status).sort();

      // Uno adentro, el otro rechazado con el error de negocio de siempre.
      expect(estados).toEqual([201, 409]);
      const rechazado = respuestas.find((r) => r.status === 409)!;
      expect(rechazado.body.code).toBe('IMPUTACION_EXCEDE_PENDIENTE');

      // Y el estado quedó como si el segundo nunca hubiera existido.
      expect(await saldoDeCaja(cuentaId)).toBe(10000);
      expect(await deudaDe(clienteId)).toBe(0);
      const imputado = await dataSource.query(
        `SELECT COALESCE(SUM(i.monto), 0)::int AS total
           FROM tesoreria_imputaciones_cobro i
           JOIN tesoreria_cobros c ON c.id = i.cobro_id
          WHERE i.venta_id = $1 AND c.estado = 'pagado'`,
        [ventaId],
      );
      expect(imputado[0].total).toBe(10000);
    });

    it('el pago parcial concurrente también respeta el techo: $6.000 y $7.000 sobre $10.000 no entran juntos', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const ventaId = await ventaEmitida(clienteId, 10000);

      const cobrar = (clave: string, monto: number) =>
        http.post('/cobros').send({
          claveIdempotencia: clave,
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'efectivo',
          cuentaDestinoId: cuentaId,
          imputaciones: [{ ventaId, monto, saldoPendiente: 10000 }],
        });
      const respuestas = await Promise.all([cobrar('parcial-a', 6000), cobrar('parcial-b', 7000)]);
      const estados = respuestas.map((r) => r.status).sort();

      expect(estados).toEqual([201, 409]);
      // Lo imputado a la venta nunca supera lo que la venta cargó.
      const imputado = await dataSource.query(
        `SELECT COALESCE(SUM(i.monto), 0)::int AS total
           FROM tesoreria_imputaciones_cobro i
           JOIN tesoreria_cobros c ON c.id = i.cobro_id
          WHERE i.venta_id = $1 AND c.estado = 'pagado'`,
        [ventaId],
      );
      expect(imputado[0].total).toBeLessThanOrEqual(10000);
    });
  });

  describe('la idempotencia de la cuenta corriente es por cliente, no por negocio (prueba del hallazgo 7 de la sección 3.1)', () => {
    it('dos clientes distintos con la MISMA referencia de abono reciben cada uno su abono', async () => {
      // "Transferencia del 24" escrita a mano en dos recibos: antes el chequeo
      // de duplicados preguntaba por negocio, así que al segundo cliente no le
      // bajaba la deuda y el sistema respondía 200 con el saldo intacto.
      const clienteA = await registrarCliente('Vecina De La Esquina');
      const clienteB = await registrarCliente('Vecino Del Pasaje');
      for (const clienteId of [clienteA, clienteB]) {
        await http
          .post(`/cuentas-corrientes/${clienteId}/cargos`)
          .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 30000, claveIdempotencia: `cuaderno-${clienteId}` });
      }

      const abonar = (clienteId: string) =>
        http
          .post(`/cuentas-corrientes/${clienteId}/abonos`)
          .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 10000, referenciaId: 'transferencia del 24' });
      const [primero, segundo] = await Promise.all([abonar(clienteA), abonar(clienteB)]);

      expect(primero.status).toBe(201);
      expect(segundo.status).toBe(201);
      // Antes: 20000 y 30000 — el abono del segundo se perdía en silencio.
      expect(await deudaDe(clienteA)).toBe(20000);
      expect(await deudaDe(clienteB)).toBe(20000);
    });

    it('sobre el MISMO cliente, la referencia repetida sigue siendo un solo abono', async () => {
      const clienteId = await registrarCliente();
      await http
        .post(`/cuentas-corrientes/${clienteId}/cargos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 30000, claveIdempotencia: 'cuaderno-1' });

      const abonar = () =>
        http
          .post(`/cuentas-corrientes/${clienteId}/abonos`)
          .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 10000, referenciaId: 'transferencia del 24' });
      const [primero, segundo] = await Promise.all([abonar(), abonar()]);

      expect(primero.status).toBe(201);
      expect(segundo.status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(20000);
    });

    it('la base es el testigo: un duplicado directo en el kardex de la misma cuenta rebota contra el índice', async () => {
      // La regla ya no depende de la disciplina de cada caso de uso: el índice
      // único (tenant, cuenta, referencia) la hace verdadera aunque un código
      // futuro se salte el chequeo.
      const clienteId = await registrarCliente();
      await http
        .post(`/cuentas-corrientes/${clienteId}/cargos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 5000, claveIdempotencia: 'cargo-unico' });

      const cuenta = await dataSource.query(
        `SELECT id FROM tesoreria_cuentas_corrientes WHERE cliente_id = $1`,
        [clienteId],
      );
      await expect(
        dataSource.query(
          `INSERT INTO tesoreria_movimientos_cta_cte
             (id, tenant_id, cuenta_corriente_id, tipo, monto, origen, referencia_id, fecha)
           VALUES (gen_random_uuid(), $1, $2, 'cargo', 5000, 'ajuste', 'cargo-unico', now())`,
          [entorno.tenantId, cuenta[0].id],
        ),
      ).rejects.toThrow(/UQ_tesoreria_mov_cta_cte_cuenta_referencia/);
    });
  });

  describe('el tope de fiado se consume, no se pregunta (hallazgo 2 de la sección 3.1)', () => {
    /** Cliente con deuda inicial cargada y tope de fiado puesto por el negocio. */
    async function clienteConTope(deudaInicial: number, tope: number): Promise<string> {
      const clienteId = await registrarCliente();
      if (deudaInicial > 0) {
        const cargado = await http
          .post(`/cuentas-corrientes/${clienteId}/cargos`)
          .send({ clave: CLAVE_DE_ADMIN_E2E, monto: deudaInicial, claveIdempotencia: `cuaderno-${clienteId}` });
        expect(cargado.status).toBe(201);
      }
      await dataSource.query(`UPDATE clientes_clientes SET tope_fiado = $1 WHERE id = $2`, [tope, clienteId]);
      return clienteId;
    }

    /** Un borrador a crédito listo para emitir. */
    async function borradorACredito(clienteId: string, total: number): Promise<string> {
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'boleta',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'credito',
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
      });
      expect(borrador.status).toBe(201);
      return borrador.body.id;
    }

    it('dos ventas fiadas SIMULTÁNEAS no se pasan del tope juntas: una emite y la otra rebota', async () => {
      // Don Claudio le puso tope de $50.000 a un cliente que ya debe $45.000.
      // El cliente compra $4.000 en la caja 1 y su señora, con la misma
      // cuenta, $4.000 en la caja 2, en el mismo minuto. Antes las dos
      // consultas leían deuda $45.000 sin candado y las dos decían que sí:
      // el cliente terminaba debiendo $53.000.
      const clienteId = await clienteConTope(45000, 50000);
      const ventaA = await borradorACredito(clienteId, 4000);
      const ventaB = await borradorACredito(clienteId, 4000);

      const [primera, segunda] = await Promise.all([
        http.post(`/ventas/${ventaA}/emitir`),
        http.post(`/ventas/${ventaB}/emitir`),
      ]);
      const estados = [primera.status, segunda.status].sort();

      expect(estados).toEqual([201, 409]);
      const rechazada = [primera, segunda].find((r) => r.status === 409)!;
      expect(rechazada.body.code).toBe('TOPE_DE_FIADO_SUPERADO');
      // La deuda final respeta el tope: $45.000 + UNA venta de $4.000.
      expect(await deudaDe(clienteId)).toBe(49000);
    });

    it('el cargo de la venta consume la reserva: el cupo que queda es el real, no el doble', async () => {
      // Si la reserva no se consumiera al aterrizar el cargo, la primera venta
      // contaría dos veces (reserva viva + deuda) y la segunda rebotaría
      // aunque quepa exacta en el tope.
      const clienteId = await clienteConTope(0, 50000);

      const ventaA = await borradorACredito(clienteId, 30000);
      expect((await http.post(`/ventas/${ventaA}/emitir`)).status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(30000);

      const ventaB = await borradorACredito(clienteId, 20000);
      expect((await http.post(`/ventas/${ventaB}/emitir`)).status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(50000); // justo en el tope: cabe
    });

    it('la reserva huérfana expira y libera el cupo sola', async () => {
      // Una venta que reservó y nunca llegó a emitirse no puede dejar al
      // cliente sin cupo para siempre: el TTL la limpia en la siguiente
      // verificación.
      const clienteId = await clienteConTope(45000, 50000);
      const venta = await borradorACredito(clienteId, 4000);
      expect((await http.post(`/ventas/${venta}/emitir`)).status).toBe(201);
      // El cargo consumió la reserva; se fabrica una huérfana YA VENCIDA, como
      // la que dejaría una emisión cortada después de verificar el cupo.
      const cuenta = await dataSource.query(
        `SELECT id FROM tesoreria_cuentas_corrientes WHERE cliente_id = $1`,
        [clienteId],
      );
      await dataSource.query(
        `INSERT INTO tesoreria_reservas_fiado (id, tenant_id, cuenta_corriente_id, monto, creada_en, expira_en)
         VALUES (gen_random_uuid(), $1, $2, 1000, now() - interval '20 minutes', now() - interval '10 minutes')`,
        [entorno.tenantId, cuenta[0].id],
      );

      // Deuda 49.000, tope 50.000: la venta de $1.000 cabe SOLO si la reserva
      // vencida no cuenta.
      const otraVenta = await borradorACredito(clienteId, 1000);
      expect((await http.post(`/ventas/${otraVenta}/emitir`)).status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(50000);
    });
  });

  describe('cargar la deuda del cuaderno con clave', () => {
    it('dos cargas con la misma clave, EN PARALELO, dejan al vecino debiendo UNA vez', async () => {
      // El primer día se carga el cuaderno entero a mano: la pantalla demora,
      // el comerciante toca otra vez, y antes ese vecino quedaba debiendo el
      // doble desde el día uno, sin documento con qué cruzarlo.
      const clienteId = await registrarCliente();

      const cargar = () =>
        http
          .post(`/cuentas-corrientes/${clienteId}/cargos`)
          .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 45000, claveIdempotencia: 'cuaderno-al-01-08' });
      const [primero, segundo] = await Promise.all([cargar(), cargar()]);

      expect(primero.status).toBe(201);
      expect(segundo.status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(45000);

      const kardex = (await http.get(`/cuentas-corrientes/${clienteId}`)).body.movimientos;
      expect(kardex).toHaveLength(1);
    });
  });
});
