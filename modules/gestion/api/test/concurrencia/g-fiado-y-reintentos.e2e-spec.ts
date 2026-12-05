/**
 * G · EL CUPO DE FIADO CON IDENTIDAD, Y EL REINTENTO QUE DICE LA VERDAD.
 *
 * Tres hallazgos de la revisión adversaria sobre `feat/regularizar-concurrencia`:
 *
 * 1. `verificar()` dejó de ser lectura y ESCRIBE una reserva, pero corría antes
 *    de la guarda de idempotencia de la emisión: el doble Cobrar sobre una
 *    venta fiada reservaba DOS veces. La segunda reserva no la consume nadie
 *    (el cargo ya consumió la primera) y estrangula el cupo del cliente por
 *    10 minutos; o, si la deuda quedó justa, el reintento rebotaba con "tope
 *    superado" pidiendo el número que ya salió impreso en el ticket.
 * 2. La reserva no tenía identidad: se consumía "la más vieja de ese monto".
 *    El cargo que llega tarde —su reserva ya venció y otra verificación la
 *    purgó— borraba la reserva VIVA de otra venta del mismo monto, y en una
 *    botillería los montos repetidos son la norma: vuelve la doble aprobación
 *    que la reserva vino a cerrar.
 * 3. El reintento con clave de un cobro ANULADO devolvía 200 con ese cobro,
 *    como si estuviera hecho.
 *
 * Se corre con base propia:
 *   DATABASE_URL_TEST=postgres://gestio:gestio_dev@localhost:5433/gestio_test_g \
 *     npx jest --config test/jest-e2e.config.js --runInBand test/concurrencia/g-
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
import { TENANT_ID_PRUEBA } from '../utils/variables-de-entorno';
import { ventaParaCobrar } from '../utils/venta-para-cobrar';

describe('G — el cupo de fiado con identidad y el reintento que dice la verdad', () => {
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
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const sql = (texto: string, params: unknown[] = []) => dataSource.query(texto, params);

  const registrarCliente = async (nombre = 'Vecino Del Barrio'): Promise<string> => {
    const respuesta = await http.post('/clientes').send({ nombre });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  };

  const deudaDe = async (clienteId: string) =>
    (await http.get(`/cuentas-corrientes/${clienteId}`)).body.saldoDeudor;

  /** Cliente con deuda inicial cargada y tope de fiado puesto por el negocio. */
  async function clienteConTope(deudaInicial: number, tope: number): Promise<string> {
    const clienteId = await registrarCliente();
    if (deudaInicial > 0) {
      const cargado = await http
        .post(`/cuentas-corrientes/${clienteId}/cargos`)
        .send({ clave: CLAVE_DE_ADMIN_E2E, monto: deudaInicial, claveIdempotencia: `cuaderno-${clienteId}` });
      expect(cargado.status).toBe(201);
    }
    await sql(`UPDATE clientes_clientes SET tope_fiado = $1 WHERE id = $2`, [tope, clienteId]);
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

  const reservasDe = async (clienteId: string) =>
    sql(
      `SELECT r.monto, r.comprobante_id, r.expira_en
         FROM tesoreria_reservas_fiado r
         JOIN tesoreria_cuentas_corrientes cc ON cc.id = r.cuenta_corriente_id
        WHERE cc.cliente_id = $1
        ORDER BY r.creada_en ASC`,
      [clienteId],
    );

  describe('el reintento de una emisión no consume cupo de nuevo', () => {
    it('emitir dos veces la misma venta fiada deja UNA reserva y devuelve el mismo número', async () => {
      const clienteId = await clienteConTope(0, 50000);
      const venta = await borradorACredito(clienteId, 20000);

      const primera = await http.post(`/ventas/${venta}/emitir`);
      expect(primera.status).toBe(201);
      // El segundo Cobrar del mostrador: la respuesta se perdió y el cajero
      // toca de nuevo. Tiene que devolver EL MISMO número que salió impreso.
      const reintento = await http.post(`/ventas/${venta}/emitir`);

      expect(reintento.status).toBe(201);
      expect(reintento.body.correlativo).toBe(primera.body.correlativo);
      // Y no queda ninguna reserva de más: el cargo consumió la única que hubo.
      expect(await reservasDe(clienteId)).toHaveLength(0);
      expect(await deudaDe(clienteId)).toBe(20000);
    });

    it('el reintento con la deuda ya justa en el tope no rebota con "tope superado"', async () => {
      // El caso feo: la venta llenó el cupo exacto. Antes, el reintento volvía
      // a verificar contra la deuda YA cargada y respondía que no cabía — un
      // rechazo sobre una boleta que sí se emitió.
      const clienteId = await clienteConTope(30000, 50000);
      const venta = await borradorACredito(clienteId, 20000);
      expect((await http.post(`/ventas/${venta}/emitir`)).status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(50000); // justo en el tope

      const reintento = await http.post(`/ventas/${venta}/emitir`);

      expect(reintento.status).toBe(201);
      expect(reintento.body.correlativo).toBeGreaterThan(0);
      expect(await deudaDe(clienteId)).toBe(50000); // no se cargó dos veces
    });
  });

  describe('la reserva es de SU venta (el cargo de los 11 minutos)', () => {
    it('la venta que se lleva la reserva ajena reabre la doble aprobación (la cadena completa)', async () => {
      // LA CADENA DEL HALLAZGO, entera: la venta B está aprobada y su cargo
      // sigue en vuelo (reserva viva). Entra la venta A, del MISMO monto —en
      // una botillería los montos repetidos son la norma— y su cargo aterriza.
      // Antes ese cargo borraba "la más vieja de ese monto", o sea la de B, y
      // dejaba viva la de A; cuando la de A vence y la purgan, B queda sin
      // respaldo y una tercera venta pasa el tope aunque no quepa.
      const clienteId = await clienteConTope(0, 50000);
      const [cuenta] = await sql(`SELECT id FROM tesoreria_cuentas_corrientes WHERE cliente_id = $1`, [clienteId]);
      const ventaB = '00000000-0000-4000-8000-0000000000bb';
      await sql(
        `INSERT INTO tesoreria_reservas_fiado
           (id, tenant_id, cuenta_corriente_id, comprobante_id, monto, creada_en, expira_en)
         VALUES (gen_random_uuid(), $1, $2, $3, 20000, now() - interval '1 minute', now() + interval '10 minutes')`,
        [TENANT_ID_PRUEBA, cuenta.id, ventaB],
      );

      const ventaA = await borradorACredito(clienteId, 20000);
      expect((await http.post(`/ventas/${ventaA}/emitir`)).status).toBe(201);
      expect(await deudaDe(clienteId)).toBe(20000);
      // Pasa el TTL de las reservas de la venta A (si quedó alguna viva, que
      // es justo lo que pasaba cuando se llevaba la de B).
      await sql(
        `UPDATE tesoreria_reservas_fiado SET expira_en = now() - interval '1 minute' WHERE comprobante_id = $1`,
        [ventaA],
      );

      // La tercera venta: deuda 20.000 + la reserva VIVA de B (20.000) + 20.000
      // se pasa del tope de 50.000. Antes pasaba, porque la reserva de B ya no
      // estaba: es la doble aprobación que la reserva vino a cerrar.
      const ventaC = await borradorACredito(clienteId, 20000);
      const tercera = await http.post(`/ventas/${ventaC}/emitir`);

      expect(tercera.status).toBe(409);
      expect(tercera.body.code).toBe('TOPE_DE_FIADO_SUPERADO');
      const reservas = await reservasDe(clienteId);
      expect(reservas.map((r: { comprobante_id: string }) => r.comprobante_id)).toEqual([ventaB]);
    });

    it('el cargo de una venta consume LA SUYA aunque haya otra del mismo monto más vieja', async () => {
      const clienteId = await clienteConTope(0, 90000);
      const [cuenta] = await sql(`SELECT id FROM tesoreria_cuentas_corrientes WHERE cliente_id = $1`, [clienteId]);
      const otraVenta = '00000000-0000-4000-8000-0000000000aa';
      // Una reserva más VIEJA, de otra venta, por el mismo monto que la que
      // viene: es la que el borrado por monto se llevaba puesta.
      await sql(
        `INSERT INTO tesoreria_reservas_fiado
           (id, tenant_id, cuenta_corriente_id, comprobante_id, monto, creada_en, expira_en)
         VALUES (gen_random_uuid(), $1, $2, $3, 15000, now() - interval '1 minute', now() + interval '10 minutes')`,
        [TENANT_ID_PRUEBA, cuenta.id, otraVenta],
      );

      const venta = await borradorACredito(clienteId, 15000);
      expect((await http.post(`/ventas/${venta}/emitir`)).status).toBe(201);

      const reservas = await reservasDe(clienteId);
      expect(reservas).toHaveLength(1);
      expect(reservas[0].comprobante_id).toBe(otraVenta); // la ajena sigue viva
    });

    it('dos ventas fiadas SIMULTÁNEAS siguen sin pasarse del tope juntas', async () => {
      // La garantía que ya existía no se rompe con la identidad nueva.
      const clienteId = await clienteConTope(45000, 50000);
      const ventaA = await borradorACredito(clienteId, 4000);
      const ventaB = await borradorACredito(clienteId, 4000);

      const [primera, segunda] = await Promise.all([
        http.post(`/ventas/${ventaA}/emitir`),
        http.post(`/ventas/${ventaB}/emitir`),
      ]);

      expect([primera.status, segunda.status].sort()).toEqual([201, 409]);
      expect([primera, segunda].find((r) => r.status === 409)!.body.code).toBe('TOPE_DE_FIADO_SUPERADO');
      expect(await deudaDe(clienteId)).toBe(49000);
    });
  });

  describe('el reintento de un cobro anulado', () => {
    it('responde que está anulado en vez de 200 como si estuviera hecho', async () => {
      const clienteId = await registrarCliente();
      const cuenta = await http.post('/cuentas').send({ nombre: 'Caja mostrador', tipo: 'caja', saldoInicial: 0 });
      expect(cuenta.status).toBe(201);
      const ventaId = await ventaParaCobrar(dataSource, clienteId, '00000000-0000-4000-8000-000000000060');
      const cobrar = () =>
        http.post('/cobros').send({
          claveIdempotencia: 'cobro-mostrador-1',
          clienteId,
          fecha: new Date().toISOString(),
          medioPago: 'efectivo',
          cuentaDestinoId: cuenta.body.id,
          imputaciones: [{ ventaId, monto: 9000, saldoPendiente: 9000 }],
        });

      const primero = await cobrar();
      expect(primero.status).toBe(201);
      expect(primero.body.estado).toBe('pagado');
      // El supervisor lo anula desde otra pantalla, entre el intento y su
      // reintento (la respuesta del primero nunca llegó al mostrador).
      expect((await http.patch(`/cobros/${primero.body.id}/anular`).send({ clave: CLAVE_DE_ADMIN_E2E })).status).toBe(200);

      const reintento = await cobrar();

      // ANTES: 201 con {id, total} — el cajero daba por hecho un cobro que en
      // el sistema estaba anulado y con la plata revertida.
      expect(reintento.status).toBe(409);
      expect(reintento.body.code).toBe('COBRO_ANULADO');
      expect(reintento.body.message).toMatch(/se anuló desde otra pantalla/);
      // Y no nació un segundo cobro a escondidas.
      const cobros = await sql(`SELECT count(*)::int AS filas FROM tesoreria_cobros WHERE cliente_id = $1`, [
        clienteId,
      ]);
      expect(cobros[0].filas).toBe(1);
    });
  });
});
