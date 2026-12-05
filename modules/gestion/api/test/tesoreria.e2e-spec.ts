/**
 * Suite de integración HTTP del módulo `tesoreria` (soporte): cuentas de
 * dinero (caja/banco/billetera), cobros (con su acreditación en caja + abono
 * en la cuenta corriente del cliente vía el evento `cobro.registrado`),
 * cierre de caja, y cuentas corrientes de clientes (con su apertura
 * automática en $0 vía el evento `cliente.creado`, ver
 * `on-cliente-creado.handler.ts`). Ver
 * `src/modules/soporte/tesoreria/infrastructure/http/` para los controllers
 * y DTOs exactos que ejercitan estos tests.
 *
 * El bus de eventos entrega por el camino rápido (awaited antes de que el
 * controller responda), así que no hace falta ningún sleep/poll: apenas
 * `POST /clientes` responde 201, la cuenta corriente del cliente ya existe.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ventaParaCobrar } from './utils/venta-para-cobrar';
import request from 'supertest';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  firmarTokenDePruebas,
  limpiarTablas,
  tokenDeUsuarioCon,
  CLAVE_DE_ADMIN_E2E,
  conClaveDeAdminE2E,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';
import { BcryptHashService } from '@modules/identidad/infrastructure/nest/bcrypt-hash.service';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AplicarMovimientoCuentaUseCase } from '@modules/tesoreria/application/cuenta/aplicar-movimiento-cuenta.use-case';
import { diaChileno } from '@shared/domain/dia-chileno';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';

/** Lo que leen de las respuestas las pruebas de caja y fiado (supertest entrega el cuerpo como `any`). */
interface Cuerpo {
  id: string;
  saldo: number;
  activa: boolean;
  message: string;
  code: string;
  enCajon: number;
  salidasEfectivo: number;
  descuadre: number;
  saldoDeudor: number;
  ajusteAlAbrir: number;
  retiros: Array<{ monto: number; motivo: string }>;
  deudores: Array<{ clienteId: string; saldoDeudor: number; debeDesde: string | null; ultimoPago: { monto: number } | null }>;
}
const cuerpoDe = <T>(respuesta: request.Response): T => respuesta.body as T;

describe('Tesorería (cuentas, cobros, cierre de caja y cuentas corrientes) — E2E HTTP', () => {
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

  /** Crea una cuenta de tesorería vía la API y devuelve su id: precondición del resto de los tests. */
  async function crearCuenta(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/cuentas').send({
      nombre: 'Caja principal',
      tipo: 'caja',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /** Registra un cliente vía la API (módulo `clientes`) y devuelve su id: dispara `cliente.creado`,
   * que abre su cuenta corriente en $0 (precondición de los tests de cuenta corriente). */
  async function registrarCliente(overrides: Partial<Record<string, unknown>> = {}): Promise<string> {
    const respuesta = await http.post('/clientes').send({
      nombre: 'Comercial Los Andes SpA',
      ...overrides,
    });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  /**
   * Una venta emitida a nombre del cliente, que le carga la deuda en su cuenta
   * corriente (es lo que después el cobro tiene que abonar).
   */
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

  /**
   * Reentrega el evento del cobro como lo haría el poller del outbox: marca su
   * fila como pendiente y corre el procesador. Es el escenario que dejaba la
   * plata entrada y la deuda sin bajar.
   */
  async function reentregarCobro(cobroId: string): Promise<void> {
    const dataSource = app.get(DataSource);
    await dataSource.query(
      `UPDATE outbox_events SET published_at = NULL, attempts = 0, next_attempt_at = NULL, last_error = NULL WHERE aggregate_id = $1`,
      [cobroId],
    );
    await app.get(ProcesarOutboxPendienteUseCase).execute(50);
  }

  /** Borra la cuenta corriente del cliente: simula el `cliente.creado` que se perdió. */
  async function borrarCuentaCorriente(clienteId: string): Promise<void> {
    const dataSource = app.get(DataSource);
    await dataSource.query(
      `DELETE FROM tesoreria_movimientos_cta_cte WHERE cuenta_corriente_id IN (
         SELECT id FROM tesoreria_cuentas_corrientes WHERE cliente_id = $1)`,
      [clienteId],
    );
    await dataSource.query(`DELETE FROM tesoreria_cuentas_corrientes WHERE cliente_id = $1`, [clienteId]);
  }

  describe('POST /cuentas', () => {
    // POST /cuentas — crea una cuenta de dinero con saldo inicial y devuelve su id.
    it('crea una cuenta con saldo inicial', async () => {
      const respuesta = await http.post('/cuentas').send({ nombre: 'Caja principal', tipo: 'caja', saldoInicial: 100000 });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toEqual({ id: expect.any(String) });

      const cuenta = await http.get(`/cuentas/${respuesta.body.id}`);
      expect(cuenta.body).toMatchObject({ nombre: 'Caja principal', tipo: 'caja', saldo: 100000, activa: true });
    });

    // POST /cuentas — sin saldoInicial, la cuenta nace en $0.
    it('sin saldoInicial la cuenta nace en $0', async () => {
      const id = await crearCuenta();

      const cuenta = await http.get(`/cuentas/${id}`);
      expect(cuenta.body).toMatchObject({ saldo: 0 });
    });

    // POST /cuentas — tipo fuera del catálogo cerrado ('caja'|'banco'|'billetera_digital') es
    // rechazado por el ValidationPipe (@IsIn).
    it('rechaza un tipo de cuenta desconocido con 400', async () => {
      const respuesta = await http.post('/cuentas').send({ nombre: 'Caja principal', tipo: 'chanchito' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('GET /cuentas', () => {
    // GET /cuentas — lista las cuentas activas del tenant.
    it('lista las cuentas creadas', async () => {
      await crearCuenta({ nombre: 'Caja principal', tipo: 'caja' });
      await crearCuenta({ nombre: 'Banco Estado', tipo: 'banco' });

      const respuesta = await http.get('/cuentas');

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(2);
    });

    /**
     * LA LISTA SALE SIEMPRE EN EL MISMO ORDEN. Las pantallas de pagar una
     * factura, levantar plata o registrar una recarga proponían la primera
     * cuenta que llegaba, y sin ORDER BY esa era a veces Banco y a veces
     * "Transbank por cobrar": la plata quedaba en la cuenta equivocada.
     */
    it('lista siempre en el mismo orden: la principal primero y después por nombre', async () => {
      const hash = await app.get(BcryptHashService).hashear('clave-e2e');
      await app
        .get(DataSource)
        .query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [hash, USUARIO_ID_PRUEBA]);
      await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      await crearCuenta({ nombre: 'Banco', tipo: 'banco' });
      const caja = await crearCuenta({ nombre: 'Caja', tipo: 'caja' });
      expect((await http.patch(`/cuentas/${caja}/principal`).send({ clave: 'clave-e2e' })).status).toBe(200);

      const nombres = async () => ((await http.get('/cuentas')).body as Array<{ nombre: string }>).map((c) => c.nombre);

      expect(await nombres()).toEqual(['Caja', 'Banco', 'Transbank por cobrar']);
      // Y no cambia entre una consulta y la otra.
      expect(await nombres()).toEqual(['Caja', 'Banco', 'Transbank por cobrar']);
    });
  });

  describe('POST /cuentas/:id/movimientos', () => {
    // POST /cuentas/:id/movimientos — aplica un movimiento manual (ingreso/egreso) al saldo.
    it('aplica un movimiento manual y actualiza el saldo', async () => {
      const id = await crearCuenta({ saldoInicial: 100000 });

      const respuesta = await http.post(`/cuentas/${id}/movimientos`).send({ delta: -1500, concepto: 'Retiro de caja' });
      expect(respuesta.status).toBe(201);

      const cuenta = await http.get(`/cuentas/${id}`);
      expect(cuenta.body).toMatchObject({ saldo: 100000 - 1500 });
    });

    /**
     * EL REDONDEO DEL EFECTIVO entra por acá.
     *
     * En Chile no circulan monedas de $1 ni $5, así que la plata del cajón
     * nunca es exactamente el total del documento. La diferencia entra como
     * movimiento propio, con su medio de pago, para que el arqueo cuadre y esa
     * diferencia sea un número que se pueda mirar en vez de un descuadre de
     * monedas que nadie sabía explicar.
     */
    it('el movimiento lleva su medio de pago, para que el arqueo lo cuente bien', async () => {
      const id = await crearCuenta({ saldoInicial: 100000 });

      const respuesta = await http
        .post(`/cuentas/${id}/movimientos`)
        .send({ delta: -4, concepto: 'Redondeo en efectivo', medioPago: 'efectivo' });

      expect(respuesta.status).toBe(201);
      const movimientos = await http.get(`/cuentas/${id}/movimientos`);
      expect(movimientos.body[0]).toMatchObject({ medioPago: 'efectivo' });
    });

    it('con la misma referencia NO se aplica dos veces', async () => {
      // El cajero toca cobrar de nuevo porque se cortó el wifi: el redondeo no
      // puede salir dos veces del cajón.
      const id = await crearCuenta({ saldoInicial: 100000 });
      const cuerpo = {
        delta: -4,
        concepto: 'Redondeo en efectivo',
        medioPago: 'efectivo',
        referenciaId: 'redondeo:venta-1',
      };

      await http.post(`/cuentas/${id}/movimientos`).send(cuerpo);
      await http.post(`/cuentas/${id}/movimientos`).send(cuerpo);

      const cuenta = await http.get(`/cuentas/${id}`);
      expect(cuenta.body.saldo).toBe(100000 - 4);
    });

    // POST /cuentas/:id/movimientos — delta $0 es rechazado (MovimientoNuloException, RN-03).
    it('rechaza un movimiento con delta $0', async () => {
      const id = await crearCuenta();

      const respuesta = await http.post(`/cuentas/${id}/movimientos`).send({ delta: 0, concepto: 'Retiro de caja' });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    // POST /cuentas/:id/movimientos — id de cuenta inexistente responde 404 (CuentaNoEncontradaException).
    it('responde 404 si la cuenta no existe', async () => {
      const respuesta = await http
        .post('/cuentas/00000000-0000-4000-8000-000000000099/movimientos')
        .send({ delta: 1000, concepto: 'Ingreso' });

      expect(respuesta.status).toBe(404);
    });
  });

  describe('GET /cuentas/:id/movimientos?desde=', () => {
    /**
     * La caja simple muestra lo del turno abierto. Sin `desde` bajaba el kardex
     * entero de la cuenta (meses de ventas) para quedarse con lo de hoy.
     * El corte sale de la fecha que devolvió el propio servidor, así el test
     * no depende de que el reloj de la base y el de la app coincidan.
     */
    it('con desde trae solo lo de ese instante en adelante, inclusive', async () => {
      const id = await crearCuenta({ saldoInicial: 100000 });
      await http.post(`/cuentas/${id}/movimientos`).send({ delta: -1000, concepto: 'Antes del turno' });
      await new Promise((r) => setTimeout(r, 20));
      await http.post(`/cuentas/${id}/movimientos`).send({ delta: -2000, concepto: 'En el turno' });

      type Movimiento = { concepto: string; fecha: string };
      const todos = (await http.get(`/cuentas/${id}/movimientos`)).body as Movimiento[];
      expect(todos.map((m) => m.concepto)).toEqual(expect.arrayContaining(['Antes del turno', 'En el turno']));
      const apertura = todos.find((m) => m.concepto === 'En el turno')?.fecha;

      const delTurno = await http.get(`/cuentas/${id}/movimientos`).query({ desde: apertura });

      expect(delTurno.status).toBe(200);
      expect((delTurno.body as Movimiento[]).map((m) => m.concepto)).toEqual(['En el turno']);
    });

    it('un desde que no es fecha es un 400, no un kardex vacío', async () => {
      const id = await crearCuenta();

      const respuesta = await http.get(`/cuentas/${id}/movimientos`).query({ desde: 'ayer' });

      expect(respuesta.status).toBe(400);
    });
  });

  describe('activar/desactivar cuenta', () => {
    // PATCH /cuentas/:id/desactivar — RN-06: solo se puede desactivar una cuenta en saldo $0.
    it('desactiva una cuenta en saldo $0', async () => {
      const id = await crearCuenta();

      const respuesta = await http.patch(`/cuentas/${id}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBe(200);
      const cuenta = await http.get(`/cuentas/${id}`);
      expect(cuenta.body).toMatchObject({ activa: false });
    });

    // PATCH /cuentas/:id/desactivar — rechaza desactivar una cuenta CON saldo (CuentaConSaldoException).
    it('rechaza desactivar una cuenta con saldo distinto de $0', async () => {
      const id = await crearCuenta({ saldoInicial: 100000 });

      const respuesta = await http.patch(`/cuentas/${id}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBeGreaterThanOrEqual(400);
      expect(respuesta.status).toBeLessThan(500);
    });

    // PATCH /cuentas/:id/activar — reactiva una cuenta desactivada.
    it('reactiva una cuenta desactivada', async () => {
      const id = await crearCuenta();
      await http.patch(`/cuentas/${id}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E });

      const respuesta = await http.patch(`/cuentas/${id}/activar`);

      expect(respuesta.status).toBe(200);
      const cuenta = await http.get(`/cuentas/${id}`);
      expect(cuenta.body).toMatchObject({ activa: true });
    });
  });

  describe('poner o sacar plata de una cuenta, con rastro', () => {
    const bitacora = async (que: string) =>
      (await app.get(DataSource).query(`SELECT * FROM identidad_auditoria WHERE que = $1`, [que])) as Array<{
        detalle: string;
      }>;

    it('desactivar pide la clave de un admin, igual que eliminar, y queda en la bitácora', async () => {
      const id = await crearCuenta();
      expect((await http.patch(`/cuentas/${id}/desactivar`)).status).toBe(400);
      expect((await http.patch(`/cuentas/${id}/desactivar`).send({ clave: 'otra' })).status).toBe(409);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${id}`)).activa).toBe(true);
      expect((await http.patch(`/cuentas/${id}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
      expect(await bitacora('caja.cuenta-desactivada')).toHaveLength(1);
    });

    it('sin motivo no se mueve; con motivo queda en la bitácora y se anula con una reversa', async () => {
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 50000 });
      expect((await http.post(`/cuentas/${banco}/ajustes`).send({ delta: -5000, motivo: '' })).status).toBe(400);

      const sacada = await http.post(`/cuentas/${banco}/ajustes`).send({ delta: -5000, motivo: 'comisión', claveDeAjuste: 'a1' });
      expect(sacada.status).toBe(201);
      expect(cuerpoDe<Cuerpo>(sacada).saldo).toBe(45000);
      const [fila] = await bitacora('caja.ajuste');
      expect(fila.detalle).toBe('Sacó $5.000: comisión');

      const kardex = cuerpoDe<Array<{ id: string; concepto: string }>>(await http.get(`/cuentas/${banco}/movimientos`));
      const mov = kardex.find((m) => m.concepto === 'Sacó plata: comisión')!;
      const anulada = await http.post(`/cuentas/${banco}/ajustes/${mov.id}/anulacion`);
      expect(anulada.status).toBe(201);
      expect(cuerpoDe<Cuerpo>(anulada).saldo).toBe(50000);
      expect(await bitacora('caja.ajuste-anulado')).toHaveLength(1);
    });

    it('en una caja, solo con el turno abierto', async () => {
      const caja = await crearCuenta({ saldoInicial: 10000 });
      const sinTurno = await http.post(`/cuentas/${caja}/ajustes`).send({ delta: 1000, motivo: 'sencillo' });
      expect(sinTurno.status).toBe(422);
      expect(cuerpoDe<Cuerpo>(sinTurno).message).toMatch(/Abre la caja/);

      // Con el turno abierto entra, y lo que se saca sale en el papel del turno.
      await new Promise((r) => setTimeout(r, 30));
      const turno = await http.post('/cierre-caja').send({ cuentaId: caja });
      expect((await http.post(`/cuentas/${caja}/ajustes`).send({ delta: -1500, motivo: 'pago al gásfiter' })).status).toBe(201);
      const arqueo = cuerpoDe<Cuerpo>(await http.get(`/cierre-caja/${cuerpoDe<Cuerpo>(turno).id}/arqueo`));
      expect(arqueo.enCajon).toBe(8500);
      const [cierre] = cuerpoDe<Cuerpo[]>(await http.get(`/cierre-caja?cuentaId=${caja}`));
      expect(cierre.retiros).toEqual([expect.objectContaining({ monto: 1500, motivo: 'pago al gásfiter' })]);

      // Auditoría del front del 12-11 (S24): sacar más de lo que hay dejaba la caja en negativo.
      const deMas = await http.post(`/cuentas/${caja}/ajustes`).send({ delta: -1000000, motivo: 'se lo llevó el dueño' });
      expect(deMas.status).toBe(422);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${caja}`)).saldo).toBe(8500);
    });

    it('pasar plata del banco a la caja chica: con motivo, las dos cuentas cambian y queda en la bitácora', async () => {
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 100000 });
      const chica = await crearCuenta({ nombre: 'Caja chica', saldoInicial: 0 });
      expect((await http.post('/cuentas/transferencias').send({ origenId: banco, destinoId: chica, monto: 20000 })).status).toBe(400);
      const r = await http
        .post('/cuentas/transferencias')
        .send({ origenId: banco, destinoId: chica, monto: 20000, motivo: 'Sencillo', claveDeTransferencia: 't1' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ saldoOrigen: 80000, saldoDestino: 20000 });
      // El reintento con la misma clave no mueve dos veces.
      await http.post('/cuentas/transferencias').send({ origenId: banco, destinoId: chica, monto: 20000, motivo: 'Sencillo', claveDeTransferencia: 't1' });
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${chica}`)).saldo).toBe(20000);
      const [fila] = await bitacora('caja.transferencia');
      expect(fila.detalle).toBe('Pasó $20.000 de Banco a Caja chica: Sencillo');
      expect(await bitacora('caja.transferencia')).toHaveLength(1);
    });

    it('sacar plata para un gasto: queda en Gastos con su categoría y el cajón baja una sola vez', async () => {
      const caja = await crearCuenta({ saldoInicial: 30000 });
      await new Promise((r) => setTimeout(r, 30));
      const turno = await http.post('/cierre-caja').send({ cuentaId: caja });
      const categoria = cuerpoDe<Cuerpo>(await http.post('/categorias-gasto').send({ nombre: 'Luz' }));
      const categorias = cuerpoDe<Array<{ id: string; nombre: string }>>(await http.get('/cuentas/categorias-de-gasto'));
      expect(categorias).toEqual(expect.arrayContaining([expect.objectContaining({ id: categoria.id, nombre: 'Luz' })]));

      const pago = { monto: 12000, categoriaId: categoria.id, descripcion: 'Boleta de la luz', claveDeGasto: 'luz-1' };
      expect((await http.post(`/cuentas/${caja}/gastos-del-cajon`).send(pago)).status).toBe(201);
      await http.post(`/cuentas/${caja}/gastos-del-cajon`).send(pago);

      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${caja}`)).saldo).toBe(18000);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cierre-caja/${cuerpoDe<Cuerpo>(turno).id}/arqueo`)).enCajon).toBe(18000);
      const gastos = cuerpoDe<Array<{ descripcion: string; categoriaId: string; medioPago: string }>>(await http.get('/gastos'));
      expect(gastos).toEqual([expect.objectContaining({ descripcion: 'Boleta de la luz', categoriaId: categoria.id, medioPago: 'efectivo' })]);
    });

    it('el movimiento genérico de las pantallas de antes también queda en la bitácora', async () => {
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 0 });
      await http.post(`/cuentas/${banco}/movimientos`).send({ delta: 2000, concepto: 'Puso plata' });
      expect(await bitacora('caja.movimiento')).toHaveLength(1);
    });
  });

  describe('cuenta corriente: apertura automática por evento cliente.creado', () => {
    // GET /cuentas-corrientes/:clienteId — inmediatamente después de POST /clientes, la cuenta
    // corriente ya existe en saldo $0: OnClienteCreadoHandler escucha `cliente.creado` y la abre
    // (camino rápido del DomainEventBus, awaited antes de que POST /clientes responda).
    it('un cliente recién registrado ya tiene su cuenta corriente en $0', async () => {
      const clienteId = await registrarCliente();

      const respuesta = await http.get(`/cuentas-corrientes/${clienteId}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ clienteId, saldoDeudor: 0, movimientos: [] });
    });

    // GET /cuentas-corrientes/:clienteId — un cliente que nunca se registró (id inexistente) no
    // tiene cuenta corriente: 404 (el controller traduce el `null` del caso de uso a NotFoundException).
    it('responde 404 si el cliente no tiene cuenta corriente', async () => {
      const respuesta = await http.get('/cuentas-corrientes/00000000-0000-4000-8000-000000000099');

      expect(respuesta.status).toBe(404);
    });
  });

  describe('POST /cuentas-corrientes/:clienteId/abonos', () => {
    // POST /cuentas-corrientes/:clienteId/abonos — abono manual (origen 'ajuste'); reduce el
    // saldo deudor (acá lo deja negativo, "cliente a favor" — el dominio no lo prohíbe) y
    // devuelve la cuenta actualizada.
    it('registra un abono manual y reduce el saldo deudor', async () => {
      const clienteId = await registrarCliente();

      const respuesta = await http.post(`/cuentas-corrientes/${clienteId}/abonos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 15000 });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ clienteId, saldoDeudor: -15000 });
      expect(respuesta.body.movimientos).toHaveLength(1);
      expect(respuesta.body.movimientos[0]).toMatchObject({ tipo: 'abono', monto: 15000, origen: 'ajuste' });
    });

    // POST /cuentas-corrientes/:clienteId/abonos — repetir la MISMA referenciaId no vuelve a
    // aplicar el abono (idempotencia, ver AbonarCuentaCorrienteUseCase.yaAplico).
    it('no duplica el abono si se repite la misma referenciaId', async () => {
      const clienteId = await registrarCliente();

      await http.post(`/cuentas-corrientes/${clienteId}/abonos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 15000, referenciaId: 'ajuste-1' });
      const segundo = await http
        .post(`/cuentas-corrientes/${clienteId}/abonos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 15000, referenciaId: 'ajuste-1' });

      expect(segundo.status).toBe(201);
      expect(segundo.body).toMatchObject({ saldoDeudor: -15000 });
      expect(segundo.body.movimientos).toHaveLength(1);
    });
  });

  /**
   * COBRAR LA LIBRETA: el acto que antes eran dos.
   *
   * Lo que se protege: que la plata del fiado ENTRE A LA CAJA al mismo tiempo
   * que baja la deuda. Antes el sistema le pedía al comerciante anotar el mismo
   * pago dos veces —una en Fiado y otra en Caja—, y el que se olvidaba de la
   * segunda cerraba con plata de más y dejaba de creerle al arqueo.
   */
  describe('POST /cuentas-corrientes/:clienteId/pagos', () => {
    async function clienteQueDebe(monto: number): Promise<string> {
      const clienteId = await registrarCliente();
      const cargado = await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto });
      expect(cargado.status).toBe(201);
      return clienteId;
    }

    it('baja la deuda Y la plata entra a la caja, de una', async () => {
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta();

      const pago = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000, cuentaId, medioPago: 'efectivo' });

      expect(pago.status).toBe(201);
      expect(pago.body.saldoDeudor).toBe(10000);
      const cuentas = await http.get('/cuentas');
      expect(cuentas.body.find((c: { id: string }) => c.id === cuentaId).saldo).toBe(20000);
    });

    // Auditoría del 03-11-2026: $5.000 pegados a la deuda propuesta quedaron
    // en $217.505.000 y entraron a la caja sin una pregunta.
    it('un pago mayor que la deuda no se anota sin confirmar; confirmado, le queda a favor', async () => {
      const clienteId = await clienteQueDebe(21750);
      const cuentaId = await crearCuenta();

      const sinConfirmar = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 217505000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'pago-1' });
      expect(sinConfirmar.status).toBe(409);
      expect(sinConfirmar.body).toMatchObject({ code: 'PAGO_MAYOR_QUE_LA_DEUDA', monto: 217505000, deuda: 21750 });
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas-corrientes/${clienteId}`)).saldoDeudor).toBe(21750);
      expect((await http.get('/cuentas')).body.find((c: { id: string }) => c.id === cuentaId).saldo).toBe(0);

      const confirmado = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 30000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'pago-2', aceptaSaldoAFavor: true });
      expect(confirmado.status).toBe(201);
      expect(confirmado.body.saldoDeudor).toBe(-8250);
    });

    // Auditoría del 03-11-2026: un pago mal anotado no se podía deshacer.
    it('anular un pago con la clave de un admin vuelve la deuda y saca la plata de la caja; dos veces es una', async () => {
      const clienteId = await clienteQueDebe(21750);
      const cuentaId = await crearCuenta();
      await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 5000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'pago-mal' });
      expect((await http.get('/cuentas')).body.find((c: { id: string }) => c.id === cuentaId).saldo).toBe(5000);

      const sinClave = await http.post(`/cuentas-corrientes/${clienteId}/pagos/anulacion`).send({ referenciaId: 'fiado:pago-mal' });
      expect(sinClave.status).toBe(409);
      expect(cuerpoDe<Cuerpo>(sinClave).code).toBe('CLAVE_INCORRECTA');

      const anular = () =>
        http
          .post(`/cuentas-corrientes/${clienteId}/pagos/anulacion`)
          .send({ referenciaId: 'fiado:pago-mal', clave: CLAVE_DE_ADMIN_E2E });
      const anulado = await anular();
      expect(anulado.status).toBe(201);
      expect(anulado.body.saldoDeudor).toBe(21750);
      expect((await anular()).body.saldoDeudor).toBe(21750);
      expect((await http.get('/cuentas')).body.find((c: { id: string }) => c.id === cuentaId).saldo).toBe(0);
      const movimientos = await http.get(`/cuentas/${cuentaId}/movimientos`);
      expect(movimientos.body.map((m: { delta: number }) => m.delta).sort()).toEqual([-5000, 5000]);

      const { deudores } = cuerpoDe<Cuerpo>(await http.get('/cuentas-corrientes/deudores'));
      expect(deudores.find((d) => d.clienteId === clienteId)?.ultimoPago).toBeNull();
    });

    it('el movimiento de caja dice de quién es el pago', async () => {
      // "Pago de fiado" a secas no sirve: al cerrar hay que poder explicar cada
      // entrada del cajón.
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta();

      await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000, cuentaId, medioPago: 'efectivo' });

      const movimientos = await http.get(`/cuentas/${cuentaId}/movimientos`);
      expect(movimientos.body[0].concepto).toContain('Pago de fiado');
      expect(movimientos.body[0].delta).toBe(20000);
    });

    it('SIN cuenta no toca la caja: hay abonos que no son plata', async () => {
      // Un ajuste, una mercadería devuelta a cuenta, un perdón de deuda:
      // meterlos a la caja inventaría un ingreso que nunca existió.
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta();

      const pago = await http.post(`/cuentas-corrientes/${clienteId}/pagos`).send({ monto: 20000, clave: CLAVE_DE_ADMIN_E2E });

      expect(pago.body.saldoDeudor).toBe(10000);
      const cuentas = await http.get('/cuentas');
      expect(cuentas.body.find((c: { id: string }) => c.id === cuentaId).saldo).toBe(0);
    });

    it('rebajar sin que entre plata pide la clave de un admin y queda en la bitácora; la lista dice desde cuándo debe', async () => {
      const clienteId = await clienteQueDebe(30000);
      const sinClave = await http.post(`/cuentas-corrientes/${clienteId}/pagos`).send({ monto: 5000 });
      expect(sinClave.status).toBe(409);
      expect(cuerpoDe<Cuerpo>(sinClave).code).toBe('CLAVE_INCORRECTA');
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas-corrientes/${clienteId}`)).saldoDeudor).toBe(30000);

      await http.post(`/cuentas-corrientes/${clienteId}/pagos`).send({ monto: 5000, clave: CLAVE_DE_ADMIN_E2E });
      const filas: Array<{ detalle: string }> = await app.get(DataSource).query(`SELECT detalle FROM identidad_auditoria WHERE que = 'fiado.rebaja'`);
      expect(filas).toHaveLength(1);
      expect(filas[0].detalle).toMatch(/^Rebajó \$5\.000 de la deuda de /);

      const caja = await crearCuenta();
      await http.post(`/cuentas-corrientes/${clienteId}/pagos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 2000, cuentaId: caja, medioPago: 'efectivo' });
      const { deudores } = cuerpoDe<Cuerpo>(await http.get('/cuentas-corrientes/deudores'));
      const deudor = deudores.find((d) => d.clienteId === clienteId)!;
      expect(deudor.saldoDeudor).toBe(23000);
      expect(typeof deudor.debeDesde).toBe('string');
      expect(deudor.ultimoPago).toMatchObject({ monto: 2000 });
    });

    it('en la cuenta del cliente, la rebaja sin plata no se confunde con un pago', async () => {
      // Revisión del front del 15-09: el pago en efectivo y la deuda perdonada
      // se veían iguales. La pantalla los separa por la referencia.
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta();

      await http.post(`/cuentas-corrientes/${clienteId}/pagos`).send({ monto: 5000, claveIdempotencia: 'perdon-1', clave: CLAVE_DE_ADMIN_E2E });
      await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 5000, cuentaId, medioPago: 'efectivo', claveIdempotencia: 'pago-1' });

      const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
      const refs = (cuenta.body as { movimientos: { tipo: string; referenciaId: string }[] }).movimientos
        .filter((m) => m.tipo === 'abono')
        .map((m) => m.referenciaId)
        .sort();
      expect(refs).toEqual(['fiado:pago-1', 'rebaja:perdon-1']);
    });

    it('pagar de más, confirmado, deja saldo a favor y no revienta', async () => {
      const clienteId = await clienteQueDebe(10000);
      const cuentaId = await crearCuenta();

      // Desde el 03-11-2026 pagar de más se confirma (ver el caso de arriba).
      const pago = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 15000, cuentaId, medioPago: 'efectivo', aceptaSaldoAFavor: true });

      expect(pago.body.saldoDeudor).toBe(-5000);
      // Y la caja recibió los 15.000 de verdad, que es lo que hay en el cajón.
      const cuentas = await http.get('/cuentas');
      expect(cuentas.body.find((c: { id: string }) => c.id === cuentaId).saldo).toBe(15000);
    });

    it('el medio de pago viaja: el arqueo separa el efectivo del resto', async () => {
      const clienteId = await clienteQueDebe(30000);
      const cuentaId = await crearCuenta();

      await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000, cuentaId, medioPago: 'transferencia' });

      const movimientos = await http.get(`/cuentas/${cuentaId}/movimientos`);
      expect(movimientos.body[0].medioPago).toBe('transferencia');
    });
  });

  /**
   * La deuda que ya venía del cuaderno.
   *
   * Sin esto, estrenar el sistema obligaba a elegir entre dos mentiras: perder
   * lo que el barrio ya debe, o inventar ventas que nunca pasaron por el
   * mostrador y que ensuciarían los reportes y el libro del SII.
   */
  describe('POST /cuentas-corrientes/:clienteId/cargos', () => {
    it('carga la deuda vieja y queda debiendo eso', async () => {
      const clienteId = await registrarCliente();

      const cargado = await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 45000 });

      expect(cargado.status).toBe(201);
      expect(cargado.body.saldoDeudor).toBe(45000);
      expect(cargado.body.movimientos[0]).toMatchObject({ tipo: 'cargo', origen: 'ajuste' });
    });

    it('NO inventa una venta: no aparece en los reportes ni en el libro', async () => {
      const clienteId = await registrarCliente();
      await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 45000 });

      const ventas = await http.get('/ventas');

      expect(ventas.body.items).toHaveLength(0);
    });
  });

  describe('varios movimientos a la vez sobre la misma cuenta corriente', () => {
    /**
     * EL BUG: el kardex se persistía borrando TODAS las filas de la cuenta e
     * insertando la lista que traía el agregado en memoria. Con dos escrituras
     * a la vez sobre el mismo cliente, las dos leían el mismo kardex, cada una
     * agregaba lo suyo, y la segunda borraba e insertaba SIN el movimiento de
     * la primera: esa deuda desaparecía de la cuenta, saldo incluido.
     *
     * Contra Postgres a propósito: en memoria no hay concurrencia que lo
     * reproduzca.
     */
    it('cinco abonos simultáneos quedan los cinco', async () => {
      const clienteId = await registrarCliente();

      const respuestas = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          http.post(`/cuentas-corrientes/${clienteId}/abonos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 1000, referenciaId: `abono-${i}` }),
        ),
      );

      expect(respuestas.every((r) => r.status === 201)).toBe(true);
      const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(cuenta.body.movimientos).toHaveLength(5);
      expect(cuenta.body.saldoDeudor).toBe(-5000);
    });

    it('el saldo y el kardex cuentan la misma historia', async () => {
      // Es lo que ve el comerciante cuando pregunta "¿cuánto me debe?": el
      // saldo tiene que ser exactamente la suma de lo que está anotado.
      const clienteId = await registrarCliente();

      await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          http.post(`/cuentas-corrientes/${clienteId}/abonos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 1000, referenciaId: `abono-${i}` }),
        ),
      );

      const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
      const segunElKardex = cuenta.body.movimientos.reduce(
        (saldo: number, m: { tipo: string; monto: number }) =>
          m.tipo === 'cargo' ? saldo + m.monto : saldo - m.monto,
        0,
      );
      expect(cuenta.body.saldoDeudor).toBe(segunElKardex);
      // Coincidir no alcanza: cuando una escritura pisaba a la otra, se perdían
      // el movimiento Y el saldo a la vez, o sea que seguían cuadrando entre
      // ellos con la plata equivocada.
      expect(cuenta.body.movimientos).toHaveLength(5);
      expect(cuenta.body.saldoDeudor).toBe(-5000);
    });

    it('la misma referencia repetida en paralelo se aplica una sola vez', async () => {
      const clienteId = await registrarCliente();

      await Promise.all(
        Array.from({ length: 4 }, () =>
          http.post(`/cuentas-corrientes/${clienteId}/abonos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 1000, referenciaId: 'el-mismo' }),
        ),
      );

      const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(cuenta.body.movimientos).toHaveLength(1);
      expect(cuenta.body.saldoDeudor).toBe(-1000);
    });
  });

  describe('cobros: ciclo completo (caja + cuenta corriente)', () => {
    // POST /cobros — registra un cobro imputado a una venta (autocontenible: RegistrarCobroUseCase
    // no valida la venta contra el módulo `ventas`, recibe el saldoPendiente ya calculado por el
    // caller). El evento `cobro.registrado` (OnCobroRegistradoHandler) 1) acredita la caja destino
    // y 2) abona la cuenta corriente del cliente — ambos verificables por API.
    it('registra un cobro y acredita la caja destino y la cuenta corriente del cliente', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });

      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000050'), monto: 5000, saldoPendiente: 5000 }],
      });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ id: expect.any(String), total: 5000 });

      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body).toMatchObject({ saldo: 5000 });

      const ctaCte = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(ctaCte.body).toMatchObject({ saldoDeudor: -5000 });
      expect(ctaCte.body.movimientos).toEqual(
        expect.arrayContaining([expect.objectContaining({ tipo: 'abono', monto: 5000, origen: 'cobro' })]),
      );
    });

    // Revisión del 28-11: con una venta inventada y "por transferencia",
    // POST /cobros le bajaba la deuda a cualquier cliente sin clave.
    it('una venta que no existe, o que es de otro cliente, no se cobra y no le baja la deuda a nadie', async () => {
      const clienteId = await registrarCliente();
      await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000 });
      const otro = await registrarCliente({ nombre: 'Otro vecino' });
      const ventaDelOtro = await ventaParaCobrar(app.get(DataSource), otro);
      const cuentaId = await crearCuenta();
      const cobrar = (ventaId: string) =>
        http.post('/cobros').send({
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'transferencia',
          cuentaDestinoId: cuentaId,
          imputaciones: [{ ventaId, monto: 20000, saldoPendiente: 20000 }],
        });

      for (const ventaId of ['00000000-0000-4000-8000-0000000000aa', ventaDelOtro, 'no-es-un-id']) {
        const respuesta = await cobrar(ventaId);
        expect(respuesta.status).toBe(404);
        expect(cuerpoDe<Cuerpo>(respuesta).code).toBe('VENTA_DEL_COBRO_NO_ENCONTRADA');
      }
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas-corrientes/${clienteId}`)).saldoDeudor).toBe(20000);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(0);
    });

    // GET /cobros/:id — consulta un cobro recién registrado.
    it('consulta un cobro por id', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const registrado = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000050'), monto: 5000, saldoPendiente: 5000 }],
      });

      const respuesta = await http.get(`/cobros/${registrado.body.id}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ id: registrado.body.id, clienteId, total: 5000 });
    });

    // PATCH /cobros/:id/anular — revierte el cobro: debita la caja y vuelve a cargar la cta cte
    // del cliente (OnCobroAnuladoHandler, mirror del handler de registro).
    it('anula un cobro y revierte la caja y la cuenta corriente', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta();
      const registrado = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000050'), monto: 5000, saldoPendiente: 5000 }],
      });
      expect((await http.get(`/cuentas/${cuentaId}`)).body.saldo).toBe(5000);

      // Sin la clave de un administrador no se anula: la caja sigue esperando la plata.
      const cobroId = cuerpoDe<{ id: string }>(registrado).id;
      const sinClave = await http.patch(`/cobros/${cobroId}/anular`);
      expect(sinClave.status).toBe(409);
      expect(cuerpoDe<Cuerpo>(sinClave).code).toBe('CLAVE_INCORRECTA');
      expect(cuerpoDe<{ saldo: number }>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(5000);

      const anulado = await http.patch(`/cobros/${cobroId}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E });
      expect(anulado.status).toBe(200);

      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body).toMatchObject({ saldo: 0 });

      const ctaCte = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(ctaCte.body).toMatchObject({ saldoDeudor: 0 });
    });
  });

  describe('el cobro entra a la caja y baja la deuda, o no pasa nada', () => {
    /**
     * EL BUG: eran dos escrituras separadas. La caja se acreditaba, el abono a
     * la cuenta corriente fallaba, y el reintento hacía no-op en la caja y
     * volvía a fallar en la cuenta, con backoff, para siempre. Estado final
     * permanente: la plata entró y la deuda del cliente nunca bajó — al cliente
     * le seguían cobrando algo que ya había pagado.
     */
    it('un cobro mueve la caja y la deuda en la misma medida', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const ventaId = await ventaEmitida(clienteId, 10000);

      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId, monto: 10000, saldoPendiente: 10000 }],
      });
      expect(respuesta.status).toBe(201);

      const caja = await http.get(`/cuentas/${cuentaId}`);
      const cuentaCorriente = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(caja.body.saldo).toBe(10000);
      // La venta cargó 10.000 y el cobro abonó 10.000: queda en cero.
      expect(cuentaCorriente.body.saldoDeudor).toBe(0);
      expect(
        cuentaCorriente.body.movimientos.filter((m: { origen: string }) => m.origen === 'cobro'),
      ).toHaveLength(1);
    });

    it('reintentar el mismo cobro no lo aplica dos veces en ninguno de los dos lados', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const ventaId = await ventaEmitida(clienteId, 10000);

      const cobro = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId, monto: 10000, saldoPendiente: 10000 }],
      });
      // Se reentrega el evento tal como lo haría el poller del outbox.
      await reentregarCobro(cobro.body.id);

      const caja = await http.get(`/cuentas/${cuentaId}`);
      const cuentaCorriente = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(caja.body.saldo).toBe(10000);
      expect(cuentaCorriente.body.saldoDeudor).toBe(0);
    });

    it('el cliente sin cuenta corriente abierta igual recibe su abono', async () => {
      // Era la causa conocida del estado permanente: el abono lanzaba
      // `CuentaCorrienteNoEncontrada` y la plata quedaba en la caja sin bajar
      // ninguna deuda, para siempre.
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const ventaId = await ventaEmitida(clienteId, 10000);
      await borrarCuentaCorriente(clienteId);

      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId, monto: 10000, saldoPendiente: 10000 }],
      });

      expect(respuesta.status).toBe(201);
      expect((await http.get(`/cuentas/${cuentaId}`)).body.saldo).toBe(10000);
      const cuentaCorriente = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(cuentaCorriente.body.saldoDeudor).toBe(-10000);
    });
  });

  describe('el servidor no le cree al cliente cuánto se debe', () => {
    /**
     * EL BUG: `POST /cobros` recibía `monto` y `saldoPendiente` calculados en el
     * navegador y los usaba tal cual. Un bug del front (o alguien con curl)
     * podía imputar $50.000 a una venta de $2.000: la caja se inflaba y al
     * cliente le quedaba un saldo a favor que nadie le debe.
     */
    const cobrar = (clienteId: string, cuentaId: string, ventaId: string, monto: number, declarado = monto) =>
      http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        cuentaDestinoId: cuentaId,
        imputaciones: [{ ventaId, monto, saldoPendiente: declarado }],
      });

    it('rechaza imputar más de lo que la venta tiene pendiente', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const ventaId = await ventaEmitida(clienteId, 2000);

      // El cliente MIENTE diciendo que quedan 50.000 pendientes.
      const respuesta = await cobrar(clienteId, cuentaId, ventaId, 50000, 50000);

      expect(respuesta.status).toBe(409);
      // La regla es del dominio (RN-09); lo que faltaba era comprobarla contra
      // el saldo del servidor en vez del que mandaba el navegador.
      expect(respuesta.body.code).toBe('IMPUTACION_EXCEDE_PENDIENTE');
      // Y nada se movió: ni la caja ni la deuda.
      expect((await http.get(`/cuentas/${cuentaId}`)).body.saldo).toBe(0);
      expect((await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor).toBe(2000);
    });

    it('acepta cobrar exactamente lo que se debe', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const ventaId = await ventaEmitida(clienteId, 2000);

      expect((await cobrar(clienteId, cuentaId, ventaId, 2000)).status).toBe(201);
      expect((await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor).toBe(0);
    });

    it('un pago parcial deja pendiente el resto, y el segundo cobro no puede exceder eso', async () => {
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const ventaId = await ventaEmitida(clienteId, 10000);

      expect((await cobrar(clienteId, cuentaId, ventaId, 4000)).status).toBe(201);
      // Quedan 6.000: pedir 7.000 tiene que rebotar.
      expect((await cobrar(clienteId, cuentaId, ventaId, 7000, 10000)).status).toBe(409);
      expect((await cobrar(clienteId, cuentaId, ventaId, 6000)).status).toBe(201);
      expect((await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor).toBe(0);
    });

    it('una venta sin cargo registrado se acepta: frenar el cobro sería peor', async () => {
      // No se puede afirmar nada de lo que le falta a esa venta, y la plata ya
      // está sobre el mostrador. Es el único caso donde se le cree al que
      // llama (la venta sí tiene que existir y ser del cliente, desde el 28-11).
      const clienteId = await registrarCliente();
      const cuentaId = await crearCuenta({ saldoInicial: 0 });

      const respuesta = await cobrar(
        clienteId,
        cuentaId,
        await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000050'),
        5000,
      );

      expect(respuesta.status).toBe(201);
      expect((await http.get(`/cuentas/${cuentaId}`)).body.saldo).toBe(5000);
    });
  });

  describe('cierre de caja', () => {
    /**
     * La caja se abre con la hora REAL, como en el mostrador: el arqueo cuenta
     * los movimientos desde la apertura, así que una fecha inventada en el
     * pasado se tragaría movimientos anteriores (el saldo inicial de la cuenta
     * entre ellos) y los contaría doble. La pausa separa la creación de la
     * cuenta de la apertura de la caja en el reloj.
     */
    const abrirCaja = async (cuentaId: string) => {
      await new Promise((r) => setTimeout(r, 30));
      return http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });
    };

    // El día completo del flujo cuadrado: abrir congela el saldo, el arqueo lo
    // calcula el SERVIDOR desde el kardex, y el cierre solo recibe lo contado.
    it('abre con la foto del saldo, arquea en el servidor y cierra con lo contado', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 50000 });

      const abierta = await abrirCaja(cuentaId);
      expect(abierta.status).toBe(201);
      expect(abierta.body.saldoAlAbrir).toBe(50000);

      // El día: entran $12.000 en efectivo, $8.000 por débito y salen $3.000.
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: 12000, concepto: 'Cobro mostrador', medioPago: 'efectivo' });
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: 8000, concepto: 'Cobro con débito', medioPago: 'debito' });
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: -3000, concepto: 'Hielo del quiosco', medioPago: 'efectivo' });

      // El arqueo en vivo, calculado en el servidor: el débito NO está en el cajón.
      const arqueo = await http.get(`/cierre-caja/${abierta.body.id}/arqueo`);
      expect(arqueo.status).toBe(200);
      expect(arqueo.body.saldoInicial).toBe(50000);
      expect(arqueo.body.enCajon).toBe(59000);
      expect(arqueo.body.otrosMedios).toBe(8000);
      expect(arqueo.body.entradasEfectivo).toBe(12000);
      expect(arqueo.body.salidasEfectivo).toBe(3000);

      // Se cierra contando justo: el descuadre es 0 y el resumen lo armó el servidor.
      const cerrada = await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 59000 });
      expect(cerrada.status).toBe(200);
      expect(cerrada.body.descuadre).toBe(0);

      // Queda en el historial con el resumen congelado y quién lo hizo.
      const historial = await http.get(`/cierre-caja?cuentaId=${cuentaId}`);
      expect(historial.status).toBe(200);
      expect(historial.body).toHaveLength(1);
      const [cierre] = historial.body;
      expect(cierre.estado).toBe('cerrado');
      expect(cierre.resumen).toMatchObject({
        cobros: 12000,
        egresos: 3000,
        saldoInicial: 50000,
        saldoFinal: 59000,
        descuadre: 0,
      });
      expect(cierre.cerradoEn).not.toBeNull();
    });

    // Auditoría del 03-11-2026: se cerró contando $39.700, se dejaron los $20.000
    // de sencillo de siempre y al abrir salió un faltante de $19.700 que no era.
    it('al cerrar se dice cuánto queda para mañana: lo demás es un retiro, y la caja de mañana abre sin faltante', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 20000 });
      const abierta = await abrirCaja(cuentaId);
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: 19700, concepto: 'Cobro', medioPago: 'efectivo' });

      const deMas = await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 39700, dejaEnCajon: 50000 });
      expect(deMas.status).toBe(422);
      expect(cuerpoDe<Cuerpo>(deMas).code).toBe('RETIRO_INVALIDO');

      const cerrada = await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 39700, dejaEnCajon: 20000 });
      expect(cerrada.status).toBe(200);
      expect(cerrada.body.descuadre).toBe(0);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(20000);
      const movimientos = await http.get(`/cuentas/${cuentaId}/movimientos`);
      expect(movimientos.body[0]).toMatchObject({ delta: -19700, concepto: 'Retiro al cerrar la caja: $19.700' });

      const manana = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString(), contado: 20000 });
      expect(manana.status).toBe(201);
      expect(manana.body.ajusteAlAbrir).toBe(0);
    });

    // Revisión del 28-11: el retiro al cerrar se anotaba con `.catch(() =>
    // undefined)`. Si chocaba con una venta que subía, se perdía, y la apertura
    // de mañana le cargaba un "faltó al abrir" por todo lo que se llevó.
    it('si el retiro al cerrar no quedó anotado, la apertura siguiente lo asienta en vez de cobrarlo como faltante', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 30000 });
      const abierta = await abrirCaja(cuentaId);
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: 150000, concepto: 'Cobro', medioPago: 'efectivo' });
      const cerrada = await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(abierta).id}/cerrar`).send({ contado: 180000, dejaEnCajon: 30000 });
      expect(cerrada.status).toBe(200);
      // El retiro que se perdió: sin su movimiento y con la caja en lo contado.
      const sql = app.get(DataSource);
      const referencia = `retiro-al-cerrar:${cuerpoDe<Cuerpo>(abierta).id}`;
      await sql.query(`DELETE FROM tesoreria_movimientos_caja WHERE referencia_id = $1`, [referencia]);
      await sql.query(`UPDATE tesoreria_cajas SET saldo_actual = 180000 WHERE id = $1`, [cuentaId]);

      await new Promise((r) => setTimeout(r, 30));
      const manana = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString(), contado: 30000 });
      expect(manana.status).toBe(201);
      expect(manana.body).toMatchObject({ saldoAlAbrir: 30000, ajusteAlAbrir: 0 });
      const asentado = await sql.query<Array<{ delta: number }>>(
        `SELECT delta FROM tesoreria_movimientos_caja WHERE referencia_id = $1`,
        [referencia],
      );
      expect(asentado.map((m) => Number(m.delta))).toEqual([-150000]);
    });

    // Auditoría del front del 12-11 (S16): contó $49.700 por error (había
    // $39.700) y dejó $20.000. Al reabrir y contar bien, el retiro seguía
    // dentro del turno y el sistema decía que sobraban $29.700.
    it('reabrir un cierre deshace el retiro al cerrar: el turno se vuelve a contar entero', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 39700 });
      const abierta = await abrirCaja(cuentaId);
      const cierreId = cuerpoDe<Cuerpo>(abierta).id;
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 49700, dejaEnCajon: 20000 });
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(20000);

      const reabierto = await http.post(`/cierre-caja/${cierreId}/reabrir`).send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'conté mal' });
      expect(reabierto.status).toBe(201);
      const nuevo = cuerpoDe<{ nuevoCierreId: string }>(reabierto).nuevoCierreId;
      const arqueo = cuerpoDe<Cuerpo>(await http.get(`/cierre-caja/${nuevo}/arqueo`));
      expect(arqueo.enCajon).toBe(39700);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(39700);
      // Reabrir dos veces no existe, pero el deshacer es de una vez por cierre.
      const cerradaBien = await http.patch(`/cierre-caja/${nuevo}/cerrar`).send({ contado: 39700, dejaEnCajon: 20000 });
      expect(cuerpoDe<Cuerpo>(cerradaBien).descuadre).toBe(0);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(20000);
    });

    it('EL SERVIDOR NO LE CREE AL NAVEGADOR: el cierre graba el kardex aunque el cajero cuente otra cosa', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 10000 });
      const abierta = await abrirCaja(cuentaId);
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: 5000, concepto: 'Cobro', medioPago: 'efectivo' });

      // Contó $12.000 donde debería haber $15.000: faltan $3.000 y queda escrito.
      const cerrada = await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 12000 });
      expect(cerrada.body.descuadre).toBe(-3000);

      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${cuentaId}`)).body;
      expect(cierre.resumen.descuadre).toBe(-3000);
    });

    it('el billetaje que suma exacto queda guardado; el que no, rechaza el cierre', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 20000 });
      const abierta = await abrirCaja(cuentaId);

      const malContado = await http
        .patch(`/cierre-caja/${abierta.body.id}/cerrar`)
        .send({ contado: 20000, billetaje: { '10000': 1 } });
      expect(malContado.status).toBe(409);

      const cerrada = await http
        .patch(`/cierre-caja/${abierta.body.id}/cerrar`)
        .send({ contado: 20000, billetaje: { '10000': 1, '5000': 2 } });
      expect(cerrada.status).toBe(200);

      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${cuentaId}`)).body;
      expect(cierre.billetaje).toEqual({ '10000': 1, '5000': 2 });
    });

    /**
     * EL FALTANTE SE COBRA UNA SOLA VEZ. Antes el cierre decía "faltaron
     * $3.000" pero la cuenta seguía en $15.000; al abrir, la pantalla comparaba
     * lo contado contra eso y anotaba los mismos $3.000 como "faltó al abrir".
     */
    it('al cerrar la caja queda en lo contado, y al abrir contando lo mismo no hay otro faltante', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 10000 });
      const abierta = await abrirCaja(cuentaId);
      await http.post(`/cuentas/${cuentaId}/movimientos`).send({ delta: 5000, concepto: 'Cobro', medioPago: 'efectivo' });
      const cerrada = await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(abierta).id}/cerrar`).send({ contado: 12000 });
      expect(cuerpoDe<Cuerpo>(cerrada).descuadre).toBe(-3000);
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas/${cuentaId}`)).saldo).toBe(12000);

      await new Promise((r) => setTimeout(r, 30));
      const otra = await http.post('/cierre-caja').send({ cuentaId, contado: 12000 });
      expect(otra.status).toBe(201);
      expect(otra.body).toMatchObject({ saldoAlAbrir: 12000, ajusteAlAbrir: 0, descuadreAnteriorAsentado: 0 });
      const [nuevo] = cuerpoDe<Cuerpo[]>(await http.get(`/cierre-caja?cuentaId=${cuentaId}`));
      expect(nuevo.ajusteAlAbrir).toBe(0);
    });

    // Revisión del 28-11 (hallazgo 8): el negocio nuevo abría con $20.000 y
    // leía en rojo "había $20.000 más que lo anotado", también en el papel.
    it('la primera apertura de una caja no se compara: parte con lo contado, sin ajuste', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const primera = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString(), contado: 20000 });
      expect(primera.status).toBe(201);
      expect(primera.body).toMatchObject({ saldoAlAbrir: 20000, ajusteAlAbrir: 0 });
      const [cierre] = cuerpoDe<Cuerpo[]>(await http.get(`/cierre-caja?cuentaId=${cuentaId}`));
      expect(cierre.ajusteAlAbrir).toBe(0);
      const [movimiento] = cuerpoDe<Array<{ delta: number; concepto: string }>>(await http.get(`/cuentas/${cuentaId}/movimientos`));
      expect(movimiento).toMatchObject({ delta: 20000, concepto: 'La caja partió con $20.000 (primera apertura)' });
    });

    it('abrir contando otra cosa anota solo la diferencia, antes de la apertura y fuera del turno', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 10000 });
      const abierta = await abrirCaja(cuentaId);
      await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(abierta).id}/cerrar`).send({ contado: 10000 });
      await new Promise((r) => setTimeout(r, 30));

      const otra = await http.post('/cierre-caja').send({ cuentaId, contado: 9500 });
      expect(otra.body).toMatchObject({ saldoAlAbrir: 9500, ajusteAlAbrir: -500 });
      const arqueo = cuerpoDe<Cuerpo>(await http.get(`/cierre-caja/${cuerpoDe<Cuerpo>(otra).id}/arqueo`));
      expect(arqueo.enCajon).toBe(9500);
      expect(arqueo.salidasEfectivo).toBe(0);
      const [nuevo] = cuerpoDe<Cuerpo[]>(await http.get(`/cierre-caja?cuentaId=${cuentaId}`));
      expect(nuevo.ajusteAlAbrir).toBe(-500);
    });

    it('un cierre de antes del arreglo se asienta al abrir: su faltante no vuelve como faltó al abrir', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 10000 });
      const abierta = await abrirCaja(cuentaId);
      await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(abierta).id}/cerrar`).send({ contado: 9000 });
      // Como los cierres de producción de antes: sin el asiento y con el saldo viejo.
      const db = app.get(DataSource);
      await db.query(`DELETE FROM tesoreria_movimientos_caja WHERE referencia_id = $1`, [`descuadre-cierre:${cuerpoDe<Cuerpo>(abierta).id}`]);
      await db.query(`UPDATE tesoreria_cajas SET saldo_actual = 10000 WHERE id = $1`, [cuentaId]);
      await new Promise((r) => setTimeout(r, 30));

      const otra = await http.post('/cierre-caja').send({ cuentaId, contado: 9000 });
      expect(otra.body).toMatchObject({ saldoAlAbrir: 9000, ajusteAlAbrir: 0, descuadreAnteriorAsentado: -1000 });
    });

    it('solo el último cierre del local se puede reabrir, y el historial lo dice', async () => {
      const hash = await app.get(BcryptHashService).hashear('clave-e2e');
      await app.get(DataSource).query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [hash, USUARIO_ID_PRUEBA]);
      const cuentaId = await crearCuenta({ saldoInicial: 5000 });
      const primero = await abrirCaja(cuentaId);
      await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(primero).id}/cerrar`).send({ contado: 5000 });
      const segundo = await abrirCaja(cuentaId);
      await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(segundo).id}/cerrar`).send({ contado: 5000 });

      const historial = cuerpoDe<Array<{ id: string; reabrible: boolean }>>(await http.get(`/cierre-caja?cuentaId=${cuentaId}`));
      expect(historial.find((c) => c.id === cuerpoDe<Cuerpo>(primero).id)?.reabrible).toBe(false);
      expect(historial.find((c) => c.id === cuerpoDe<Cuerpo>(segundo).id)?.reabrible).toBe(true);

      const viejo = await http.post(`/cierre-caja/${cuerpoDe<Cuerpo>(primero).id}/reabrir`).send({ clave: 'clave-e2e', motivo: 'revisar' });
      expect(viejo.status).toBe(409);
      expect(cuerpoDe<Cuerpo>(viejo).code).toBe('CIERRE_NO_ES_EL_ULTIMO');
      const ultimo = await http.post(`/cierre-caja/${cuerpoDe<Cuerpo>(segundo).id}/reabrir`).send({ clave: 'clave-e2e', motivo: 'revisar' });
      expect(ultimo.status).toBe(201);
    });

    /**
     * El turno reabierto vuelve a contar SU caja. Que otra caja del local se
     * haya cerrado después no lo impide (antes se contaba por local).
     */
    it('el último cierre de una caja se reabre aunque otra caja del local haya cerrado después', async () => {
      const hash = await app.get(BcryptHashService).hashear('clave-e2e');
      await app.get(DataSource).query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [hash, USUARIO_ID_PRUEBA]);
      const primera = await crearCuenta({ nombre: 'Caja 1', saldoInicial: 5000 });
      const segunda = await crearCuenta({ nombre: 'Caja 2', saldoInicial: 3000 });
      const deLaPrimera = await abrirCaja(primera);
      await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(deLaPrimera).id}/cerrar`).send({ contado: 5000 });
      const deLaSegunda = await abrirCaja(segunda);
      await http.patch(`/cierre-caja/${cuerpoDe<Cuerpo>(deLaSegunda).id}/cerrar`).send({ contado: 3000 });

      const historial = cuerpoDe<Array<{ id: string; reabrible: boolean }>>(await http.get(`/cierre-caja?cuentaId=${primera}`));
      expect(historial.find((c) => c.id === cuerpoDe<Cuerpo>(deLaPrimera).id)?.reabrible).toBe(true);
      const reabierto = await http
        .post(`/cierre-caja/${cuerpoDe<Cuerpo>(deLaPrimera).id}/reabrir`)
        .send({ clave: 'clave-e2e', motivo: 'faltó un sobre' });
      expect(reabierto.status).toBe(201);
    });

    it('sin lo contado se abre como antes, con lo anotado', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 7000 });
      const abierta = await abrirCaja(cuentaId);
      expect(abierta.body).toMatchObject({ saldoAlAbrir: 7000, ajusteAlAbrir: null });
    });
  });

  /**
   * EL CAJÓN CUENTA SOLO LOS BILLETES QUE DE VERDAD SE MOVIERON.
   *
   * Pagar una factura por transferencia eligiendo la Caja, o anular un gasto
   * que se había pagado con tarjeta, dejaban el movimiento sin medio de pago,
   * y el arqueo cuenta lo que no tiene medio como efectivo: el cierre mostraba
   * un faltante (o un sobrante) que no existía. En vivo, el cajón bajó $714
   * por una transferencia.
   */
  describe('el cajón no cuenta como efectivo lo que no fue efectivo', () => {
    /** Lo que muestra el arqueo del turno: lo que se movió en la cuenta y, aparte, lo que hay en el cajón. */
    interface Arqueo {
      salidas: number;
      salidasEfectivo: number;
      entradasEfectivo: number;
      enCajon: number;
    }

    /** El cuerpo de la respuesta ya tipado: `.body` llega como `any` y arrastra avisos del linter. */
    const cuerpo = <T>(respuesta: request.Response): T => respuesta.body as T;
    const idDe = (respuesta: request.Response): string => cuerpo<{ id: string }>(respuesta).id;

    const abrirCaja = async (cuentaId: string): Promise<string> => {
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });
      expect(abierta.status).toBe(201);
      return idDe(abierta);
    };

    const arqueoDe = async (cierreId: string): Promise<Arqueo> =>
      cuerpo<Arqueo>(await http.get(`/cierre-caja/${cierreId}/arqueo`));

    /** Una factura de compra recién ingresada (pendiente), con su total ya calculado por el backend. */
    const facturaPendiente = async (opciones: {
      proveedor: string;
      producto: string;
      numero: string;
      cantidad: number;
      precioUnitario: number;
    }): Promise<{ id: string; total: number }> => {
      const proveedor = await http.post('/proveedores').send({ nombre: opciones.proveedor });
      const producto = await http
        .post('/productos')
        .send({ nombre: opciones.producto, precio: opciones.precioUnitario, tasaIva: '19' });
      const factura = await http.post('/facturas-compra').send({
        proveedorId: idDe(proveedor),
        fecha: new Date().toISOString(),
        numeroDocumento: opciones.numero,
        items: [
          {
            productoId: idDe(producto),
            descripcion: opciones.producto,
            cantidad: opciones.cantidad,
            precioUnitario: opciones.precioUnitario,
            tasaIva: '19',
          },
        ],
      });
      expect(factura.status).toBe(201);
      return cuerpo<{ id: string; total: number }>(factura);
    };

    /** Un gasto ya pagado con el medio que se le pase. */
    const gastoPagado = async (opciones: {
      categoria: string;
      descripcion: string;
      monto: number;
      cuentaId: string;
      medioPago: string;
    }): Promise<string> => {
      const categoria = await http.post('/categorias-gasto').send({ nombre: opciones.categoria });
      const gasto = await http.post('/gastos').send({
        categoriaId: idDe(categoria),
        descripcion: opciones.descripcion,
        monto: opciones.monto,
        fecha: new Date().toISOString(),
        cuentaId: opciones.cuentaId,
        medioPago: opciones.medioPago,
      });
      expect(gasto.status).toBe(201);
      return idDe(gasto);
    };

    it('pagar una factura por transferencia desde la Caja no le resta al cajón', async () => {
      const cajaId = await crearCuenta({ nombre: 'Caja', saldoInicial: 50000 });
      const cierreId = await abrirCaja(cajaId);
      const factura = await facturaPendiente({
        proveedor: 'Distribuidora Los Andes',
        producto: 'Jamón pierna',
        numero: 'F-000714',
        cantidad: 2,
        precioUnitario: 6000,
      });

      const pagada = await http
        .patch(`/facturas-compra/${factura.id}/pagar`)
        .send({ cuentaId: cajaId, medioPago: 'transferencia' });
      expect(pagada.status).toBe(200);

      const arqueo = await arqueoDe(cierreId);
      // El saldo de la cuenta sí baja: la plata salió de lo que el negocio tiene ahí.
      expect(arqueo.salidas).toBe(factura.total);
      // Pero no del cajón: nadie sacó billetes para pagar una transferencia.
      expect(arqueo.salidasEfectivo).toBe(0);
      expect(arqueo.enCajon).toBe(50000);
    });

    it('pagar una factura en efectivo desde la Caja sí le resta al cajón', async () => {
      const cajaId = await crearCuenta({ nombre: 'Caja', saldoInicial: 50000 });
      const cierreId = await abrirCaja(cajaId);
      const factura = await facturaPendiente({
        proveedor: 'Panadería La Espiga',
        producto: 'Pan amasado',
        numero: 'F-000715',
        cantidad: 10,
        precioUnitario: 1000,
      });

      await http.patch(`/facturas-compra/${factura.id}/pagar`).send({ cuentaId: cajaId, medioPago: 'efectivo' });

      const arqueo = await arqueoDe(cierreId);
      expect(arqueo.salidasEfectivo).toBe(factura.total);
      expect(arqueo.enCajon).toBe(50000 - factura.total);
    });

    it('anular un gasto pagado con tarjeta no le suma al cajón', async () => {
      const cajaId = await crearCuenta({ nombre: 'Caja', saldoInicial: 50000 });
      const cierreId = await abrirCaja(cajaId);
      const gastoId = await gastoPagado({
        categoria: 'Gas',
        descripcion: 'Balón de gas',
        monto: 7000,
        cuentaId: cajaId,
        medioPago: 'tarjeta',
      });
      // Pagado con tarjeta: el cajón no se movió.
      expect((await arqueoDe(cierreId)).enCajon).toBe(50000);

      expect((await http.patch(`/gastos/${gastoId}/anular`)).status).toBe(200);

      const arqueo = await arqueoDe(cierreId);
      // La cuenta recupera lo suyo, pero al cajón no volvió ningún billete.
      expect(cuerpo<{ saldo: number }>(await http.get(`/cuentas/${cajaId}`)).saldo).toBe(50000);
      expect(arqueo.entradasEfectivo).toBe(0);
      expect(arqueo.enCajon).toBe(50000);
    });

    it('anular un gasto pagado en efectivo sí devuelve la plata al cajón', async () => {
      const cajaId = await crearCuenta({ nombre: 'Caja', saldoInicial: 50000 });
      const cierreId = await abrirCaja(cajaId);
      const gastoId = await gastoPagado({
        categoria: 'Aseo',
        descripcion: 'Cloro',
        monto: 3000,
        cuentaId: cajaId,
        medioPago: 'efectivo',
      });
      expect((await arqueoDe(cierreId)).enCajon).toBe(47000);

      await http.patch(`/gastos/${gastoId}/anular`);

      expect((await arqueoDe(cierreId)).enCajon).toBe(50000);
    });
  });

  /**
   * EL TURNO FANTASMA: LA CAJA QUE SE FUE CON EL TURNO ABIERTO.
   *
   * Le pasó a un cliente real y lo dejó ONCE DÍAS sin poder abrir ni cerrar
   * caja. La cadena era: se desactiva una caja con el turno abierto (el saldo
   * en $0 era lo único que se revisaba); desde C2 el local admite UN turno
   * abierto, así que ese turno bloquea todas las aperturas siguientes; y como
   * la cuenta desactivada no sale en `GET /cuentas`, la pantalla —que
   * preguntaba por el turno de SU caja— no lo veía, así que tampoco había
   * dónde cerrarlo. El comerciante terminó creando una caja nueva por día.
   */
  describe('el turno fantasma', () => {
    const abrir = (cuentaId: string) =>
      http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });

    /** Deja el estado roto tal como quedó en producción: la caja desactivada CON su turno abierto. */
    const desactivarPorLaBase = (cuentaId: string) =>
      app.get(DataSource).query(`UPDATE tesoreria_cajas SET activa = false WHERE id = $1`, [cuentaId]);

    it('no deja desactivar una caja con el turno abierto, y lo dice con el nombre de la caja', async () => {
      const cuentaId = await crearCuenta({ nombre: 'Caja del mesón' });
      await abrir(cuentaId);

      const respuesta = await http.patch(`/cuentas/${cuentaId}/desactivar`).send({ clave: CLAVE_DE_ADMIN_E2E });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('CUENTA_CON_TURNO_ABIERTO');
      expect(respuesta.body.message).toContain('Caja del mesón');
      // Y sigue activa: el rechazo no la deja a medio camino.
      expect((await http.get(`/cuentas/${cuentaId}`)).body.activa).toBe(true);
    });

    it('tampoco deja eliminarla con la clave del jefe: la clave no compra saltarse la regla', async () => {
      const hash = await app.get(BcryptHashService).hashear('clave-e2e');
      await app
        .get(DataSource)
        .query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [hash, USUARIO_ID_PRUEBA]);
      const cuentaId = await crearCuenta({ nombre: 'Caja del mesón' });
      await abrir(cuentaId);

      const respuesta = await http.post(`/cuentas/${cuentaId}/eliminacion`).send({ clave: 'clave-e2e' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('CUENTA_CON_TURNO_ABIERTO');
    });

    it('el rechazo al abrir nombra la caja del turno y no un uuid', async () => {
      const vieja = await crearCuenta({ nombre: 'Caja principal' });
      await abrir(vieja);
      await desactivarPorLaBase(vieja);
      const nueva = await crearCuenta({ nombre: 'Caja 21/08' });

      const respuesta = await abrir(nueva);

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('CAJA_YA_ABIERTA');
      expect(respuesta.body.message).toContain('Caja principal');
      expect(respuesta.body.message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    });

    /**
     * LA SALIDA DEL POZO, que es lo que no existía: sin `cuentaId`, el turno
     * que devuelve la API es el DEL LOCAL. Es la única consulta que encuentra
     * un turno abierto sobre una caja que ya no está en ninguna lista, y con
     * eso la pantalla puede mostrarlo y cerrarlo.
     */
    it('el turno del local aparece aunque su caja esté desactivada, y se puede cerrar', async () => {
      const vieja = await crearCuenta({ nombre: 'Caja principal', saldoInicial: 5000 });
      const abierta = await abrir(vieja);
      await desactivarPorLaBase(vieja);
      const nueva = await crearCuenta({ nombre: 'Caja 21/08' });

      // Preguntando por la caja nueva no hay nada: es exactamente lo que veía
      // la pantalla, y por eso ofrecía "abrir" contra un local bloqueado.
      expect((await http.get(`/cierre-caja/abierta?cuentaId=${nueva}`)).body).toEqual({});

      // Preguntando por el LOCAL aparece, con el nombre de la caja que lo tiene.
      const turno = await http.get('/cierre-caja/abierta');
      expect(turno.body.id).toBe(abierta.body.id);
      expect(turno.body.cuentaNombre).toBe('Caja principal');

      // Y cerrarlo destraba el local: la caja nueva ya puede abrir.
      expect((await http.patch(`/cierre-caja/${turno.body.id}/cerrar`).send({ contado: 5000 })).status).toBe(200);
      expect((await abrir(nueva)).status).toBe(201);
    });
  });

  describe('acciones de dueño sobre las cuentas (admin + clave)', () => {
    /** El tester de la suite es admin pero se siembra sin clave real: acá se le pone una. */
    const conClaveReal = async (clave: string) => {
      const hash = await app.get(BcryptHashService).hashear(clave);
      await app.get(DataSource).query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [
        hash,
        USUARIO_ID_PRUEBA,
      ]);
    };

    it('la clave mala rebota (409) y la buena elimina; la marca de principal es una sola', async () => {
      await conClaveReal('clave-e2e');
      const primera = await crearCuenta({ saldoInicial: 0 });
      const segunda = await crearCuenta({ saldoInicial: 0 });

      // Clave mala: nada cambia. Y NO es 401: equivocarse no te echa de la sesión.
      expect((await http.post(`/cuentas/${primera}/eliminacion`).send({ clave: 'otra' })).status).toBe(409);

      // La principal se marca con la clave buena, y marcar la segunda desmarca la primera.
      expect((await http.patch(`/cuentas/${primera}/principal`).send({ clave: 'clave-e2e' })).status).toBe(200);
      expect((await http.patch(`/cuentas/${segunda}/principal`).send({ clave: 'clave-e2e' })).status).toBe(200);
      const cuentas = (await http.get('/cuentas')).body as Array<{ id: string; esPrincipal: boolean }>;
      expect(cuentas.find((c) => c.id === primera)?.esPrincipal).toBe(false);
      expect(cuentas.find((c) => c.id === segunda)?.esPrincipal).toBe(true);

      // Eliminar con la clave buena la saca del listado.
      expect((await http.post(`/cuentas/${primera}/eliminacion`).send({ clave: 'clave-e2e' })).status).toBe(201);
      const restantes = (await http.get('/cuentas')).body as Array<{ id: string }>;
      expect(restantes.find((c) => c.id === primera)).toBeUndefined();
    });

    it('una cuenta con plata no se elimina ni con la clave buena', async () => {
      await conClaveReal('clave-e2e');
      const cuentaId = await crearCuenta({ saldoInicial: 8000 });
      const respuesta = await http.post(`/cuentas/${cuentaId}/eliminacion`).send({ clave: 'clave-e2e' });
      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('CUENTA_CON_SALDO');
    });

    /**
     * LO QUE AUTORIZA ES LA CLAVE DEL JEFE, NO LA SESIÓN.
     *
     * En el mostrador el que está logueado es el cajero. Si esto exigiera una
     * sesión de admin, habría que cerrar la suya, entrar como jefe, eliminar la
     * caja y volver a entrar como cajero — nadie hace eso, y el que lo hace deja
     * la sesión del jefe abierta en el mesón. Así el jefe se acerca, tipea su
     * clave sobre la pantalla del cajero, y listo.
     */
    it('el cajero puede hacerlo si el jefe tipea SU clave; con la del cajero, no', async () => {
      await conClaveReal('clave-del-jefe');
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['tesoreria'] });
      const comoCajero = (clave: string) =>
        request(app.getHttpServer())
          .post(`/cuentas/${cuentaId}/eliminacion`)
          .set('X-Tenant', entorno.tenantId)
          .set('Authorization', `Bearer ${token}`)
          .send({ clave });

      // La clave que no es de ningún admin activo no autoriza nada.
      expect((await comoCajero('la-del-cajero')).status).toBe(409);
      // La del jefe sí, sobre la misma sesión del cajero.
      expect((await comoCajero('clave-del-jefe')).status).toBe(201);
    });

    /**
     * LA CLAVE DEL JEFE NO SE PUEDE ADIVINAR DESDE LA CAJA.
     *
     * Es la misma con la que el dueño entra. Sin tope, un cajero probaba claves
     * de a miles desde su sesión, sin pasar por el tope del login. Y nunca es
     * 401: el front cierra la sesión ante un 401, y el cajero no pierde su
     * turno por esto.
     */
    it('cinco claves malas y ESE cajero espera (429), aunque después escriba la buena', async () => {
      await conClaveReal('clave-del-jefe');
      const cuentaId = await crearCuenta({ saldoInicial: 0 });
      const sesionDe = async () => {
        const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['tesoreria'] });
        return (clave: string) =>
          request(app.getHttpServer() as Parameters<typeof request>[0])
            .patch(`/cuentas/${cuentaId}/principal`)
            .set('X-Tenant', entorno.tenantId)
            .set('Authorization', `Bearer ${token}`)
            .send({ clave });
      };
      const cajero = await sesionDe();

      for (let i = 0; i < 5; i++) {
        expect((await cajero(`adivinanza-${i}`)).status).toBe(409);
      }
      const bloqueado = await cajero('clave-del-jefe');
      const cuerpo = bloqueado.body as { code?: string; message?: string };
      expect(bloqueado.status).toBe(429);
      expect(cuerpo.code).toBe('DEMASIADOS_INTENTOS_CON_LA_CLAVE');
      expect(cuerpo.message).toBe('Muchos intentos con la clave de administrador. Espera 15 minutos.');

      // El bloqueo es de ese cajero: otro, con la clave del jefe, sigue pudiendo.
      const otroCajero = await sesionDe();
      expect((await otroCajero('clave-del-jefe')).status).toBe(200);
    });

    it('con un id inventado es 404 con cualquier clave: la respuesta no dice si la clave era la buena', async () => {
      await conClaveReal('clave-del-jefe');
      const INVENTADO = '00000000-0000-4000-8000-0000000000aa';

      for (const clave of ['mala', 'clave-del-jefe']) {
        expect((await http.patch(`/cuentas/${INVENTADO}/principal`).send({ clave })).status).toBe(404);
        expect((await http.post(`/cuentas/${INVENTADO}/eliminacion`).send({ clave })).status).toBe(404);
        expect(
          (await http.post(`/cierre-caja/${INVENTADO}/reabrir`).send({ clave, motivo: 'faltó contar el sobre' }))
            .status,
        ).toBe(404);
      }
    });
  });

  describe('levantar plata del cajón', () => {
    const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

    it('LA PLATA NO SE PIERDE EN EL CAMINO: sale de una y entra en la otra, con sus dos filas', async () => {
      const caja = await crearCuenta({ nombre: 'Caja del día', saldoInicial: 500000 });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 0 });

      const respuesta = await http
        .post(`/cuentas/${caja}/levantadas`)
        .send({ destinoId: banco, monto: 400000, motivo: 'Depósito del mediodía' });

      expect(respuesta.status).toBe(201);
      expect(respuesta.body).toMatchObject({ saldoOrigen: 100000, saldoDestino: 400000 });

      // Los DOS saldos y las DOS filas del kardex, leídos de la base.
      const saldos = await sql(
        `SELECT id, saldo_actual FROM tesoreria_cajas WHERE id = ANY($1::uuid[]) ORDER BY saldo_actual`,
        [[caja, banco]],
      );
      expect(saldos.map((s: { saldo_actual: number }) => Number(s.saldo_actual))).toEqual([100000, 400000]);

      const filas = await sql(
        `SELECT cuenta_id, delta, medio_pago FROM tesoreria_movimientos_caja
          WHERE referencia_id LIKE 'levantada:%' ORDER BY delta`,
      );
      expect(filas).toHaveLength(2);
      expect(Number(filas[0].delta)).toBe(-400000);
      expect(Number(filas[1].delta)).toBe(400000);
      // Sale efectivo del cajón: sin esta marca el cierre daría faltante.
      expect(filas[0].medio_pago).toBe('efectivo');
    });

    it('el reintento con la misma clave NO levanta dos veces', async () => {
      const caja = await crearCuenta({ nombre: 'Caja del día', saldoInicial: 500000 });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 0 });
      const misma = { destinoId: banco, monto: 100000, claveDeLevantada: 'una-sola-vez' };

      await http.post(`/cuentas/${caja}/levantadas`).send(misma);
      const segunda = await http.post(`/cuentas/${caja}/levantadas`).send(misma);

      expect(segunda.status).toBe(201);
      expect(segunda.body.saldoOrigen).toBe(400000);
      const [{ n }] = await sql(
        `SELECT count(*)::int AS n FROM tesoreria_movimientos_caja WHERE referencia_id = 'levantada:una-sola-vez:sale'`,
      );
      expect(n).toBe(1);
    });

    it('no se levanta más de lo que hay, y el intento no deja rastro', async () => {
      const caja = await crearCuenta({ nombre: 'Caja del día', saldoInicial: 50000 });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco', saldoInicial: 0 });

      const respuesta = await http.post(`/cuentas/${caja}/levantadas`).send({ destinoId: banco, monto: 80000 });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('LEVANTADA_INVALIDA');
      const [{ saldo_actual }] = await sql(`SELECT saldo_actual FROM tesoreria_cajas WHERE id = $1`, [caja]);
      expect(Number(saldo_actual)).toBe(50000);
      const [{ n }] = await sql(
        `SELECT count(*)::int AS n FROM tesoreria_movimientos_caja WHERE referencia_id LIKE 'levantada:%'`,
      );
      expect(n).toBe(0);
    });

    /**
     * El caso que el doble en memoria NO puede probar: dos levantadas CRUZADAS
     * a la vez (A→B y B→A). Si los locks se tomaran en el orden de los
     * argumentos, cada transacción tendría una cuenta y esperaría la otra: se
     * ciclan y Postgres mata una por deadlock. Tomándolas ordenadas por id, la
     * segunda espera a la primera y las dos terminan bien.
     */
    it('DOS LEVANTADAS CRUZADAS A LA VEZ no se ciclan: los locks van ordenados por id', async () => {
      const cajaA = await crearCuenta({ nombre: 'Caja A', saldoInicial: 200000 });
      const cajaB = await crearCuenta({ nombre: 'Caja B', saldoInicial: 200000 });

      const [ida, vuelta] = await Promise.all([
        http.post(`/cuentas/${cajaA}/levantadas`).send({ destinoId: cajaB, monto: 50000 }),
        http.post(`/cuentas/${cajaB}/levantadas`).send({ destinoId: cajaA, monto: 30000 }),
      ]);

      expect([ida.status, vuelta.status]).toEqual([201, 201]);
      // A: 200.000 − 50.000 + 30.000 = 180.000. B: 200.000 + 50.000 − 30.000 = 220.000.
      const saldos = await sql(
        `SELECT id, saldo_actual FROM tesoreria_cajas WHERE id = ANY($1::uuid[])`,
        [[cajaA, cajaB]],
      );
      const porId = new Map<string, number>(
        saldos.map((s: { id: string; saldo_actual: number }) => [s.id, Number(s.saldo_actual)]),
      );
      expect(porId.get(cajaA)).toBe(180000);
      expect(porId.get(cajaB)).toBe(220000);
      // Y la plata total del negocio no cambió.
      expect(porId.get(cajaA)! + porId.get(cajaB)!).toBe(400000);
    });
  });

  describe('los topes del cajón y el descuadre por persona', () => {
    it('el fondo fijo sugiere cuánto levantar y el tope avisa que hay de más', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 50000 });
      expect(
        (await http.patch(`/cuentas/${cuentaId}/topes`).send({ fondoFijo: 30000, topeDeEfectivo: 40000 })).status,
      ).toBe(200);

      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });
      const arqueo = await http.get(`/cierre-caja/${abierta.body.id}/arqueo`);

      expect(arqueo.body.fondoFijo).toBe(30000);
      expect(arqueo.body.topeDeEfectivo).toBe(40000);
      // Hay $50.000 en el cajón: pasa el tope de $40.000 y sobran $20.000 del fondo.
      expect(arqueo.body.hayDemasiadoEfectivo).toBe(true);
      expect(arqueo.body.sugerenciaDeLevantada).toBe(20000);
    });

    it('los topes se apagan con null', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 50000 });
      await http.patch(`/cuentas/${cuentaId}/topes`).send({ fondoFijo: 30000, topeDeEfectivo: 40000 });
      await http.patch(`/cuentas/${cuentaId}/topes`).send({ fondoFijo: null, topeDeEfectivo: null });

      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });
      const arqueo = await http.get(`/cierre-caja/${abierta.body.id}/arqueo`);

      expect(arqueo.body.fondoFijo).toBeNull();
      expect(arqueo.body.hayDemasiadoEfectivo).toBe(false);
      expect(arqueo.body.sugerenciaDeLevantada).toBe(0);
    });

    it('el descuadre acumulado sale por persona, con su nombre', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 10000 });
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId, fecha: new Date().toISOString() });
      // Cerró contando $2.000 de menos.
      await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 8000 });

      const respuesta = await http.get('/cierre-caja/descuadre-por-persona');

      expect(respuesta.status).toBe(200);
      // `persona` es el USERNAME, que es como identidad nombra a la gente en
      // todo el sistema (el historial de cierres muestra el mismo).
      const tester = respuesta.body.find((p: { persona: string }) => p.persona === 'tester');
      expect(tester).toMatchObject({ cierres: 1, cuadraron: 0, descuadreTotal: -2000, peorFaltante: 2000 });
    });
  });

  describe('categorías de caja', () => {
    it('siembra las predefinidas, acepta las propias y rechaza el nombre repetido', async () => {
      const primeras = await http.get('/categorias-de-caja');
      expect(primeras.status).toBe(200);
      expect(primeras.body.map((c: { nombre: string }) => c.nombre).sort()).toEqual([
        'Caja chica',
        'Mostrador',
        'Reserva',
      ]);
      expect(primeras.body.every((c: { predefinida: boolean }) => c.predefinida)).toBe(true);

      expect((await http.post('/categorias-de-caja').send({ nombre: 'Delivery' })).status).toBe(201);
      const repetida = await http.post('/categorias-de-caja').send({ nombre: ' delivery ' });
      expect(repetida.status).toBe(409);
      expect(repetida.body.code).toBe('CATEGORIA_DUPLICADA');
    });

    it('la predefinida no se elimina; la propia sí', async () => {
      const categorias = (await http.get('/categorias-de-caja')).body as Array<{ id: string; nombre: string }>;
      const mostrador = categorias.find((c) => c.nombre === 'Mostrador')!;
      expect((await http.delete(`/categorias-de-caja/${mostrador.id}`)).status).toBe(409);

      const { body } = await http.post('/categorias-de-caja').send({ nombre: 'Delivery' });
      expect((await http.delete(`/categorias-de-caja/${body.id}`)).status).toBe(204);
    });

    it('la cuenta se etiqueta y el listado devuelve el nombre de la categoría', async () => {
      const categorias = (await http.get('/categorias-de-caja')).body as Array<{ id: string; nombre: string }>;
      const cajaChica = categorias.find((c) => c.nombre === 'Caja chica')!;
      const cuentaId = await crearCuenta({ nombre: 'La lata del mesón', saldoInicial: 0 });

      expect((await http.patch(`/cuentas/${cuentaId}/categoria`).send({ categoriaId: cajaChica.id })).status).toBe(200);
      const conCategoria = (await http.get('/cuentas')).body.find((c: { id: string }) => c.id === cuentaId);
      expect(conCategoria.categoria).toEqual({ id: cajaChica.id, nombre: 'Caja chica' });

      // Y se le puede quitar.
      expect((await http.patch(`/cuentas/${cuentaId}/categoria`).send({ categoriaId: null })).status).toBe(200);
      const sinCategoria = (await http.get('/cuentas')).body.find((c: { id: string }) => c.id === cuentaId);
      expect(sinCategoria.categoria).toBeNull();
    });

    /**
     * Borrar la categoría no puede dejar cuentas apuntando a un id muerto: la
     * desvinculación y el borrado van en la MISMA transacción (contrato del
     * repositorio). Esto solo se puede comprobar contra Postgres.
     */
    it('BORRAR LA CATEGORÍA DESVINCULA SUS CUENTAS en la misma transacción', async () => {
      const { body: categoria } = await http.post('/categorias-de-caja').send({ nombre: 'Feria del sábado' });
      const cuentaId = await crearCuenta({ nombre: 'Caja feria', saldoInicial: 0 });
      await http.patch(`/cuentas/${cuentaId}/categoria`).send({ categoriaId: categoria.id });

      expect((await http.delete(`/categorias-de-caja/${categoria.id}`)).status).toBe(204);

      const cuenta = (await http.get('/cuentas')).body.find((c: { id: string }) => c.id === cuentaId);
      expect(cuenta.categoria).toBeNull();
      const filas = await app
        .get(DataSource)
        .query(`SELECT categoria_id FROM tesoreria_cajas WHERE id = $1`, [cuentaId]);
      expect(filas[0].categoria_id).toBeNull();
    });
  });

  /**
   * El saldo de la caja y su fila de kardex se escribían en transacciones
   * SEPARADAS: `TypeOrmCuentaRepository.guardar` commiteaba el saldo y
   * `TypeOrmMovimientoCuentaRepository.guardar` el testigo, aparte. De ahí
   * salen las tres fallas que cubre este describe, ninguna hipotética:
   *
   *  - si el proceso muere entre las dos, el saldo se movió sin testigo, y al
   *    reintentar `existeConReferencia` no encuentra nada y vuelve a aplicar;
   *  - dos entregas del mismo evento (camino rápido + poller) pueden colarse
   *    las dos por la guarda y aplicar dos veces;
   *  - y la peor, que no es duplicación sino PÉRDIDA: dos movimientos con
   *    referencias DISTINTAS sobre la misma caja leen el saldo sin lock, cada
   *    uno le suma lo suyo en memoria y cada uno escribe el total absoluto.
   *    El segundo pisa al primero.
   *
   * Hasta este cambio ningún test —ni unitario ni e2e— asserteaba jamás sobre
   * `tesoreria_movimientos_caja`, así que la suite entera era ciega a esto.
   */
  describe('el saldo y su testigo del kardex se commitean juntos', () => {
    const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

    const saldoDe = async (cuentaId: string) => {
      const filas = await sql(`SELECT saldo_actual FROM tesoreria_cajas WHERE id = $1`, [cuentaId]);
      return Number(filas[0].saldo_actual);
    };

    const kardexDe = async (cuentaId: string) => {
      const filas = await sql(
        `SELECT count(*)::int AS n, COALESCE(SUM(delta), 0)::int AS suma
           FROM tesoreria_movimientos_caja WHERE cuenta_id = $1`,
        [cuentaId],
      );
      return { filas: filas[0].n as number, suma: filas[0].suma as number };
    };

    /** Cuántas filas dejó una referencia concreta. La apertura de la cuenta ya
     *  ocupa una fila propia, así que contar el total no distingue nada. */
    const filasCon = async (referenciaId: string) => {
      const filas = await sql(
        `SELECT count(*)::int AS n FROM tesoreria_movimientos_caja WHERE referencia_id = $1`,
        [referenciaId],
      );
      return filas[0].n as number;
    };

    const aplicar = (input: {
      cuentaId: string;
      delta: number;
      concepto: string;
      referenciaId?: string;
    }) =>
      TenantContext.run(entorno.tenantId, () =>
        app.get(AplicarMovimientoCuentaUseCase).execute(input),
      );

    // T10 — el crash entre las dos escrituras.
    it('si falla la escritura del kardex, el saldo tampoco se mueve', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 100000 });
      // Un trigger que revienta el INSERT del kardex es la única forma de
      // provocar el fallo parcial desde afuera: no hay endpoint que lo simule.
      await sql(`CREATE OR REPLACE FUNCTION revienta_kardex() RETURNS trigger AS $$
                 BEGIN RAISE EXCEPTION 'kardex caído'; END; $$ LANGUAGE plpgsql`);
      await sql(`CREATE TRIGGER t_revienta_kardex BEFORE INSERT ON tesoreria_movimientos_caja
                 FOR EACH ROW EXECUTE FUNCTION revienta_kardex()`);
      try {
        await expect(
          aplicar({ cuentaId, delta: -1000, concepto: 'Pago gasto', referenciaId: 'gasto:g-1' }),
        ).rejects.toThrow();

        expect(await saldoDe(cuentaId)).toBe(100000);
        expect(await filasCon('gasto:g-1')).toBe(0);
      } finally {
        await sql(`DROP TRIGGER t_revienta_kardex ON tesoreria_movimientos_caja`);
      }

      // Y el reintento del poller aplica UNA vez, no una segunda encima.
      await aplicar({ cuentaId, delta: -1000, concepto: 'Pago gasto', referenciaId: 'gasto:g-1' });
      expect(await saldoDe(cuentaId)).toBe(99000);
      expect(await filasCon('gasto:g-1')).toBe(1);
    });

    // T11 — misma referencia en paralelo (el evento reentregado por el outbox).
    // N=20 y no 5 como los otros tests de concurrencia de la casa: medido, con 5
    // el test pasaba de casualidad (1 fila) y con 20 salen las 20. Un test que
    // pasa por el motivo equivocado es peor que no tenerlo.
    it('veinte aplicaciones concurrentes de la misma referencia aplican una sola vez', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 100000 });

      // Todas tienen que RESOLVER: si alguna rechaza, es que se escapó un error
      // de la base en vez de resolverse como "ya aplicado".
      await Promise.all(
        Array.from({ length: 20 }, () =>
          aplicar({ cuentaId, delta: -1000, concepto: 'Pago gasto', referenciaId: 'gasto:carrera-1' }),
        ),
      );

      expect(await saldoDe(cuentaId)).toBe(99000);
      expect(await filasCon('gasto:carrera-1')).toBe(1);
    });

    // T12 — referencias DISTINTAS: el lost-update, que es la falla dominante.
    it('cinco movimientos concurrentes con referencias distintas no se pisan el saldo', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 10000 });

      await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          aplicar({ cuentaId, delta: -1000, concepto: 'Pago gasto', referenciaId: `carrera:${i}` }),
        ),
      );

      expect(await saldoDe(cuentaId)).toBe(5000);
      // La aserción que prueba el objetivo de negocio: el kardex EXPLICA el
      // saldo. Absoluta, no anclada a un número esperado.
      const kardex = await kardexDe(cuentaId);
      expect(kardex.filas).toBe(6); // la apertura + los 5
      expect(await saldoDe(cuentaId)).toBe(kardex.suma);
    });
  });

  describe('GET /cuentas/:id/movimientos', () => {
    // T13 — el endpoint existe desde hace rato y no lo llamaba NINGÚN test.
    it('expone el kardex de la cuenta, con la apertura incluida', async () => {
      const id = await crearCuenta({ saldoInicial: 100000 });
      await http.post(`/cuentas/${id}/movimientos`).send({ delta: -1500, concepto: 'Retiro de caja' });

      const respuesta = await http.get(`/cuentas/${id}/movimientos`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toHaveLength(2);
      expect(respuesta.body[0]).toMatchObject({
        delta: -1500,
        concepto: 'Retiro de caja',
        saldoResultante: 98500,
        referenciaId: null,
      });
      // La apertura entra por el mismo camino que cualquier otro peso: sin su
      // fila, el saldo arranca con un monto que ninguna línea explica.
      expect(respuesta.body[1]).toMatchObject({ delta: 100000, saldoResultante: 100000 });
    });
  });

  /**
   * La plata también es de cada local: la caja de efectivo pertenece al local
   * donde se abre, y la cuenta del banco es del negocio y se usa desde
   * cualquiera. Estos tests son los que se rompen si alguien vuelve a leer o
   * mover cajas sin filtrar por local.
   */
  describe('la caja es de cada local; el banco es del negocio', () => {
    async function tenantConPlanPyme(): Promise<void> {
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-caja-multilocal', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
    }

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

    it('C1-RF2: un local nuevo nace con su propia Caja asignada a efectivo, y hereda la tarjeta del negocio', async () => {
      // El negocio (sin local) ya tiene su Transbank; el local nuevo NO la
      // repite: la caja de efectivo es del local, la tarjeta es del negocio.
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      const norte = await abrirLocal('Sucursal Norte');
      // La configuración del negocio (sin local activo) apunta débito a Transbank.
      const sinLocal = (() => {
        const agente = request(app.getHttpServer());
        const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
        return {
          put: (url: string) =>
            agente.put(url).set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', 'consolidado').set('Authorization', `Bearer ${token}`),
        };
      })();
      const cfgNegocio = await sinLocal
        .put('/cuentas/destino-por-medio')
        .send({ destinos: [{ medio: 'debito', cuentaId: transbank }] });
      expect(cfgNegocio.status).toBe(200);

      const cuentasNorte = await enLocal(norte).get('/cuentas');
      const cajaNorte = cuentasNorte.body.find((c: { nombre: string; tipo: string }) => c.nombre === 'Caja' && c.tipo === 'caja');
      expect(cajaNorte).toBeDefined();

      const destinos = await enLocal(norte).get('/cuentas/destino-por-medio');
      expect(destinos.status).toBe(200);
      const por = Object.fromEntries(destinos.body.map((d: { medio: string; cuentaId: string }) => [d.medio, d.cuentaId]));
      expect(por.efectivo).toBe(cajaNorte.id);
      expect(por.debito).toBe(transbank);
    });

    it('la caja de un local no aparece en el otro', async () => {
      const norte = await abrirLocal('Sucursal Norte');
      await crearCuenta({ nombre: 'Caja Casa Matriz', tipo: 'caja' });

      const listadoNorte = await enLocal(norte).get('/cuentas');

      expect(listadoNorte.status).toBe(200);
      expect(listadoNorte.body.map((c: { nombre: string }) => c.nombre)).not.toContain(
        'Caja Casa Matriz',
      );
    });

    it('la cuenta del banco se ve desde los dos locales', async () => {
      // Nadie tiene una cuenta bancaria por local: se comparte, y por eso no
      // lleva local.
      const norte = await abrirLocal('Sucursal Norte');
      await crearCuenta({ nombre: 'Banco Estado', tipo: 'banco' });

      const enMatriz = await http.get('/cuentas');
      const listadoNorte = await enLocal(norte).get('/cuentas');

      expect(enMatriz.body.map((c: { nombre: string }) => c.nombre)).toContain('Banco Estado');
      expect(listadoNorte.body.map((c: { nombre: string }) => c.nombre)).toContain('Banco Estado');
    });

    it('no se puede mover la caja del otro local aunque se sepa su id', async () => {
      // Es la frontera de seguridad: sin ella, un vendedor saca plata de la
      // caja de la otra tienda con solo mandar el id.
      const norte = await abrirLocal('Sucursal Norte');
      const cajaMatriz = await crearCuenta({ nombre: 'Caja Casa Matriz', saldoInicial: 50000 });

      const intento = await enLocal(norte)
        .post(`/cuentas/${cajaMatriz}/movimientos`)
        .send({ delta: -10000, concepto: 'retiro' });

      expect(intento.status).toBe(404);
      const saldo = await http.get(`/cuentas/${cajaMatriz}`);
      expect(saldo.body.saldo).toBe(50000);
    });

    it('cada local mueve su propia caja', async () => {
      const norte = await abrirLocal('Sucursal Norte');
      const cajaMatriz = await crearCuenta({ nombre: 'Caja Casa Matriz', saldoInicial: 10000 });
      const cajaNorteRespuesta = await enLocal(norte)
        .post('/cuentas')
        .send({ nombre: 'Caja Norte', tipo: 'caja', saldoInicial: 5000 });
      expect(cajaNorteRespuesta.status).toBe(201);

      await enLocal(norte)
        .post(`/cuentas/${cajaNorteRespuesta.body.id}/movimientos`)
        .send({ delta: 2000, concepto: 'venta del día' });

      const matriz = await http.get(`/cuentas/${cajaMatriz}`);
      const enNorte = await enLocal(norte).get(`/cuentas/${cajaNorteRespuesta.body.id}`);
      expect(matriz.body.saldo).toBe(10000);
      expect(enNorte.body.saldo).toBe(7000);
    });

    it('no se puede leer el kardex de la caja del otro local', async () => {
      // El kardex es plata: quién entró, cuánto y cuándo. Sin este chequeo
      // alcanzaba con pasar el id de la otra caja para verlo entero.
      const norte = await abrirLocal('Sucursal Norte');
      const cajaMatriz = await crearCuenta({ nombre: 'Caja Casa Matriz', saldoInicial: 50000 });

      const intento = await enLocal(norte).get(`/cuentas/${cajaMatriz}/movimientos`);

      expect(intento.status).toBe(404);
    });

    it('sin local activo no se abre una caja de efectivo', async () => {
      // Una caja física está en alguna parte: abrirla desde el consolidado no
      // significa nada.
      const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);

      const respuesta = await request(app.getHttpServer())
        .post('/cuentas')
        .set('X-Tenant', TENANT_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`)
        .send({ nombre: 'Caja sin local', tipo: 'caja' });

      expect(respuesta.status).toBe(409);
      expect(respuesta.body.code).toBe('SIN_SUCURSAL_ACTIVA');
    });
  });

  /**
   * RECARGAS Y PAGO DE CUENTAS: plata que pasa por la caja y NO es venta.
   *
   * El cliente deja $5.000 para cargar el celular. Esa plata está en el cajón,
   * pero casi toda es de la compañía: lo único que gana el almacén es la
   * comisión. Cargarlo como venta —la única forma que había— le declaraba al
   * SII IVA débito por plata que nunca fue suya, y encima inflaba "cuánto
   * vendí" hasta dejar el margen sin significado.
   */
  describe('servicios de terceros', () => {
    async function crearServicio(overrides: Record<string, unknown> = {}): Promise<string> {
      const respuesta = await http.post('/servicios-terceros').send({
        nombre: 'Recarga Entel',
        tipoComision: 'porcentaje',
        valor: 5,
        ...overrides,
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id;
    }

    it('la plata entra ENTERA a la caja: es lo que hay en el cajón', async () => {
      const cuentaId = await crearCuenta({ saldoInicial: 100000 });
      const servicioId = await crearServicio();

      const operacion = await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 5000, cuentaId, medioPago: 'efectivo', referencia: '912345678' });

      expect(operacion.status).toBe(201);
      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.body.saldo).toBe(105000);
    });

    it('separa lo que ganó el negocio de lo que hay que rendir', async () => {
      const cuentaId = await crearCuenta();
      const servicioId = await crearServicio({ tipoComision: 'porcentaje', valor: 5 });

      const operacion = await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 5000, cuentaId, medioPago: 'efectivo' });

      // 5% de $5.000 es $250 suyos; los otros $4.750 son de la compañía.
      expect(operacion.body.comision).toBe(250);
      expect(operacion.body.aRendir).toBe(4750);
    });

    it('la comisión fija también sirve: el pago de cuentas cobra un fijo', async () => {
      const cuentaId = await crearCuenta();
      const servicioId = await crearServicio({
        nombre: 'Pago de cuentas',
        tipoComision: 'fijo',
        valor: 500,
      });

      const operacion = await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 30500, cuentaId, medioPago: 'efectivo' });

      expect(operacion.body.comision).toBe(500);
      expect(operacion.body.aRendir).toBe(30000);
    });

    it('la comisión se puede corregir a mano: la compañía a veces paga distinto', async () => {
      const cuentaId = await crearCuenta();
      const servicioId = await crearServicio();

      const operacion = await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 5000, comision: 400, cuentaId, medioPago: 'efectivo' });

      expect(operacion.body.comision).toBe(400);
    });

    it('la comisión no puede ser mayor que lo que dejó el cliente', async () => {
      const cuentaId = await crearCuenta();
      const servicioId = await crearServicio();

      const operacion = await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 5000, comision: 6000, cuentaId, medioPago: 'efectivo' });

      expect(operacion.status).toBeGreaterThanOrEqual(400);
      expect(operacion.status).toBeLessThan(500);
    });

    it('el resumen contesta las dos preguntas: cuánto gané y cuánto debo rendir', async () => {
      const cuentaId = await crearCuenta();
      const servicioId = await crearServicio();
      await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 5000, cuentaId, medioPago: 'efectivo' });
      await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 10000, cuentaId, medioPago: 'efectivo' });

      const desde = new Date(Date.now() - 86400000).toISOString();
      const hasta = new Date(Date.now() + 86400000).toISOString();
      const resumen = await http.get(`/servicios-terceros/resumen?desde=${desde}&hasta=${hasta}`);

      expect(resumen.body.recibido).toBe(15000);
      expect(resumen.body.comision).toBe(750);
      expect(resumen.body.aRendir).toBe(14250);
      expect(resumen.body.detalle).toHaveLength(2);
    });

    it('NO aparece en el libro de ventas: para el SII esto no existió', async () => {
      // Es la razón de que exista este camino aparte. Con una venta de $5.000,
      // el negocio le declaraba al contador $798 de IVA débito por plata ajena.
      const cuentaId = await crearCuenta();
      const servicioId = await crearServicio();
      await http
        .post(`/servicios-terceros/${servicioId}/operaciones`)
        .send({ recibido: 5000, cuentaId, medioPago: 'efectivo' });

      const libros = await http.get(
        '/reportes/libros?desde=2026-01-01T00:00:00&hasta=2026-12-31T23:59:59',
      );

      expect(libros.body.ventas).toHaveLength(0);
    });
  });


  // ---------------------------------------------------------------------
  // C1: cada medio de pago a su cuenta (PRD del cierre de caja).
  // ---------------------------------------------------------------------

  describe('C1 · cada medio a su cuenta', () => {
    async function configurar(mapa: Record<string, string>) {
      const respuesta = await http
        .put('/cuentas/destino-por-medio')
        .send({ destinos: Object.entries(mapa).map(([medio, cuentaId]) => ({ medio, cuentaId })) });
      expect(respuesta.status).toBe(200);
      return respuesta.body as Array<{ medio: string; cuentaId: string; cuentaNombre: string; cuentaTipo: string }>;
    }

    async function saldo(cuentaId: string): Promise<number> {
      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.status).toBe(200);
      return cuenta.body.saldo;
    }

    it('C1-RF1: el mapa se guarda y se lee por local, con nombre y tipo de cada cuenta', async () => {
      const caja = await crearCuenta({ nombre: 'Caja' });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });

      const guardado = await configurar({ efectivo: caja, debito: transbank, credito: transbank });

      expect(guardado).toHaveLength(3);
      expect(guardado.find((d) => d.medio === 'debito')).toMatchObject({
        cuentaId: transbank,
        cuentaNombre: 'Transbank por cobrar',
        cuentaTipo: 'billetera_digital',
      });
      const leido = await http.get('/cuentas/destino-por-medio');
      expect(leido.status).toBe(200);
      expect(leido.body).toHaveLength(3);
    });

    it('C1-RN1: el efectivo exige una cuenta de tipo caja', async () => {
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco' });

      const respuesta = await http
        .put('/cuentas/destino-por-medio')
        .send({ destinos: [{ medio: 'efectivo', cuentaId: banco }] });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.code).toBe('DESTINO_POR_MEDIO_INVALIDO');
    });

    it('C1-CA1: un cobro con débito SIN cuenta entra a Transbank por cobrar y la Caja no cambia', async () => {
      const clienteId = await registrarCliente();
      const caja = await crearCuenta({ nombre: 'Caja' });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      await configurar({ efectivo: caja, debito: transbank, credito: transbank });

      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'debito',
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000061'), monto: 12990, saldoPendiente: 12990 }],
      });

      expect(respuesta.status).toBe(201);
      expect(await saldo(transbank)).toBe(12990);
      expect(await saldo(caja)).toBe(0);
    });

    it('retrocompatible: un cobro que manda cuentaDestinoId explícita la respeta tal cual', async () => {
      const clienteId = await registrarCliente();
      const caja = await crearCuenta({ nombre: 'Caja' });
      const otra = await crearCuenta({ nombre: 'Caja chica' });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      await configurar({ efectivo: caja, debito: transbank });

      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'debito',
        cuentaDestinoId: otra,
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000062'), monto: 5000, saldoPendiente: 5000 }],
      });

      expect(respuesta.status).toBe(201);
      expect(await saldo(otra)).toBe(5000);
      expect(await saldo(transbank)).toBe(0);
    });

    it('C1-CA3: un medio sin cuenta configurada da 422 con el mensaje y CERO movimientos', async () => {
      const clienteId = await registrarCliente();
      const caja = await crearCuenta({ nombre: 'Caja' });
      await configurar({ efectivo: caja });

      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'credito',
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000063'), monto: 5000, saldoPendiente: 5000 }],
      });

      expect(respuesta.status).toBe(422);
      expect(respuesta.body.code).toBe('MEDIO_SIN_CUENTA_CONFIGURADA');
      expect(respuesta.body.message).toContain('Caja → Cuentas');
      expect(await saldo(caja)).toBe(0);
    });

    it('C1-CA4: los cobros y saldos históricos no se tocan; solo los nuevos se enrutan', async () => {
      // "Histórico": un cobro con cuenta explícita a la caja, como se hacía antes.
      const clienteId = await registrarCliente();
      const caja = await crearCuenta({ nombre: 'Caja' });
      const previo = await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-01T00:00:00.000Z',
        medioPago: 'debito',
        cuentaDestinoId: caja,
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000081'), monto: 7000, saldoPendiente: 7000 }],
      });
      expect(previo.status).toBe(201);
      expect(await saldo(caja)).toBe(7000);

      // Se configura Transbank DESPUÉS: el histórico queda donde estaba.
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      await configurar({ efectivo: caja, debito: transbank });
      expect(await saldo(caja)).toBe(7000);
      expect(await saldo(transbank)).toBe(0);

      // Y el cobro nuevo, sin cuenta, va a Transbank.
      await http.post('/cobros').send({
        clienteId,
        fecha: '2026-07-10T00:00:00.000Z',
        medioPago: 'debito',
        imputaciones: [{ ventaId: await ventaParaCobrar(app.get(DataSource), clienteId, '00000000-0000-4000-8000-000000000082'), monto: 3000, saldoPendiente: 3000 }],
      });
      expect(await saldo(caja)).toBe(7000);
      expect(await saldo(transbank)).toBe(3000);
    });

    it('cobrar la libreta con solo el medio entra a la cuenta de ese medio', async () => {
      const clienteId = await registrarCliente();
      const caja = await crearCuenta({ nombre: 'Caja' });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco' });
      await configurar({ efectivo: caja, transferencia: banco });
      // Deuda para cobrar.
      await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 8000 });

      const respuesta = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: 8000, medioPago: 'transferencia' });

      expect([200, 201]).toContain(respuesta.status);
      expect(await saldo(banco)).toBe(8000);
      expect(await saldo(caja)).toBe(0);
    });

    // Auditoría del front del 12-11 (S18): el vecino paga en efectivo, el
    // cajero lo anota "por transferencia" y se queda los billetes. El cajón
    // cuadra y el banco muestra plata que nunca llega.
    it('el pago de fiado por transferencia sin la clave de un admin no baja la deuda; con ella, queda en la bitácora', async () => {
      const clienteId = await registrarCliente();
      const caja = await crearCuenta({ nombre: 'Caja' });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco' });
      await configurar({ efectivo: caja, transferencia: banco });
      await http.post(`/cuentas-corrientes/${clienteId}/cargos`).send({ clave: CLAVE_DE_ADMIN_E2E, monto: 20000 });

      const sinClave = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ monto: 20000, medioPago: 'transferencia', claveIdempotencia: 'pago-por-transferencia' });
      expect(sinClave.status).toBe(409);
      expect(cuerpoDe<Cuerpo>(sinClave).code).toBe('CLAVE_INCORRECTA');
      expect(cuerpoDe<Cuerpo>(await http.get(`/cuentas-corrientes/${clienteId}`)).saldoDeudor).toBe(20000);
      expect(await saldo(banco)).toBe(0);

      const conClave = await http
        .post(`/cuentas-corrientes/${clienteId}/pagos`)
        .send({ monto: 20000, medioPago: 'transferencia', claveIdempotencia: 'pago-por-transferencia', clave: CLAVE_DE_ADMIN_E2E });
      expect(conClave.status).toBe(201);
      expect(cuerpoDe<Cuerpo>(conClave).saldoDeudor).toBe(0);
      expect(await saldo(banco)).toBe(20000);
      const filas: Array<{ detalle: string; datos: Record<string, unknown> }> = await app
        .get(DataSource)
        .query(`SELECT detalle, datos FROM identidad_auditoria WHERE que = 'fiado.pago-con-clave' AND objeto_id = $1`, [clienteId]);
      expect(filas).toHaveLength(1);
      expect(filas[0].detalle).toMatch(/^Anotó un pago de fiado de \$20\.000 de .* por transferencia \(clave de administrador\)$/);
      expect(JSON.stringify(filas[0])).not.toContain(CLAVE_DE_ADMIN_E2E);
    });
  });

  // ---------------------------------------------------------------------
  // C2: el cierre del turno cuadra POR MEDIO (PRD del cierre de caja).
  // ---------------------------------------------------------------------

  describe('C2 · el cierre del turno por medio', () => {
    const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

    /** El local con sus tres cuentas de C1: Caja (efectivo), Transbank (tarjeta), Banco (transferencia). */
    async function localConCuentas(fondo = 20000) {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: fondo });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco' });
      const configurado = await http.put('/cuentas/destino-por-medio').send({
        destinos: [
          { medio: 'efectivo', cuentaId: caja },
          { medio: 'debito', cuentaId: transbank },
          { medio: 'credito', cuentaId: transbank },
          { medio: 'transferencia', cuentaId: banco },
        ],
      });
      expect(configurado.status).toBe(200);
      return { caja, transbank, banco };
    }

    /** Abre el turno sobre la caja con la hora real (ver `cierre de caja` arriba). */
    async function abrirTurno(cajaId: string) {
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId: cajaId, fecha: new Date().toISOString() });
      expect(abierta.status).toBe(201);
      return abierta.body.id as string;
    }

    /** Un cobro del turno por un medio, con la hora real: solo el medio, la cuenta la resuelve C1. */
    let correlativo = 100;
    async function cobrar(clienteId: string, medioPago: string, monto: number) {
      correlativo += 1;
      const ventaId = await ventaParaCobrar(app.get(DataSource), clienteId, `00000000-0000-4000-8000-0000000002${String(correlativo).padStart(2, '0')}`.slice(0, 36));
      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago,
        imputaciones: [{ ventaId, monto, saldoPendiente: monto }],
      });
      expect([respuesta.status, JSON.stringify(respuesta.body)]).toEqual([201, expect.any(String)]);
    }

    /** El día de C2-CA1: $50.000 efectivo, $120.000 tarjeta (80 débito + 40 crédito), $30.000 transferencia. */
    async function elDiaDeCA1() {
      const clienteId = await registrarCliente();
      const { caja } = await localConCuentas(20000);
      const cierreId = await abrirTurno(caja);
      await cobrar(clienteId, 'efectivo', 30000);
      await cobrar(clienteId, 'debito', 80000);
      await cobrar(clienteId, 'credito', 40000);
      await cobrar(clienteId, 'transferencia', 30000);
      return { caja, cierreId };
    }

    it('C2-RF3: el arqueo en vivo trae lo esperado por medio desde los cobros, sin importar a qué cuenta fueron', async () => {
      const { cierreId } = await elDiaDeCA1();

      const arqueo = await http.get(`/cierre-caja/${cierreId}/arqueo`);

      expect(arqueo.status).toBe(200);
      // El cajón: fondo $20.000 + $30.000 en efectivo. La tarjeta NO está en el cajón.
      expect(arqueo.body.enCajon).toBe(50000);
      // Por medio de pago, débito y crédito separados (para cotejar contra el voucher).
      expect(arqueo.body.porMedio).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ medio: 'efectivo', esperado: 50000, cantidadDeCobros: 1 }),
          expect.objectContaining({ medio: 'debito', esperado: 80000, cantidadDeCobros: 1 }),
          expect.objectContaining({ medio: 'credito', esperado: 40000, cantidadDeCobros: 1 }),
          expect.objectContaining({ medio: 'transferencia', esperado: 30000, cantidadDeCobros: 1 }),
        ]),
      );
      // Y como se cierra: débito + crédito = UNA línea "tarjeta".
      expect(arqueo.body.lineas).toEqual([
        { medio: 'efectivo', esperado: 50000, cantidadDeCobros: 1 },
        { medio: 'tarjeta', esperado: 120000, cantidadDeCobros: 2 },
        { medio: 'transferencia', esperado: 30000, cantidadDeCobros: 1 },
      ]);
    });

    it('C2-CA1: declara $50.000 / $115.000 / $30.000 y el cierre queda con tres líneas, la tarjeta con −$5.000', async () => {
      const { caja, cierreId } = await elDiaDeCA1();

      const cerrada = await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({
        contado: 50000,
        declarados: [
          { medio: 'tarjeta', monto: 115000 },
          { medio: 'transferencia', monto: 30000 },
        ],
      });

      expect(cerrada.status).toBe(200);
      expect(cerrada.body.descuadre).toBe(0); // el efectivo cuadró
      expect(cerrada.body.sinVoucher).toBe(false);
      expect(cerrada.body.lineas).toEqual([
        { medio: 'efectivo', esperado: 50000, declarado: 50000, descuadre: 0, operaciones: null },
        { medio: 'tarjeta', esperado: 120000, declarado: 115000, descuadre: -5000, operaciones: null },
        { medio: 'transferencia', esperado: 30000, declarado: 30000, descuadre: 0, operaciones: null },
      ]);

      // Congelado en el historial, con el resumen plano del EFECTIVO intacto.
      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body;
      expect(cierre.estado).toBe('cerrado');
      expect(cierre.resumen).toMatchObject({ cobros: 30000, egresos: 0, saldoInicial: 20000, saldoFinal: 50000, descuadre: 0 });
      expect(cierre.lineas).toEqual(cerrada.body.lineas);
      expect(cierre.sinVoucher).toBe(false);
    });

    it('C2-RN4: el descuadre de tarjeta NO mueve plata: Transbank por cobrar sigue con lo cobrado', async () => {
      const clienteId = await registrarCliente();
      const { transbank, caja } = await localConCuentas(0);
      const cierreId = await abrirTurno(caja);
      await cobrar(clienteId, 'debito', 80000);

      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 0, declarados: [{ medio: 'tarjeta', monto: 75000 }] });

      expect((await http.get(`/cuentas/${transbank}`)).body.saldo).toBe(80000);
    });

    it('retrocompatible: cerrar sin `declarados` (cliente viejo) funciona como hoy y las otras líneas quedan sin declaración', async () => {
      const { caja, cierreId } = await elDiaDeCA1();

      const cerrada = await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 50000 });

      expect(cerrada.status).toBe(200);
      expect(cerrada.body.descuadre).toBe(0);
      expect(cerrada.body.lineas).toEqual([
        { medio: 'efectivo', esperado: 50000, declarado: 50000, descuadre: 0, operaciones: null },
        // null, no cero: "no se declaró" no es "se declaró cero".
        { medio: 'tarjeta', esperado: 120000, declarado: null, descuadre: null, operaciones: null },
        { medio: 'transferencia', esperado: 30000, declarado: null, descuadre: null, operaciones: null },
      ]);
      // Sin voucher: hubo tarjeta y no se declaró.
      expect(cerrada.body.sinVoucher).toBe(true);
      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body;
      expect(cierre.sinVoucher).toBe(true);
    });

    it('C2-CA4: voucher en $0 con cobros de tarjeta → se cierra igual pero queda marcado sin voucher', async () => {
      const { caja, cierreId } = await elDiaDeCA1();

      const cerrada = await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({
        contado: 50000,
        declarados: [{ medio: 'tarjeta', monto: 0 }, { medio: 'transferencia', monto: 30000 }],
      });

      expect(cerrada.status).toBe(200);
      expect(cerrada.body.sinVoucher).toBe(true);
      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body;
      expect(cierre.sinVoucher).toBe(true);
      expect(cierre.lineas.find((l: { medio: string }) => l.medio === 'tarjeta')).toEqual({
        medio: 'tarjeta', esperado: 120000, declarado: 0, descuadre: -120000, operaciones: null,
      });
    });

    it('un turno solo de efectivo cierra en una sola línea y no queda "sin voucher"', async () => {
      const clienteId = await registrarCliente();
      const { caja } = await localConCuentas(10000);
      const cierreId = await abrirTurno(caja);
      await cobrar(clienteId, 'efectivo', 5000);

      const cerrada = await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 15000 });

      expect(cerrada.status).toBe(200);
      expect(cerrada.body.lineas).toEqual([{ medio: 'efectivo', esperado: 15000, declarado: 15000, descuadre: 0, operaciones: null }]);
      expect(cerrada.body.sinVoucher).toBe(false);
    });

    it('C2-RF2: un segundo turno en el mismo local sobre otra caja se rechaza con el mensaje de turno abierto', async () => {
      const { caja } = await localConCuentas(0);
      const otraCaja = await crearCuenta({ nombre: 'Caja 2' });
      const cierreId = await abrirTurno(caja);

      const intento = await http.post('/cierre-caja').send({ cuentaId: otraCaja, fecha: new Date().toISOString() });

      expect(intento.status).toBe(409);
      expect(intento.body.code).toBe('CAJA_YA_ABIERTA');
      // El mensaje nombra la caja que tiene el turno: con el uuid del cierre,
      // que es lo que decía antes, el cajero no tenía adónde ir.
      expect(intento.body.message).toContain('Ya hay un turno abierto en la caja');
      expect(intento.body.message).toContain('Caja');
      // Cerrado el turno, la otra caja sí puede abrir.
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 0 });
      const ahoraSi = await http.post('/cierre-caja').send({ cuentaId: otraCaja, fecha: new Date().toISOString() });
      expect(ahoraSi.status).toBe(201);
    });

    it('C2-CA3: un cierre viejo (sin líneas, con las cinco columnas) se lee en el historial igual que antes', async () => {
      const caja = await crearCuenta({ nombre: 'Caja' });
      // Sembrado directo en la base, como quedó un cierre de antes de C2.
      await sql(
        `INSERT INTO tesoreria_cierres_caja
           (id, tenant_id, cuenta_id, fecha, estado, saldo_al_abrir, cerrado_en,
            resumen_cobros, resumen_egresos, resumen_ventas_del_dia, resumen_saldo_inicial, resumen_saldo_final)
         VALUES ('00000000-0000-4000-8000-00000000c2c3', $1, $2, now() - interval '1 day', 'cerrado', 10000, now() - interval '1 day',
                 12000, 3000, 12000, 10000, 19000)`,
        [TENANT_ID_PRUEBA, caja],
      );

      const historial = await http.get(`/cierre-caja?cuentaId=${caja}`);

      expect(historial.status).toBe(200);
      expect(historial.body).toHaveLength(1);
      expect(historial.body[0]).toMatchObject({
        estado: 'cerrado',
        resumen: { cobros: 12000, egresos: 3000, ventasDelDia: 12000, saldoInicial: 10000, saldoFinal: 19000, descuadre: 0 },
        lineas: [],
        sinVoucher: false,
      });
    });

    it('C2-RF6: el descuadre por persona separa efectivo de tarjeta: faltante solo de tarjeta no es faltante de efectivo', async () => {
      const { cierreId } = await elDiaDeCA1();
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({
        contado: 50000,
        declarados: [{ medio: 'tarjeta', monto: 115000 }, { medio: 'transferencia', monto: 30000 }],
      });

      const respuesta = await http.get('/cierre-caja/descuadre-por-persona');

      expect(respuesta.status).toBe(200);
      const tester = respuesta.body.find((p: { persona: string }) => p.persona === 'tester');
      expect(tester).toMatchObject({
        cierres: 1,
        cuadraron: 1, // el efectivo cuadró
        descuadreTotal: 0,
        peorFaltante: 0,
        porMedio: {
          efectivo: { descuadreTotal: 0, peorFaltante: 0 },
          tarjeta: { cierres: 1, descuadreTotal: -5000, peorFaltante: 5000 },
          transferencia: { cierres: 1, descuadreTotal: 0, peorFaltante: 0 },
        },
      });
    });
  });

  // ---------------------------------------------------------------------
  // C3: el voucher como dato de primera clase (PRD del cierre de caja).
  // ---------------------------------------------------------------------

  describe('C3 · el voucher con detalle', () => {
    const sql = (texto: string, params: unknown[] = []) => app.get(DataSource).query(texto, params);

    async function localConCuentas(fondo = 0) {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: fondo });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      const configurado = await http.put('/cuentas/destino-por-medio').send({
        destinos: [
          { medio: 'efectivo', cuentaId: caja },
          { medio: 'debito', cuentaId: transbank },
          { medio: 'credito', cuentaId: transbank },
        ],
      });
      expect(configurado.status).toBe(200);
      return { caja, transbank };
    }

    async function abrirTurno(cajaId: string) {
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId: cajaId, fecha: new Date().toISOString() });
      expect(abierta.status).toBe(201);
      return abierta.body.id as string;
    }

    let correlativo = 300;
    /** Un cobro con tarjeta ahora mismo (dos seguidos quedan a segundos de distancia: un par). */
    async function cobrarConTarjeta(clienteId: string, medioPago: 'debito' | 'credito', monto: number) {
      correlativo += 1;
      const ventaId = await ventaParaCobrar(app.get(DataSource), clienteId, `00000000-0000-4000-8000-0000000003${String(correlativo).padStart(2, '0')}`.slice(0, 36));
      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago,
        imputaciones: [{ ventaId, monto, saldoPendiente: monto }],
      });
      expect(respuesta.status).toBe(201);
      return respuesta.body.id as string;
    }

    /** Un JPEG "de mentira" del tamaño pedido: cabecera real y relleno. */
    function jpegDe(bytes: number): Buffer {
      const b = Buffer.alloc(bytes, 0x5a);
      b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0;
      return b;
    }

    it('C3-RF1: la línea de tarjeta guarda las operaciones del voucher; cerrar sin foto ni operaciones sigue siendo válido (C3-RN1)', async () => {
      const clienteId = await registrarCliente();
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      await cobrarConTarjeta(clienteId, 'debito', 10000);
      await cobrarConTarjeta(clienteId, 'credito', 15000);

      const conOperaciones = await http
        .patch(`/cierre-caja/${cierreId}/cerrar`)
        .send({ contado: 0, declarados: [{ medio: 'tarjeta', monto: 25000, operaciones: 2 }] });
      expect(conOperaciones.status).toBe(200);
      expect(conOperaciones.body.lineas.find((l: { medio: string }) => l.medio === 'tarjeta')).toMatchObject({
        declarado: 25000,
        descuadre: 0,
        operaciones: 2,
      });
      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body;
      expect(cierre.lineas.find((l: { medio: string }) => l.medio === 'tarjeta').operaciones).toBe(2);
      expect(cierre.sinVoucher).toBe(false);

      // Otro turno, sin operaciones ni foto: válido, sin marca.
      const cierre2 = await abrirTurno(caja);
      await cobrarConTarjeta(clienteId, 'debito', 5000);
      const sinNada = await http
        .patch(`/cierre-caja/${cierre2}/cerrar`)
        .send({ contado: 0, declarados: [{ medio: 'tarjeta', monto: 5000 }] });
      expect(sinNada.status).toBe(200);
      expect(sinNada.body.sinVoucher).toBe(false);
      expect(sinNada.body.lineas.find((l: { medio: string }) => l.medio === 'tarjeta').operaciones).toBeNull();
      const detalle = await http.get(`/cierre-caja/${cierre2}`);
      expect(detalle.body.tarjeta.tieneFoto).toBe(false);
    });

    it('C3-RN2: la foto se guarda CIFRADA (el bytea no empieza como JPEG) y GET la devuelve descifrada e idéntica', async () => {
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const foto = jpegDe(300 * 1024);

      const subida = await http.put(`/cierre-caja/${cierreId}/voucher`).attach('foto', foto, 'voucher.jpg');
      expect(subida.status).toBe(200);
      expect(subida.body).toEqual({ bytes: 300 * 1024 });

      // En la base no está en claro.
      const [fila] = await sql(`SELECT foto_cifrada, bytes FROM tesoreria_vouchers WHERE cierre_id = $1`, [cierreId]);
      const guardado: Buffer = fila.foto_cifrada;
      expect(Number(fila.bytes)).toBe(300 * 1024);
      expect(guardado.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(false);
      expect(guardado.includes(foto.subarray(100, 200))).toBe(false);

      // Y vuelve idéntica.
      const bajada = await http.get(`/cierre-caja/${cierreId}/voucher`).buffer(true).parse((res, cb) => {
        const trozos: Buffer[] = [];
        res.on('data', (t: Buffer) => trozos.push(t));
        res.on('end', () => cb(null, Buffer.concat(trozos)));
      });
      expect(bajada.status).toBe(200);
      expect(bajada.headers['content-type']).toContain('image/jpeg');
      expect((bajada.body as Buffer).equals(foto)).toBe(true);

      // Subir otra la reemplaza (una por cierre).
      const otra = jpegDe(1024);
      expect((await http.put(`/cierre-caja/${cierreId}/voucher`).attach('foto', otra, 'v2.jpg')).status).toBe(200);
      const [{ bytes }] = await sql(`SELECT bytes FROM tesoreria_vouchers WHERE cierre_id = $1`, [cierreId]);
      expect(Number(bytes)).toBe(1024);
    });

    it('una foto de 800 KB se rechaza con 413 y mensaje; un archivo que no es JPEG, con 422; sin foto, 404', async () => {
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);

      const grande = await http.put(`/cierre-caja/${cierreId}/voucher`).attach('foto', jpegDe(800 * 1024), 'v.jpg');
      expect(grande.status).toBe(413);
      expect(grande.body.code).toBe('FOTO_DE_VOUCHER_DEMASIADO_GRANDE');
      expect(grande.body.message).toContain('500 KB');

      const noJpeg = await http.put(`/cierre-caja/${cierreId}/voucher`).attach('foto', Buffer.from('hola'), 'v.txt');
      expect(noJpeg.status).toBe(422);

      expect((await http.get(`/cierre-caja/${cierreId}/voucher`)).status).toBe(404);
    });

    it('C3-RF2: el detalle lista los cobros de tarjeta con hora, monto, medio, venta y quién cobró; el anulado aparece marcado', async () => {
      const clienteId = await registrarCliente();
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const uno = await cobrarConTarjeta(clienteId, 'debito', 12990);
      const dos = await cobrarConTarjeta(clienteId, 'credito', 8000);
      expect((await http.patch(`/cobros/${dos}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 0, declarados: [{ medio: 'tarjeta', monto: 12990, operaciones: 1 }] });

      const detalle = await http.get(`/cierre-caja/${cierreId}`);

      expect(detalle.status).toBe(200);
      expect(detalle.body.cierre.id).toBe(cierreId);
      expect(detalle.body.cobrosDeTarjeta).toHaveLength(2);
      expect(detalle.body.cobrosDeTarjeta[0]).toMatchObject({
        cobroId: uno,
        monto: 12990,
        medio: 'debito',
        cobradoPor: 'tester',
        anulado: false,
      });
      expect(detalle.body.cobrosDeTarjeta[0].fecha).toEqual(expect.any(String));
      expect(detalle.body.cobrosDeTarjeta[1]).toMatchObject({ cobroId: dos, monto: 8000, medio: 'credito', anulado: true });
      // La comparación cuenta solo lo vivo.
      expect(detalle.body.comparacion).toEqual({
        cobrosDelSistema: 1,
        sumaDelSistema: 12990,
        operacionesDelVoucher: 1,
        totalDelVoucher: 12990,
      });
      expect(detalle.body.sugerencias).toEqual([]);
    });

    it('C3-CA1 de punta a punta: cobro duplicado, voucher menor → la sugerencia lo señala; anularlo desde ahí pasa por AnularCobro y el detalle deja de contarlo', async () => {
      const clienteId = await registrarCliente();
      const { caja, transbank } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      await cobrarConTarjeta(clienteId, 'debito', 25000);
      const original = await cobrarConTarjeta(clienteId, 'debito', 12990);
      const duplicado = await cobrarConTarjeta(clienteId, 'debito', 12990); // segundos después, mismo monto
      // El voucher dice $12.990 menos: la máquina la pasó una vez, el sistema dos.
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({
        contado: 0,
        declarados: [{ medio: 'tarjeta', monto: 25000 + 12990, operaciones: 2 }],
      });

      const antes = await http.get(`/cierre-caja/${cierreId}`);
      const sugerencia = antes.body.sugerencias.find((s: { tipo: string }) => s.tipo === 'cobro_duplicado');
      expect(sugerencia).toBeDefined();
      expect(sugerencia.explicaLaDiferencia).toBe(true);
      expect(sugerencia.cobros.map((c: { cobroId: string }) => c.cobroId)).toEqual([duplicado]);
      expect(sugerencia.titulo).toContain('dos veces');

      // El usuario decide: anula el duplicado por la acción que ya existe.
      expect((await http.patch(`/cobros/${duplicado}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);
      // Pasó por AnularCobro: la plata volvió de Transbank por cobrar.
      expect((await http.get(`/cuentas/${transbank}`)).body.saldo).toBe(25000 + 12990);

      // El detalle es una ventana viva (C3-RN4): ya no lo cuenta y la sugerencia se apaga.
      const despues = await http.get(`/cierre-caja/${cierreId}`);
      expect(despues.body.cobrosDeTarjeta.find((c: { cobroId: string }) => c.cobroId === duplicado).anulado).toBe(true);
      expect(despues.body.cobrosDeTarjeta.find((c: { cobroId: string }) => c.cobroId === original).anulado).toBe(false);
      expect(despues.body.comparacion).toMatchObject({ cobrosDelSistema: 2, sumaDelSistema: 25000 + 12990 });
      expect(despues.body.sugerencias).toEqual([]);
      // Y la línea del cierre sigue congelada como se cerró.
      expect(despues.body.tarjeta).toMatchObject({ esperado: 25000 + 12990 + 12990, declarado: 25000 + 12990, descuadre: -12990 });
    });

    it('un turno sin tarjeta tiene detalle sin tarjeta, sin comparación y sin sugerencias', async () => {
      const { caja } = await localConCuentas(10000);
      const cierreId = await abrirTurno(caja);
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 10000 });

      const detalle = await http.get(`/cierre-caja/${cierreId}`);

      expect(detalle.status).toBe(200);
      expect(detalle.body).toMatchObject({ tarjeta: null, cobrosDeTarjeta: [], comparacion: null, sugerencias: [] });
    });
  });

  // ---------------------------------------------------------------------
  // C4: el abono de Transbank y la comisión (PRD del cierre de caja).
  // ---------------------------------------------------------------------

  describe('C4 · el abono de Transbank y la comisión', () => {
    async function cuentasDeTarjeta() {
      const caja = await crearCuenta({ nombre: 'Caja' });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      const banco = await crearCuenta({ nombre: 'Banco', tipo: 'banco' });
      const configurado = await http.put('/cuentas/destino-por-medio').send({
        destinos: [
          { medio: 'efectivo', cuentaId: caja },
          { medio: 'debito', cuentaId: transbank },
          { medio: 'credito', cuentaId: transbank },
          { medio: 'transferencia', cuentaId: banco },
        ],
      });
      expect(configurado.status).toBe(200);
      return { caja, transbank, banco };
    }

    let correlativo = 400;
    async function cobrarConTarjeta(clienteId: string, medioPago: 'debito' | 'credito', monto: number, fecha = new Date()) {
      correlativo += 1;
      const ventaId = await ventaParaCobrar(app.get(DataSource), clienteId, `00000000-0000-4000-8000-0000000004${String(correlativo).padStart(2, '0')}`.slice(0, 36));
      const respuesta = await http.post('/cobros').send({
        clienteId,
        fecha: fecha.toISOString(),
        medioPago,
        imputaciones: [{ ventaId, monto, saldoPendiente: monto }],
      });
      expect(respuesta.status).toBe(201);
    }

    const saldo = async (id: string) => (await http.get(`/cuentas/${id}`)).body.saldo as number;
    /**
     * HOY, EN EL MISMO CALENDARIO QUE USA EL SISTEMA: EL CHILENO.
     *
     * La conciliación lee `desde`/`hasta` como días chilenos, así que "hoy"
     * tiene que ser el día de Chile y no el de la máquina. Con cualquiera de
     * los dos días de máquina (UTC en el CI, Chile en local) el test fallaba a
     * alguna hora: un cobro hecho después de las 20:00 en Chile ya es "mañana"
     * en UTC, y el test pedía conciliar un día distinto del que tenía el cobro.
     */
    const hoy = () => diaChileno(new Date());

    it('C4-CA1: pendiente $100.000, abono $98.100 conciliando $100.000 → por cobrar baja $100.000, banco sube $98.100, gasto de $1.900 en "Comisiones de tarjeta"; repetir la clave no duplica', async () => {
      const clienteId = await registrarCliente();
      const { transbank, banco } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 60000);
      await cobrarConTarjeta(clienteId, 'credito', 40000);
      expect(await saldo(transbank)).toBe(100000);

      const abono = await http.post('/cuentas/abonos-tarjeta').send({
        montoAbonado: 98100,
        fecha: hoy(),
        desde: hoy(),
        hasta: hoy(),
        destinoId: banco,
        clave: 'abono-ca1',
      });

      expect(abono.status).toBe(201);
      expect(abono.body.abono).toMatchObject({ montoAbonado: 98100, montoConciliado: 100000, comision: 1900, estado: 'registrado' });
      // La transferencia sacó $98.100 y el gasto (por `gasto.registrado`) los otros $1.900.
      expect(await saldo(transbank)).toBe(0);
      expect(await saldo(banco)).toBe(98100);
      // El gasto existe en compras, en su categoría, con nombre.
      const categorias = (await http.get('/categorias-gasto')).body as Array<{ id: string; nombre: string }>;
      const comisiones = categorias.find((c) => c.nombre === 'Comisiones de tarjeta');
      expect(comisiones).toBeDefined();
      const gastos = (await http.get('/gastos')).body as Array<{ categoriaId: string; monto: number; descripcion: string }>;
      const gasto = gastos.find((g) => g.categoriaId === comisiones!.id);
      expect(gasto).toMatchObject({ monto: 1900 });
      expect(gasto!.descripcion).toContain('Comisión de la máquina de tarjetas');

      // Mismo abono, misma clave: nada se duplica.
      const otraVez = await http.post('/cuentas/abonos-tarjeta').send({
        montoAbonado: 98100,
        fecha: hoy(),
        desde: hoy(),
        hasta: hoy(),
        destinoId: banco,
        clave: 'abono-ca1',
      });
      expect(otraVez.status).toBe(201);
      expect(otraVez.body.abono.id).toBe(abono.body.abono.id);
      expect(await saldo(transbank)).toBe(0);
      expect(await saldo(banco)).toBe(98100);
      expect(((await http.get('/gastos')).body as unknown[]).length).toBe(gastos.length);
    });

    it('sin período: transfiere lo abonado, no registra gasto, y el reporte lo lista como "sin comisión declarada"', async () => {
      const clienteId = await registrarCliente();
      const { transbank, banco } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 100000);

      const abono = await http.post('/cuentas/abonos-tarjeta').send({ montoAbonado: 98100, fecha: hoy(), destinoId: banco });

      expect(abono.status).toBe(201);
      expect(abono.body.abono.comision).toBeNull();
      expect(await saldo(transbank)).toBe(1900);
      expect(await saldo(banco)).toBe(98100);
      expect(((await http.get('/gastos')).body as unknown[]).length).toBe(0);
      const reporte = await http.get(`/cuentas/conciliacion-tarjeta?desde=${hoy()}&hasta=${hoy()}`);
      expect(reporte.status).toBe(200);
      expect(reporte.body.abonos[0]).toMatchObject({ montoAbonado: 98100, sinComisionDeclarada: true });
    });

    it('C4-RN4: abono $150.000 con saldo $100.000 → rechazado con el mensaje, saldos intactos', async () => {
      const clienteId = await registrarCliente();
      const { transbank, banco } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 100000);

      const abono = await http.post('/cuentas/abonos-tarjeta').send({ montoAbonado: 150000, fecha: hoy(), destinoId: banco });

      expect(abono.status).toBe(409);
      expect(abono.body.code).toBe('ABONO_DE_TARJETA_INVALIDO');
      expect(abono.body.message).toContain('Transbank por cobrar tiene $100.000');
      expect(abono.body.message).toContain('faltan cobros con tarjeta por registrar');
      expect(await saldo(transbank)).toBe(100000);
      expect(await saldo(banco)).toBe(0);
    });

    it('C4-RF3: la conciliación del período: vendido $500.000 (300 débito + 200 crédito), dos abonos $490.500, comisión $9.500 → 1,9%, pendiente = saldo actual', async () => {
      const clienteId = await registrarCliente();
      const { transbank, banco } = await cuentasDeTarjeta();
      await cobrarConTarjeta(clienteId, 'debito', 300000);
      await cobrarConTarjeta(clienteId, 'credito', 200000);
      // Dos abonos que conciliando lo vendido dejan $9.500 de comisión.
      expect(
        (await http.post('/cuentas/abonos-tarjeta').send({ montoAbonado: 294300, fecha: hoy(), montoConciliado: 300000, destinoId: banco, clave: 'r1' })).status,
      ).toBe(201);
      expect(
        (await http.post('/cuentas/abonos-tarjeta').send({ montoAbonado: 196200, fecha: hoy(), montoConciliado: 200000, destinoId: banco, clave: 'r2' })).status,
      ).toBe(201);

      const reporte = await http.get(`/cuentas/conciliacion-tarjeta?desde=${hoy()}&hasta=${hoy()}`);

      expect(reporte.status).toBe(200);
      expect(reporte.body.vendido).toEqual({ debito: 300000, credito: 200000, total: 500000 });
      expect(reporte.body.abonado).toBe(490500);
      expect(reporte.body.comision).toBe(9500);
      expect(reporte.body.comisionEfectiva).toBe(1.9);
      expect(reporte.body.pendienteDeAbono).toBe(0);
      expect(reporte.body.cuentaPorCobrar).toMatchObject({ id: transbank, nombre: 'Transbank por cobrar' });
      expect(reporte.body.abonos).toHaveLength(2);
      expect(reporte.body.abonos.map((a: { comision: number }) => a.comision).sort()).toEqual([3800, 5700]);
      // Los saldos cuadran: todo lo cobrado se fue al banco menos la comisión.
      expect(await saldo(banco)).toBe(490500);
      expect(await saldo(transbank)).toBe(0);
    });

    it('C4-RN1: el abono NO toca el cierre del día: mismas líneas antes y después', async () => {
      const clienteId = await registrarCliente();
      const { caja, transbank, banco } = await cuentasDeTarjeta();
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId: caja, fecha: new Date().toISOString() });
      await cobrarConTarjeta(clienteId, 'debito', 50000);
      await http.patch(`/cierre-caja/${abierta.body.id}/cerrar`).send({ contado: 0, declarados: [{ medio: 'tarjeta', monto: 50000 }] });
      const antes = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body[0];

      expect((await http.post('/cuentas/abonos-tarjeta').send({ montoAbonado: 49050, fecha: hoy(), montoConciliado: 50000, destinoId: banco })).status).toBe(201);

      const despues = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body[0];
      expect(despues.lineas).toEqual(antes.lineas);
      expect(despues.resumen).toEqual(antes.resumen);
      expect(await saldo(transbank)).toBe(0);
    });
  });

  // ---------------------------------------------------------------------
  // C5: retiros, reabrir, historial filtrable, recordatorio (PRD del cierre de caja).
  // ---------------------------------------------------------------------

  describe('C5 · retiros, reabrir e historial', () => {
    const conClaveReal = async (clave: string) => {
      const hash = await app.get(BcryptHashService).hashear(clave);
      await app.get(DataSource).query(`UPDATE identidad_usuarios SET password_hash = $1 WHERE id = $2`, [hash, USUARIO_ID_PRUEBA]);
    };

    async function abrirTurno(cajaId: string) {
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId: cajaId, fecha: new Date().toISOString() });
      expect(abierta.status).toBe(201);
      return abierta.body.id as string;
    }

    it('C5-CA1: retiro de $5.000 con motivo "pan" sale del cajón como "Retiro: pan", baja el esperado, aparece en el historial; la misma clave no duplica', async () => {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 20000 });
      const cierreId = await abrirTurno(caja);

      const retiro = await http.post(`/cuentas/${caja}/retiros`).send({ monto: 5000, motivo: 'pan', claveDeRetiro: 'r-1' });
      expect(retiro.status).toBe(201);
      expect(retiro.body).toEqual({ saldo: 15000, concepto: 'Retiro: pan' });

      // El arqueo lo cuenta como salida de efectivo: el esperado del cajón baja $5.000.
      const arqueo = await http.get(`/cierre-caja/${cierreId}/arqueo`);
      expect(arqueo.body.salidasEfectivo).toBe(5000);
      expect(arqueo.body.enCajon).toBe(15000);

      // Reintentar con la misma clave: un solo retiro.
      const otraVez = await http.post(`/cuentas/${caja}/retiros`).send({ monto: 5000, motivo: 'pan', claveDeRetiro: 'r-1' });
      expect(otraVez.status).toBe(201);
      expect(otraVez.body.saldo).toBe(15000);

      // Cerrado el turno, el historial trae el retiro con su motivo.
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 15000 });
      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body;
      expect(cierre.resumen.descuadre).toBe(0);
      expect(cierre.retiros).toEqual([expect.objectContaining({ monto: 5000, motivo: 'pan' })]);
      expect(cierre.retirosTotal).toBe(5000);
      // Y el kardex tiene la fila con su medio.
      const movs = (await http.get(`/cuentas/${caja}/movimientos`)).body as Array<{ concepto: string; delta: number; medioPago?: string | null }>;
      expect(movs.find((m) => m.concepto === 'Retiro: pan')).toMatchObject({ delta: -5000 });
    });

    it('un retiro mal anotado se anula con una reversa: el cajón vuelve, el retiro queda y el cierre lo muestra anulado', async () => {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 100000 });
      const cierreId = await abrirTurno(caja);
      // Anotó $50.000 cuando sacó $5.000.
      await http.post(`/cuentas/${caja}/retiros`).send({ monto: 50000, motivo: 'pan', claveDeRetiro: 'r-mal' });
      await http.post(`/cuentas/${caja}/retiros`).send({ monto: 5000, motivo: 'pan', claveDeRetiro: 'r-bien' });
      const movs = (await http.get(`/cuentas/${caja}/movimientos`)).body as Array<{ id: string; delta: number; referenciaId: string }>;
      const elMalo = movs.find((m) => m.referenciaId === 'retiro:r-mal')!;

      const anulado = await http.post(`/cuentas/${caja}/retiros/${elMalo.id}/anulacion`).send({});
      expect(anulado.status).toBe(201);
      expect(anulado.body).toEqual({ saldo: 95000, concepto: 'Retiro anulado: pan' });
      // Dos veces: una sola reversa.
      const otraVez = (await http.post(`/cuentas/${caja}/retiros/${elMalo.id}/anulacion`).send({})).body as { saldo: number };
      expect(otraVez.saldo).toBe(95000);

      // Lo que debería haber en el cajón: 100.000 − 50.000 + 50.000 − 5.000.
      const arqueo = (await http.get(`/cierre-caja/${cierreId}/arqueo`)).body as { enCajon: number };
      expect(arqueo.enCajon).toBe(95000);

      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 95000 });
      const [cierre] = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body as Array<{
        resumen: { descuadre: number };
        retiros: Array<{ anulado?: boolean }>;
      }>;
      expect(cierre.resumen.descuadre).toBe(0);
      expect(cierre.retiros).toEqual([
        expect.objectContaining({ monto: 50000, motivo: 'pan (anulado)', anulado: true }),
        expect.objectContaining({ monto: 5000, motivo: 'pan' }),
      ]);
      expect(cierre.retiros[1].anulado).toBeUndefined();
      // Con el turno cerrado ya no se anula: se reabre el cierre.
      const tarde = await http.post(`/cuentas/${caja}/retiros/${movs.find((m) => m.referenciaId === 'retiro:r-bien')!.id}/anulacion`).send({});
      expect([tarde.status, (tarde.body as { code: string }).code]).toEqual([422, 'RETIRO_INVALIDO']);
    });

    it('retiro sin motivo → 422; con el turno cerrado → 422; mayor al saldo → 422 con el saldo en el mensaje', async () => {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 3000 });
      // Sin turno abierto.
      const sinTurno = await http.post(`/cuentas/${caja}/retiros`).send({ monto: 1000, motivo: 'pan' });
      expect(sinTurno.status).toBe(422);
      expect(sinTurno.body.code).toBe('RETIRO_INVALIDO');
      const cierreId = await abrirTurno(caja);
      // Sin motivo.
      const sinMotivo = await http.post(`/cuentas/${caja}/retiros`).send({ monto: 1000, motivo: '   ' });
      expect(sinMotivo.status).toBe(422);
      expect(sinMotivo.body.code).toBe('MOTIVO_OBLIGATORIO');
      // Más de lo que hay.
      const deMas = await http.post(`/cuentas/${caja}/retiros`).send({ monto: 5000, motivo: 'gasfíter' });
      expect(deMas.status).toBe(422);
      expect(deMas.body.message).toContain('$3.000');
      expect((await http.get(`/cuentas/${caja}`)).body.saldo).toBe(3000);
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 3000 });
    });

    it('C5-CA2: reabrir exige clave de supervisor y motivo; el original queda reemplazado con sus líneas intactas y nace uno nuevo abierto con el mismo saldoAlAbrir', async () => {
      await conClaveReal('clave-e2e');
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 10000 });
      const cierreId = await abrirTurno(caja);
      await http.post(`/cuentas/${caja}/movimientos`).send({ delta: 5000, concepto: 'Cobro', medioPago: 'efectivo' });
      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 12000 }); // faltan $3.000

      // Sin clave o con clave mala: nada cambia (409 = clave incorrecta, como en las otras acciones de dueño).
      expect((await http.post(`/cierre-caja/${cierreId}/reabrir`).send({ clave: 'mala', motivo: 'faltó contar el sobre' })).status).toBe(409);
      expect((await http.get(`/cierre-caja?cuentaId=${caja}`)).body[0].estado).toBe('cerrado');
      // Sin motivo: 422 y nada cambia.
      const sinMotivo = await http.post(`/cierre-caja/${cierreId}/reabrir`).send({ clave: 'clave-e2e', motivo: '  ' });
      expect([sinMotivo.status, sinMotivo.body]).toEqual([422, expect.anything()]);
      expect(sinMotivo.body.code).toBe('MOTIVO_OBLIGATORIO');

      const reabierto = await http.post(`/cierre-caja/${cierreId}/reabrir`).send({ clave: 'clave-e2e', motivo: 'faltó contar el sobre' });
      expect(reabierto.status).toBe(201);
      expect(reabierto.body).toEqual({ nuevoCierreId: expect.any(String), reemplazadoId: cierreId });

      const historial = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body as Array<Record<string, unknown>>;
      expect(historial).toHaveLength(2);
      const original = historial.find((c) => c.id === cierreId)!;
      const nuevo = historial.find((c) => c.id === reabierto.body.nuevoCierreId)!;
      expect(original).toMatchObject({
        estado: 'reemplazado',
        reemplazadoPor: reabierto.body.nuevoCierreId,
        motivoReapertura: 'faltó contar el sobre',
        resumen: expect.objectContaining({ descuadre: -3000 }),
      });
      expect((original.lineas as unknown[]).length).toBe(1);
      expect(nuevo).toMatchObject({ estado: 'abierto', saldoAlAbrir: 10000, fecha: original.fecha, reemplazadoPor: null });
      // La caja está abierta de nuevo sobre el mismo turno.
      expect((await http.get(`/cierre-caja/abierta?cuentaId=${caja}`)).body.id).toBe(reabierto.body.nuevoCierreId);

      // Un reemplazado no se vuelve a reabrir (C5-RN2).
      const deNuevo = await http.post(`/cierre-caja/${cierreId}/reabrir`).send({ clave: 'clave-e2e', motivo: 'otra vez' });
      expect(deNuevo.status).toBe(422);
      expect(deNuevo.body.code).toBe('CIERRE_NO_REABRIBLE');

      // Se vuelve a cerrar contando bien: cuadra, y el descuadre por persona ignora el reemplazado.
      await http.patch(`/cierre-caja/${reabierto.body.nuevoCierreId}/cerrar`).send({ contado: 15000 });
      const personas = (await http.get('/cierre-caja/descuadre-por-persona')).body;
      const tester = personas.find((p: { persona: string }) => p.persona === 'tester');
      expect(tester).toMatchObject({ cierres: 1, cuadraron: 1, descuadreTotal: 0 });
    });

    it('C5-RF4: el historial filtra por descuadre y por quién cerró, y por fechas', async () => {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 10000 });
      const c1 = await abrirTurno(caja);
      await http.patch(`/cierre-caja/${c1}/cerrar`).send({ contado: 10000 }); // cuadró
      const c2 = await abrirTurno(caja);
      await http.patch(`/cierre-caja/${c2}/cerrar`).send({ contado: 9000 }); // faltan $1.000

      const conDescuadre = await http.get(`/cierre-caja?cuentaId=${caja}&soloConDescuadre=true`);
      expect(conDescuadre.status).toBe(200);
      expect(conDescuadre.body.map((c: { id: string }) => c.id)).toEqual([c2]);

      const todos = await http.get(`/cierre-caja?cuentaId=${caja}`);
      expect(todos.body).toHaveLength(2);

      const porPersona = await http.get(`/cierre-caja?cuentaId=${caja}&usuarioCierreId=${USUARIO_ID_PRUEBA}`);
      expect(porPersona.body).toHaveLength(2);
      const nadie = await http.get(`/cierre-caja?cuentaId=${caja}&usuarioCierreId=00000000-0000-4000-8000-000000000000`);
      expect(nadie.body).toHaveLength(0);

      // "Hoy" es el día de Chile, igual que lo filtra el servidor
      // (`inicioDelDiaChileno`). Con la fecha del proceso, el CI (que corre en
      // UTC) pedía mañana entre las 00:00 y las 03:00 UTC y no encontraba nada.
      const hoy = diaChileno(new Date());
      const manana = new Date(Date.parse(`${hoy}T12:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      expect((await http.get(`/cierre-caja?desde=${hoy}&hasta=${hoy}`)).body).toHaveLength(2);
      expect((await http.get(`/cierre-caja?desde=${manana}&hasta=${manana}`)).body).toHaveLength(0);
    });

    it('la diferencia al abrir queda en el cierre: un ajuste de −$1.140 antes de abrir sale en ese turno y no en el siguiente', async () => {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 20000 });
      // Lo que hace la pantalla al abrir contando $18.860 con $20.000 anotados.
      await http
        .post(`/cuentas/${caja}/movimientos`)
        .send({ delta: -1140, concepto: 'Ajuste al abrir la caja: había menos plata que la anotada', medioPago: 'efectivo' });
      const cierreId = await abrirTurno(caja);

      // El cuadre del turno no cambia: se abrió con lo contado.
      const arqueo = (await http.get(`/cierre-caja/${cierreId}/arqueo`)).body as { enCajon: number };
      expect(arqueo.enCajon).toBe(18860);
      const abierto = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body as Array<{ id: string; ajusteAlAbrir: number; saldoAlAbrir: number }>;
      expect(abierto[0]).toMatchObject({ id: cierreId, ajusteAlAbrir: -1140, saldoAlAbrir: 18860 });

      await http.patch(`/cierre-caja/${cierreId}/cerrar`).send({ contado: 18860 });
      const segundo = await abrirTurno(caja);
      const historial = (await http.get(`/cierre-caja?cuentaId=${caja}`)).body as Array<{ id: string; ajusteAlAbrir: number }>;
      expect(historial.find((c) => c.id === cierreId)!.ajusteAlAbrir).toBe(-1140);
      // El ajuste de la mañana anterior no se le pega al turno de hoy.
      expect(historial.find((c) => c.id === segundo)!.ajusteAlAbrir).toBe(0);
      await http.patch(`/cierre-caja/${segundo}/cerrar`).send({ contado: 18860 });
    });

    it('C5-RF2: la hora de cierre del local se configura como HH:MM y se rechaza si no se entiende', async () => {
      const locales = (await http.get('/sucursales')).body as Array<{ id: string; horaDeCierre?: string | null }>;
      const matriz = locales[0];
      expect((await http.patch(`/sucursales/${matriz.id}`).send({ horaDeCierre: '22:30' })).status).toBe(200);
      const releido = ((await http.get('/sucursales')).body as Array<{ id: string; horaDeCierre: string | null }>).find((s) => s.id === matriz.id);
      expect(releido?.horaDeCierre).toBe('22:30');
      const mala = await http.patch(`/sucursales/${matriz.id}`).send({ horaDeCierre: '25:99' });
      expect(mala.status).toBe(409);
      expect(mala.body.code).toBe('HORA_DE_CIERRE_INVALIDA');
      expect((await http.patch(`/sucursales/${matriz.id}`).send({ horaDeCierre: null })).status).toBe(200);
    });
  });

  // ---------------------------------------------------------------------
  // A8 (PRD del cobro integrado): devolver una venta pagada con tarjeta sacaba
  // billetes del cajón. La devolución sale por donde salió la plata.
  // ---------------------------------------------------------------------

  describe('A8 · la devolución sale por donde salió la plata', () => {
    /** Caja con $20.000 de fondo para el efectivo, Transbank por cobrar para la tarjeta (C1). */
    async function localConCuentas() {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 20000 });
      const transbank = await crearCuenta({ nombre: 'Transbank por cobrar', tipo: 'billetera_digital' });
      const configurado = await http.put('/cuentas/destino-por-medio').send({
        destinos: [
          { medio: 'efectivo', cuentaId: caja },
          { medio: 'debito', cuentaId: transbank },
          { medio: 'credito', cuentaId: transbank },
        ],
      });
      expect(configurado.status).toBe(200);
      return { caja, transbank };
    }

    async function abrirTurno(cajaId: string) {
      await new Promise((r) => setTimeout(r, 30));
      const abierta = await http.post('/cierre-caja').send({ cuentaId: cajaId, fecha: new Date().toISOString() });
      expect(abierta.status).toBe(201);
      return (abierta.body as { id: string }).id;
    }

    /** Lo que debería haber en el cajón: el número que el cajero cuenta al cerrar. */
    async function enCajon(cierreId: string): Promise<number> {
      const arqueo = await http.get(`/cierre-caja/${cierreId}/arqueo`);
      expect(arqueo.status).toBe(200);
      return (arqueo.body as { enCajon: number }).enCajon;
    }

    async function saldo(cuentaId: string): Promise<number> {
      const cuenta = await http.get(`/cuentas/${cuentaId}`);
      expect(cuenta.status).toBe(200);
      return (cuenta.body as { saldo: number }).saldo;
    }

    /**
     * Una venta de mostrador emitida y cobrada con un medio, como la deja el
     * punto de venta. Comprobante interno: su nota de crédito se emite sin
     * esperar al SII, y lo que se prueba acá es la plata.
     */
    async function ventaCobrada(medioPago: string, total: number, cliente = http): Promise<string> {
      const clienteId = await registrarCliente();
      const borrador = await cliente.post('/ventas').send({
        tipoDocumento: 'ticket',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'contado',
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
      });
      expect(borrador.status).toBe(201);
      const ventaId = (borrador.body as { id: string }).id;
      expect((await cliente.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      const cobro = await cliente.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago,
        imputaciones: [{ ventaId, monto: total, saldoPendiente: total }],
      });
      expect(cobro.status).toBe(201);
      return ventaId;
    }

    /** La nota de crédito por el total, con la forma elegida, emitida. */
    async function devolver(ventaId: string, formaDevolucion: string, total: number, cliente = http) {
      const nota = await cliente.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución',
        formaDevolucion,
        fecha: new Date().toISOString(),
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
      });
      expect([nota.status, nota.body]).toEqual([201, expect.anything()]);
      const notaId = (nota.body as { id: string }).id;
      expect((await cliente.post(`/notas-credito/${notaId}/emitir`)).status).toBe(201);
      return notaId;
    }

    /** Una venta de mostrador emitida al fiado y sin cobrar: el cliente se la llevó y la debe. */
    async function ventaFiada(total: number): Promise<{ ventaId: string; clienteId: string }> {
      const clienteId = await registrarCliente();
      const borrador = await http.post('/ventas').send({
        tipoDocumento: 'ticket',
        clienteId,
        fecha: new Date().toISOString(),
        formaPago: 'credito',
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
      });
      expect(borrador.status).toBe(201);
      const ventaId = (borrador.body as { id: string }).id;
      expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
      return { ventaId, clienteId };
    }

    async function deudaDe(clienteId: string): Promise<number> {
      const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
      expect(cuenta.status).toBe(200);
      return (cuenta.body as { saldoDeudor: number }).saldoDeudor;
    }

    it('P8 · la venta fiada devuelta en efectivo no saca plata del cajón: le rebaja la deuda', async () => {
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const { ventaId, clienteId } = await ventaFiada(8000);
      expect(await deudaDe(clienteId)).toBe(8000);

      await devolver(ventaId, 'efectivo', 8000);

      expect(await saldo(caja)).toBe(20000);
      expect(await enCajon(cierreId)).toBe(20000);
      expect(await deudaDe(clienteId)).toBe(0);
    });

    it('P8 · cobrada a medias: dos notas en efectivo no sacan más de lo que entró, y el resto baja la deuda', async () => {
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const { ventaId, clienteId } = await ventaFiada(10000);
      const cobro = await http.post('/cobros').send({
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'efectivo',
        imputaciones: [{ ventaId, monto: 4000, saldoPendiente: 10000 }],
      });
      expect(cobro.status).toBe(201);
      expect([await enCajon(cierreId), await deudaDe(clienteId)]).toEqual([24000, 6000]);

      await devolver(ventaId, 'efectivo', 3000);
      expect([await enCajon(cierreId), await deudaDe(clienteId)]).toEqual([21000, 6000]);

      // De los $4.000 que entraron ya salieron $3.000: sale $1.000 y $6.000 bajan la deuda.
      await devolver(ventaId, 'efectivo', 7000);
      expect([await enCajon(cierreId), await deudaDe(clienteId)]).toEqual([20000, 0]);
      expect(await saldo(caja)).toBe(20000);
    });

    it('venta con débito a Transbank por cobrar devuelta a la tarjeta: el cajón no cambia y Transbank sí', async () => {
      const { caja, transbank } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const ventaId = await ventaCobrada('debito', 12990);
      expect(await saldo(transbank)).toBe(12990);

      await devolver(ventaId, 'tarjeta', 12990);

      expect(await saldo(transbank)).toBe(0);
      expect(await saldo(caja)).toBe(20000);
      expect(await enCajon(cierreId)).toBe(20000);
    });

    it('la misma venta con débito devuelta en efectivo (pasa): sale del cajón y Transbank no cambia', async () => {
      const { caja, transbank } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const ventaId = await ventaCobrada('debito', 12990);

      await devolver(ventaId, 'efectivo', 12990);

      expect(await saldo(caja)).toBe(7010);
      expect(await enCajon(cierreId)).toBe(7010);
      expect(await saldo(transbank)).toBe(12990);
    });

    it('la venta en efectivo devuelta en efectivo sigue como hoy: sale del cajón', async () => {
      const { caja, transbank } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const ventaId = await ventaCobrada('efectivo', 5000);
      expect(await enCajon(cierreId)).toBe(25000);

      await devolver(ventaId, 'efectivo', 5000);

      expect(await saldo(caja)).toBe(20000);
      expect(await enCajon(cierreId)).toBe(20000);
      expect(await saldo(transbank)).toBe(0);
    });

    it('el negocio con todo en una sola caja (don Claudio) sigue cuadrando: la tarjeta baja el saldo, no lo que hay que contar', async () => {
      const caja = await crearCuenta({ nombre: 'Caja', saldoInicial: 20000 });
      const configurado = await http.put('/cuentas/destino-por-medio').send({
        destinos: ['efectivo', 'debito', 'credito', 'transferencia', 'cheque'].map((medio) => ({ medio, cuentaId: caja })),
      });
      expect(configurado.status).toBe(200);
      const cierreId = await abrirTurno(caja);
      const conDebito = await ventaCobrada('debito', 5000);
      const enEfectivo = await ventaCobrada('efectivo', 3000);
      expect(await saldo(caja)).toBe(28000);
      expect(await enCajon(cierreId)).toBe(23000);

      // A la tarjeta: la plata sale de la única cuenta, pero no del cajón.
      await devolver(conDebito, 'tarjeta', 5000);
      expect(await saldo(caja)).toBe(23000);
      expect(await enCajon(cierreId)).toBe(23000);

      // En efectivo, exactamente como hoy.
      await devolver(enEfectivo, 'efectivo', 3000);
      expect(await saldo(caja)).toBe(20000);
      expect(await enCajon(cierreId)).toBe(20000);
    });

    // S61 (auditoría del 12-11; "sigue igual" en la prueba del 28-11): la venta
    // devuelta entera a la tarjeta seguía como cobro vivo, y el cierre y la
    // conciliación esperaban esa plata en la tarjeta. Resta el día que se anuló.
    it('S61 · la devolución a la tarjeta baja lo que el cierre y la conciliación esperan en tarjeta', async () => {
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      await ventaCobrada('debito', 1090);
      const devuelta = await ventaCobrada('debito', 1690);
      await devolver(devuelta, 'tarjeta', 1690);

      const arqueo = await http.get(`/cierre-caja/${cierreId}/arqueo`);
      const porMedio = (arqueo.body as { porMedio: Array<{ medio: string; esperado: number; cantidadDeCobros: number }> }).porMedio;
      expect(porMedio.find((m) => m.medio === 'debito')).toMatchObject({ esperado: 1090, cantidadDeCobros: 2 });

      const detalle = await http.get(`/cierre-caja/${cierreId}`);
      expect(detalle.status).toBe(200);
      const cuerpo = detalle.body as {
        comparacion: { cobrosDelSistema: number; sumaDelSistema: number };
        cobrosDeTarjeta: Array<{ monto: number; devolucion?: boolean; documento: string | null }>;
      };
      expect(cuerpo.comparacion).toMatchObject({ cobrosDelSistema: 2, sumaDelSistema: 1090 });
      const devoluciones = cuerpo.cobrosDeTarjeta.filter((c) => c.devolucion === true);
      expect(devoluciones.map((c) => c.monto)).toEqual([-1690]);
      expect(devoluciones[0].documento).toMatch(/^Nota de crédito/);

      const hoy = diaChileno(new Date());
      const conciliacion = await http.get(`/cuentas/conciliacion-tarjeta?desde=${hoy}&hasta=${hoy}`);
      expect((conciliacion.body as { vendido: { debito: number } }).vendido.debito).toBe(1090);
    });

    // Desde el 18-10-2026 la nota de crédito es del local donde se hace la
    // devolución: ahí vuelve la mercadería y de ahí sale la plata. Antes se
    // podía emitir desde el consolidado y la plata salía del local de la venta.
    it('el efectivo sale de la caja del local donde se hace la devolución, y desde el consolidado no se hace', async () => {
      /** Las mismas cabeceras que el front, parado en ese local (o en el consolidado). */
      const clienteEn = (sucursal: string): ClienteDePruebas => {
        const agente = request(app.getHttpServer() as Parameters<typeof request>[0]);
        const token = firmarTokenDePruebas(TENANT_ID_PRUEBA);
        const con = (req: request.Test) =>
          req.set('X-Tenant', TENANT_ID_PRUEBA).set('X-Sucursal', sucursal).set('Authorization', `Bearer ${token}`);
        return {
          get: (url: string) => con(agente.get(url)),
          post: (url: string) => con(agente.post(url)),
          patch: (url: string) => con(agente.patch(url)),
          put: (url: string) => con(agente.put(url)),
          delete: (url: string) => con(agente.delete(url)),
        };
      };
      // La casa matriz con su Caja de $20.000.
      const { caja } = await localConCuentas();
      await app.get(DataSource).query(
        `INSERT INTO tenancy_tenants (id, nombre, subdominio, rubro, plan, estado, sucursales_adicionales)
         VALUES ($1, 'Almacén de pruebas', 'pruebas-devolucion-multilocal', 'botilleria', 'inicio', 'activo', 9)
         ON CONFLICT (id) DO UPDATE SET plan = 'inicio', sucursales_adicionales = 9`,
        [TENANT_ID_PRUEBA],
      );
      const norte = await http.post('/sucursales').send({ nombre: 'Sucursal Norte' });
      expect(norte.status).toBe(201);
      const enNorte = clienteEn((norte.body as { id: string }).id);
      // La venta es del local Norte y su efectivo entró a la Caja de Norte.
      const ventaId = await ventaCobrada('efectivo', 5000, enNorte);
      const cajaNorte = ((await enNorte.get('/cuentas')).body as Array<{ id: string; tipo: string; saldo: number }>).find(
        (c) => c.tipo === 'caja',
      )!;
      expect(cajaNorte.saldo).toBe(5000);

      // Desde el consolidado no se hace: no hay un cajón de donde sacar la plata.
      const desdeTodos = await clienteEn('consolidado').post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución',
        formaDevolucion: 'efectivo',
        fecha: new Date().toISOString(),
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '0' }],
      });
      expect([desdeTodos.status, (desdeTodos.body as { code: string }).code]).toEqual([409, 'SIN_SUCURSAL_ACTIVA']);

      // El cliente la devuelve en la casa matriz: los billetes salen de ESE
      // cajón, y el de Norte, donde se vendió, no se toca.
      await devolver(ventaId, 'efectivo', 5000);

      expect(await saldo(caja)).toBe(15000);
      expect(((await enNorte.get(`/cuentas/${cajaNorte.id}`)).body as { saldo: number }).saldo).toBe(5000);
    });

    // S15 y #2 (auditoría del 12-11): el SII rechaza la nota, que ya devolvió
    // la plata. Copiarla, o hacer otra por lo mismo, la devolvía otra vez.
    it('S15 · la nota rechazada no devuelve dos veces: no se copia y otra por el total no sale', async () => {
      const { caja } = await localConCuentas();
      const cierreId = await abrirTurno(caja);
      const ventaId = await ventaCobrada('efectivo', 5000);
      const notaId = await devolver(ventaId, 'efectivo', 5000);
      expect(await enCajon(cierreId)).toBe(20000);
      // El SII la rechaza (como en la auditoría, se simula en la base).
      await app.get(DataSource).query(`UPDATE notas_credito SET estado = 'rechazada' WHERE id = $1`, [notaId]);

      const copia = await http.post(`/notas-credito/${notaId}/clonar`);
      expect([copia.status, (copia.body as { code: string }).code]).toEqual([409, 'NOTA_CREDITO_RECHAZADA_NO_SE_COPIA']);

      const otra = await http.post('/notas-credito').send({
        comprobanteId: ventaId,
        CodigoReferenciaSii: 'anula',
        motivo: 'Devolución',
        formaDevolucion: 'efectivo',
        fecha: new Date().toISOString(),
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '0' }],
      });
      expect(otra.status).toBe(201);
      const emitida = await http.post(`/notas-credito/${(otra.body as { id: string }).id}/emitir`);
      expect([emitida.status, (emitida.body as { code: string }).code]).toEqual([409, 'NOTA_CREDITO_EXCEDE_COMPROBANTE']);

      expect(await enCajon(cierreId)).toBe(20000);
      expect(await saldo(caja)).toBe(20000);
    });
  });

  describe('recargas: la clave del intento', () => {
    it('el reintento con la misma clave es la misma recarga: la plata entra una sola vez', async () => {
      const caja = await crearCuenta({ saldoInicial: 0 });
      const servicio = await http
        .post('/servicios-terceros')
        .send({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 });
      expect(servicio.status).toBe(201);
      const recarga = { recibido: 5000, cuentaId: caja, medioPago: 'efectivo', claveIdempotencia: 'intento-recarga' };

      const servicioId = (servicio.body as { id: string }).id;
      const primero = await http.post(`/servicios-terceros/${servicioId}/operaciones`).send(recarga);
      const reintento = await http.post(`/servicios-terceros/${servicioId}/operaciones`).send(recarga);

      expect(primero.status).toBe(201);
      expect(reintento.status).toBe(201);
      expect((reintento.body as { id: string }).id).toBe((primero.body as { id: string }).id);
      expect(((await http.get(`/cuentas/${caja}`)).body as { saldo: number }).saldo).toBe(5000);
    });
  });
});
