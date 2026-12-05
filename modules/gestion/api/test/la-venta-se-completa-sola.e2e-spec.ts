/**
 * LA VENTA SE COMPLETA SOLA (PRD del cobro integrado, §13.4: M1-RF1 del lado
 * del servidor, M3-RF1 y la cuenta de M3-RF2).
 *
 * Con la máquina integrada, el orden de la venta es borrador, máquina, boleta,
 * cobro. El front crea el borrador y manda el cobro a la máquina; cuando la
 * máquina aprueba, el SERVIDOR emite la boleta y registra el cobro en la cuenta
 * de la máquina. Así cerrar el navegador a mitad del cobro no deja una venta
 * sin boleta ni un cobro sin venta.
 *
 * Y lo primero, antes que todo lo nuevo (NF-2): sin máquina, el punto de venta
 * cobra exactamente como hoy. Don Claudio, el único cliente real, no tiene
 * máquina conectada.
 */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Response } from 'supertest';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import { MaquinaResuelta, ResolverMaquinaPort } from '@modules/pagos/application/ports/resolver-maquina.port';
import { ResolverMaquinaDesdeLaConexionAdapter } from '@modules/pagos/infrastructure/adapters/resolver-maquina-desde-la-conexion.adapter';
import { CredencialVigente } from '@modules/pagos/application/conexiones/credencial-vigente';
import { TerminalPosRepository } from '@modules/pagos/domain/repositories/terminal-pos.repository';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

/** Lo que ve la pantalla de espera del punto de venta al consultar el cobro (§13.3). */
interface LecturaDelCobro {
  id: string;
  estado: string;
  tarjeta: { marca: string | null; ultimos4: string | null; tipo: string | null } | null;
  autorizacion: string | null;
  venta: { id: string; estado: string; tipoDocumento: string; folio: number | null } | null;
  motivoSinVenta: string | null;
}

/**
 * La máquina con la cuenta que le pondrá P3 al conectarla.
 *
 * Hoy el adaptador de verdad devuelve `cuentaId: null` (la terminal todavía no
 * tiene cuenta), así que sin esto no habría forma de probar por HTTP que el
 * cobro entra a la cuenta de LA MÁQUINA. Se decora el adaptador real: todo lo
 * demás (la terminal, su credencial, su estado) sale de la base como siempre.
 */
class ResolverConCuentaDeLaMaquina implements ResolverMaquinaPort {
  static readonly cuentas = new Map<string, string>();

  constructor(private readonly real: ResolverMaquinaPort) {}

  async resolver(terminalId: string): Promise<MaquinaResuelta | null> {
    const maquina = await this.real.resolver(terminalId);
    if (maquina === null) {
      return null;
    }
    return { ...maquina, cuentaId: ResolverConCuentaDeLaMaquina.cuentas.get(terminalId) ?? maquina.cuentaId };
  }
}

/** El cuerpo de una respuesta, con la forma que se espera de él. */
const cuerpo = <T>(respuesta: Response): T => respuesta.body as T;

describe('La venta se completa sola cuando la máquina aprueba — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  const sql = <T = Record<string, unknown>>(texto: string, params: unknown[] = []): Promise<T[]> =>
    app.get(DataSource).query(texto, params);

  beforeAll(async () => {
    entorno = await crearAppDePruebas(TENANT_ID_PRUEBA, (constructor) =>
      // Desde que la credencial vive en la conexión (M2), la máquina se resuelve
      // con las dos cosas: el repositorio y la credencial vigente.
      constructor.overrideProvider(ResolverMaquinaPort).useFactory({
        factory: (terminales: TerminalPosRepository, credenciales: CredencialVigente) =>
          new ResolverConCuentaDeLaMaquina(new ResolverMaquinaDesdeLaConexionAdapter(terminales, credenciales)),
        inject: [TerminalPosRepository, CredencialVigente],
      }),
    );
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    ResolverConCuentaDeLaMaquina.cuentas.clear();
    // El negocio emite: sin esto fiscal no timbra nada y no habría folio que
    // mirar para saber si se gastó.
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // ---------------------------------------------------------------------
  // Precondiciones, todas por la API como las arma el negocio.
  // ---------------------------------------------------------------------

  /** Una cuenta de dinero del negocio, como la crea el dueño desde Caja. */
  async function crearCuenta(nombre: string, tipo = 'billetera_digital'): Promise<string> {
    const respuesta = await http.post('/cuentas').send({ nombre, tipo });
    expect(respuesta.status).toBe(201);
    return cuerpo<{ id: string }>(respuesta).id;
  }

  /** El local con sus cuentas de C1: la caja para el efectivo y la de tarjeta para débito y crédito. */
  async function localConCuentas(): Promise<{ caja: string; tarjeta: string }> {
    const caja = await crearCuenta('Caja', 'caja');
    const tarjeta = await crearCuenta('Tarjetas por cobrar');
    const configurado = await http.put('/cuentas/destino-por-medio').send({
      destinos: [
        { medio: 'efectivo', cuentaId: caja },
        { medio: 'debito', cuentaId: tarjeta },
        { medio: 'credito', cuentaId: tarjeta },
      ],
    });
    expect(configurado.status).toBe(200);
    return { caja, tarjeta };
  }

  async function consumidorFinal(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Consumidor Final' });
    expect(respuesta.status).toBe(201);
    return cuerpo<{ id: string }>(respuesta).id;
  }

  /** Folios de boleta cargados: sin CAF la boleta no toma folio y no habría nada que contar. */
  async function foliosDeBoleta(cantidad = 50): Promise<void> {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad })).status).toBe(201);
  }

  async function foliosDisponiblesDeBoleta(): Promise<number> {
    const folios = await http.get('/fiscal/folios');
    expect(folios.status).toBe(200);
    return cuerpo<Array<{ tipoDte: number; foliosDisponibles: number }>>(folios).find((f) => f.tipoDte === 39)
      ?.foliosDisponibles ?? 0;
  }

  /** El borrador que arma el punto de venta, con su clave de intento. */
  async function borradorDelPuntoDeVenta(
    clienteId: string,
    total: number,
    opciones: { tipoDocumento?: string; clave?: string } = {},
  ): Promise<string> {
    const respuesta = await http.post('/ventas').send({
      tipoDocumento: opciones.tipoDocumento ?? 'boleta',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      lineas: [{ descripcion: 'Pisco sour', cantidad: 1, precioUnitarioBruto: total, tasaIva: '19' }],
      claveIdempotencia: opciones.clave ?? `pos-${randomUUID()}`,
    });
    expect(respuesta.status).toBe(201);
    return cuerpo<{ id: string }>(respuesta).id;
  }

  async function saldoDe(cuentaId: string): Promise<number> {
    const cuenta = await http.get(`/cuentas/${cuentaId}`);
    expect(cuenta.status).toBe(200);
    return cuerpo<{ saldo: number }>(cuenta).saldo;
  }

  async function cobrosDeLaVenta(ventaId: string) {
    return sql<{
      id: string;
      medio_pago: string;
      cuenta_destino_id: string;
      clave_idempotencia: string | null;
      intento_pos_id: string | null;
      autorizacion: string | null;
      marca: string | null;
      ultimos4: string | null;
    }>(
      `SELECT c.id, c.medio_pago, c.cuenta_destino_id, c.clave_idempotencia,
              c.intento_pos_id, c.autorizacion, c.marca, c.ultimos4
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
        WHERE i.venta_id = $1`,
      [ventaId],
    );
  }

  // ---------------------------------------------------------------------
  // NF-2: sin máquina, exactamente como hoy.
  // ---------------------------------------------------------------------

  describe('NF-2 · sin máquina configurada, el punto de venta cobra como hoy', () => {
    /**
     * El recorrido del punto de venta de hoy, llamada por llamada: borrador con
     * la clave del intento, emitir, y el cobro con la misma clave y sufijo, sin
     * cuenta (la resuelve el local). Es lo que hace don Claudio con cada venta
     * con tarjeta que digita a mano en su máquina.
     */
    it('borrador, emitir y registrar el cobro desde el front: una boleta, un folio y un cobro en la cuenta del medio', async () => {
      const { tarjeta } = await localConCuentas();
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const clave = `pos-${randomUUID()}`;

      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12990, { clave });
      const emitida = await http.post(`/ventas/${ventaId}/emitir`);
      expect(emitida.status).toBe(201);
      const cobro = await http.post('/cobros').send({
        claveIdempotencia: `${clave}:cobro`,
        clienteId,
        fecha: new Date().toISOString(),
        medioPago: 'debito',
        imputaciones: [{ ventaId, monto: 12990, saldoPendiente: 12990 }],
      });
      expect(cobro.status).toBe(201);

      const venta = await http.get(`/ventas/${ventaId}`);
      expect(venta.body).toEqual(
        expect.objectContaining({
          estado: 'emitida',
          correlativo: cuerpo<{ correlativo: number }>(emitida).correlativo,
          medioPago: 'debito',
        }),
      );
      expect(await foliosDisponiblesDeBoleta()).toBe(49);
      const cobros = await cobrosDeLaVenta(ventaId);
      expect(cobros).toEqual([
        expect.objectContaining({
          id: cuerpo<{ id: string }>(cobro).id,
          medio_pago: 'debito',
          cuenta_destino_id: tarjeta,
          clave_idempotencia: `${clave}:cobro`,
          // Un cobro digitado a mano no pasó por ninguna máquina.
          intento_pos_id: null,
        }),
      ]);
      expect(await saldoDe(tarjeta)).toBe(12990);
      // Y nada del cobro integrado se movió: ni intentos ni cobros de la máquina.
      expect(await sql(`SELECT id FROM pagos_intentos_pos`)).toEqual([]);
      expect(await sql(`SELECT id FROM tesoreria_cobros WHERE clave_idempotencia LIKE 'pagopos:%'`)).toEqual([]);
    });

    it('el doble toque de Cobrar sigue dejando una boleta y un cobro', async () => {
      const { tarjeta } = await localConCuentas();
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const clave = `pos-${randomUUID()}`;

      for (let toque = 0; toque < 2; toque += 1) {
        const ventaId = await borradorDelPuntoDeVenta(clienteId, 8000, { clave });
        expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
        const cobro = await http.post('/cobros').send({
          claveIdempotencia: `${clave}:cobro`,
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'debito',
          imputaciones: [{ ventaId, monto: 8000, saldoPendiente: 8000 }],
        });
        expect(cobro.status).toBe(201);
      }

      expect(await sql(`SELECT id FROM comprobantes_venta`)).toHaveLength(1);
      expect(await sql(`SELECT id FROM tesoreria_cobros`)).toHaveLength(1);
      expect(await foliosDisponiblesDeBoleta()).toBe(49);
      expect(await saldoDe(tarjeta)).toBe(8000);
    });
  });

  // ---------------------------------------------------------------------
  // Con la máquina: borrador, máquina, boleta, cobro.
  // ---------------------------------------------------------------------

  describe('con la máquina simulada', () => {
    /**
     * La cuenta simulada del negocio (M2): la máquina cuelga de una conexión,
     * no del proveedor suelto, así que primero se hace el viaje del botón.
     */
    async function conexionSimulada(): Promise<string> {
      const buscar = async () =>
        ((await http.get('/pagos-pos/conexiones')).body as Array<{ id: string; proveedor: string }>).find(
          (conexion) => conexion.proveedor === 'simulado',
        );
      const existente = await buscar();
      if (existente !== undefined) {
        return existente.id;
      }
      const ida = await http.post('/pagos-pos/conexiones/simulado/autorizar').set('Origin', 'http://localhost:5173');
      expect(ida.status).toBe(200);
      const { search } = new URL((ida.body as { url: string }).url);
      expect((await http.get(`/pagos-pos/conexiones/simulado/vuelta${search}`)).status).toBe(303);
      const conectada = await buscar();
      expect(conectada).toBeDefined();
      return conectada!.id;
    }

    /**
     * La máquina del proveedor simulado: aprueba a la primera consulta y rechaza
     * los montos terminados en 13. Desde M2, conectarla le crea su propia cuenta
     * por cobrar en el local, y ahí es donde entra lo que cobra.
     */
    async function maquinaSimulada(): Promise<{ id: string; cuentaId: string }> {
      const respuesta = await http.post('/pagos-pos/terminales').send({
        conexionId: await conexionSimulada(),
        serial: 'SIM-0001',
        nombre: 'Caja 1',
        sucursalId: SUCURSAL_ID_PRUEBA,
      });
      expect(respuesta.status).toBe(201);
      const { id } = cuerpo<{ id: string }>(respuesta);
      // El alta contesta solo el id: la cuenta que le creó se lee del listado.
      const listado = await http.get('/pagos-pos/terminales');
      const maquina = (listado.body as Array<{ id: string; cuentaId: string | null }>).find((m) => m.id === id);
      expect(maquina?.cuentaId).toEqual(expect.any(String));
      return { id, cuentaId: maquina!.cuentaId! };
    }

    /** El toque en "Tarjeta": manda la venta en borrador a la máquina. El monto lo pone el servidor. */
    async function cobrarConLaMaquina(ventaId: string, terminalId: string): Promise<string> {
      const id = randomUUID();
      const respuesta = await http.post('/pagos-pos/cobros').send({ id, ventaId, terminalId });
      expect([respuesta.status, JSON.stringify(respuesta.body)]).toEqual([201, expect.any(String)]);
      return id;
    }

    /** La pantalla de espera: consulta hasta que la máquina dice algo final. */
    async function esperarLaMaquina(intentoId: string): Promise<LecturaDelCobro> {
      for (let vuelta = 0; vuelta < 10; vuelta += 1) {
        const respuesta = await http.get(`/pagos-pos/cobros/${intentoId}`);
        expect(respuesta.status).toBe(200);
        const lectura = cuerpo<LecturaDelCobro>(respuesta);
        if (['aprobado', 'rechazado', 'cancelado'].includes(lectura.estado)) {
          return lectura;
        }
      }
      throw new Error(`El intento ${intentoId} no terminó`);
    }

    /** El aviso `pago-pos.aprobado` tal como quedó guardado en el buzón. */
    async function avisoDeAprobado(intentoId: string): Promise<DomainEvent> {
      const filas = await sql<{ payload: DomainEvent }>(
        `SELECT payload FROM outbox_events WHERE aggregate_id = $1 AND event_name = 'pago-pos.aprobado'`,
        [intentoId],
      );
      expect(filas).toHaveLength(1);
      return filas[0].payload;
    }

    async function ventaEnBase(ventaId: string) {
      const [venta] = await sql<{ estado: string; correlativo: number | null }>(
        `SELECT estado, correlativo FROM comprobantes_venta WHERE id = $1`,
        [ventaId],
      );
      return venta;
    }

    /** Redespacha todo lo que quedó en el buzón, como el poller en producción. */
    async function correrElBuzon(): Promise<void> {
      process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG = '0';
      try {
        await app.get(ProcesarOutboxPendienteUseCase).execute(200);
      } finally {
        delete process.env.OUTBOX_MARGEN_CAMINO_RAPIDO_SEG;
      }
    }

    it('M1-CA1: la máquina aprueba y la venta se completa sola, con la boleta emitida y el cobro en la caja', async () => {
      const { tarjeta } = await localConCuentas();
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const { id: terminalId, cuentaId: cuentaDeLaMaquina } = await maquinaSimulada();
      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12990);

      const intentoId = await cobrarConLaMaquina(ventaId, terminalId);
      const lectura = await esperarLaMaquina(intentoId);

      // Lo que ve el punto de venta: aprobado, la venta ya emitida y con folio.
      expect(lectura).toMatchObject({
        estado: 'aprobado',
        tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
        venta: { id: ventaId, estado: 'emitida', tipoDocumento: 'boleta', folio: expect.any(Number) as number },
        motivoSinVenta: null,
      });
      expect(lectura.autorizacion).toContain('SIM-');
      // El front no emitió ni registró nada: lo hizo el servidor al aprobarse.
      expect(await ventaEnBase(ventaId)).toEqual({ estado: 'emitida', correlativo: 1 });
      expect(await foliosDisponiblesDeBoleta()).toBe(49);
      const cobros = await cobrosDeLaVenta(ventaId);
      expect(cobros).toEqual([
        expect.objectContaining({
          // El medio REAL: el que informó la máquina, no el que marcó el cajero.
          medio_pago: 'debito',
          // La cuenta de la máquina, no la del medio del local: desde M2 cada
          // máquina estrena la suya al conectarse, y ahí es donde entra.
          cuenta_destino_id: cuentaDeLaMaquina,
          clave_idempotencia: `pagopos:${intentoId}`,
          intento_pos_id: intentoId,
          marca: 'Visa',
          ultimos4: '4242',
        }),
      ]);
      expect(cobros[0].autorizacion).toContain('SIM-');
      expect(await saldoDe(cuentaDeLaMaquina)).toBe(12990);
      expect(await saldoDe(tarjeta)).toBe(0);
    });

    it('M3-RF2: con la máquina conectada a su cuenta, la plata entra a esa cuenta y no a la del medio', async () => {
      const { tarjeta } = await localConCuentas();
      const cuentaDeLaMaquina = await crearCuenta('Mercado Pago por cobrar');
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const { id: terminalId } = await maquinaSimulada();
      ResolverConCuentaDeLaMaquina.cuentas.set(terminalId, cuentaDeLaMaquina);
      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12990);

      const intentoId = await cobrarConLaMaquina(ventaId, terminalId);
      expect((await esperarLaMaquina(intentoId)).estado).toBe('aprobado');

      expect(await cobrosDeLaVenta(ventaId)).toEqual([
        expect.objectContaining({ cuenta_destino_id: cuentaDeLaMaquina, intento_pos_id: intentoId }),
      ]);
      expect(await saldoDe(cuentaDeLaMaquina)).toBe(12990);
      expect(await saldoDe(tarjeta)).toBe(0);
    });

    it('M3-CA2: el mismo aprobado entregado dos veces, y hasta a la vez, deja una boleta y un cobro', async () => {
      await localConCuentas();
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const { id: terminalId, cuentaId: cuentaDeLaMaquina } = await maquinaSimulada();
      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12990);
      const intentoId = await cobrarConLaMaquina(ventaId, terminalId);
      expect((await esperarLaMaquina(intentoId)).estado).toBe('aprobado');
      const aviso = await avisoDeAprobado(intentoId);

      // Dos entregas a la vez, como el camino rápido y el buzón cruzándose.
      const bus = app.get(DomainEventBus);
      await TenantContext.run(TENANT_ID_PRUEBA, () =>
        Promise.all([bus.publishStrict(aviso), bus.publishStrict(aviso)]),
      );
      // Y el buzón redespachando todo lo que quedó guardado.
      await correrElBuzon();

      expect(await ventaEnBase(ventaId)).toEqual({ estado: 'emitida', correlativo: 1 });
      expect(await foliosDisponiblesDeBoleta()).toBe(49);
      expect(await cobrosDeLaVenta(ventaId)).toHaveLength(1);
      expect(await saldoDe(cuentaDeLaMaquina)).toBe(12990);
    });

    it('M1-CA2: la máquina rechaza y la venta sigue en borrador, sin boleta, sin folio gastado y sin cobro', async () => {
      await localConCuentas();
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const { id: terminalId } = await maquinaSimulada();
      // El simulador rechaza los montos terminados en 13.
      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12913);

      const intentoId = await cobrarConLaMaquina(ventaId, terminalId);

      expect((await esperarLaMaquina(intentoId)).estado).toBe('rechazado');
      expect(await ventaEnBase(ventaId)).toEqual({ estado: 'borrador', correlativo: null });
      expect(await foliosDisponiblesDeBoleta()).toBe(50);
      expect((await http.get(`/dte/por-origen/${ventaId}`)).status).toBe(404);
      expect(await cobrosDeLaVenta(ventaId)).toEqual([]);
    });

    it('la emisión falla: la venta queda en borrador, sin cobro, y el intento va a la bandeja con el motivo y su aviso', async () => {
      await localConCuentas();
      const clienteId = await consumidorFinal();
      await foliosDeBoleta();
      const { id: terminalId } = await maquinaSimulada();
      // Una factura para el consumidor final: ventas no la deja emitir sin RUT.
      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12990, { tipoDocumento: 'factura' });

      const intentoId = await cobrarConLaMaquina(ventaId, terminalId);

      const lectura = await esperarLaMaquina(intentoId);
      expect(lectura.estado).toBe('aprobado');
      expect(lectura.motivoSinVenta).toContain('Para facturar hace falta un cliente con RUT');
      expect(await ventaEnBase(ventaId)).toEqual({ estado: 'borrador', correlativo: null });
      expect(await cobrosDeLaVenta(ventaId)).toEqual([]);
      expect(await foliosDisponiblesDeBoleta()).toBe(50);
      // La plata aprobada no se pierde: queda en la bandeja y el dueño se entera.
      const bandeja = await http.get('/pagos-pos/cobros/sin-venta');
      expect(bandeja.status).toBe(200);
      expect(cuerpo<LecturaDelCobro[]>(bandeja)).toMatchObject([{ id: intentoId, estado: 'aprobado' }]);
      const avisos = await sql<{ mensaje: string }>(
        `SELECT mensaje FROM notificaciones_notificaciones WHERE tipo = 'cobro_sin_venta'`,
      );
      expect(avisos).toHaveLength(1);
      expect(avisos[0].mensaje).toContain('Para facturar hace falta un cliente con RUT');

      // Y el buzón redespachando no vuelve a avisar ni cambia nada.
      await correrElBuzon();
      expect(await sql(`SELECT id FROM notificaciones_notificaciones WHERE tipo = 'cobro_sin_venta'`)).toHaveLength(1);
      expect(await ventaEnBase(ventaId)).toEqual({ estado: 'borrador', correlativo: null });
    });

    /**
     * SIN FOLIOS LA VENTA IGUAL SE COMPLETA, como hoy sin máquina: la boleta se
     * emite con su correlativo y el cobro entra a la caja; lo que espera es el
     * documento tributario, que el buzón timbra apenas llegan los folios. Frenar
     * la venta acá sería peor: la plata ya se cobró en la máquina.
     */
    it('sin folios, la boleta se emite igual y el cobro entra: el DTE espera a que lleguen', async () => {
      await localConCuentas();
      const clienteId = await consumidorFinal();
      const { id: terminalId, cuentaId: cuentaDeLaMaquina } = await maquinaSimulada();
      const ventaId = await borradorDelPuntoDeVenta(clienteId, 12990);

      const intentoId = await cobrarConLaMaquina(ventaId, terminalId);
      const lectura = await esperarLaMaquina(intentoId);

      expect(lectura).toMatchObject({ estado: 'aprobado', venta: { estado: 'emitida', folio: null } });
      expect(await saldoDe(cuentaDeLaMaquina)).toBe(12990);
      expect((await http.get(`/dte/por-origen/${ventaId}`)).status).toBe(404);

      // Llegan los folios y el buzón termina el trabajo pendiente.
      await foliosDeBoleta();
      await correrElBuzon();

      expect((await http.get(`/dte/por-origen/${ventaId}`)).status).toBe(200);
      expect(await cobrosDeLaVenta(ventaId)).toHaveLength(1);
      expect(await saldoDe(cuentaDeLaMaquina)).toBe(12990);
    });
  });
});
