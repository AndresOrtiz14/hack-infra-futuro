/**
 * Prueba 12 del informe de concurrencia (sección 6): EMITIR ES IDEMPOTENTE.
 *
 * Dos POST de emitir sobre el MISMO comprobante devuelven el MISMO correlativo
 * y dejan una sola fila. Antes del arreglo: la primera llamada escribía la
 * Boleta N° 100, la segunda (cuya copia en memoria todavía decía 'borrador')
 * releía el máximo, tomaba el 101 y PISABA la fila — el ticket impreso decía
 * 100 y el 100 dejaba de existir en la base. No hace falta una segunda
 * instancia: las dos peticiones se cruzan en los `await` del mismo proceso
 * Node, que es exactamente lo que arma este test con `Promise.all` contra
 * Postgres real.
 *
 * El arreglo (P5) vive en `TypeOrmComprobanteVentaRepository.emitirConCorrelativo`
 * (y sus gemelos de NC/ND): el documento se RELEE dentro del advisory lock, y
 * si ya tiene correlativo se devuelve tal cual, sin tomar otro número ni
 * reescribir la fila.
 *
 * Corre contra la app Nest real y Postgres real (ver `test/utils/app-de-pruebas.ts`),
 * estilo `test/ventas.e2e-spec.ts`.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from '../utils/app-de-pruebas';

// Igual que en `ventas.e2e-spec.ts`: sin estos overrides el sobre acumula 30
// minutos antes de enviarse y la primera consulta de veredicto se agenda ~10
// minutos en el futuro — el ciclo fiscal que congela la venta (precondición de
// las notas) no cerraría nunca dentro de un test.
process.env.FISCAL_CONSULTA_PRIMERA_MIN = '0';
process.env.FISCAL_VENTANA_BOLETAS_MIN = '0';

describe('Concurrencia D (prueba 12): emitir es idempotente', () => {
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
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  // -- Helpers de precondición, todo vía API real (mismos de ventas.e2e-spec) --

  async function crearClienteConsumidorFinal(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(respuesta.status).toBe(201);
    return respuesta.body.id;
  }

  async function crearBorradorConLinea(precioUnitario = 10000): Promise<string> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId: await crearClienteConsumidorFinal(),
      fecha: '2026-07-10T12:00:00.000Z',
      formaPago: 'contado',
    });
    expect(borrador.status).toBe(201);
    const linea = await http.post(`/ventas/${borrador.body.id}/lineas`).send({
      linea: { descripcion: 'Servicio genérico', cantidad: 1, precioUnitario, tasaIva: '19' },
    });
    expect(linea.status).toBe(201);
    return borrador.body.id;
  }

  async function solicitarCaf(tipoDte: number): Promise<void> {
    const respuesta = await http.post('/fiscal/cafs').send({ tipoDte, cantidad: 100 });
    expect(respuesta.status).toBe(201);
  }

  async function registrarCertificadoVigente(): Promise<void> {
    const respuesta = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(respuesta.status).toBe(201);
  }

  /** Empuja el DTE de la venta hasta 'aceptado' para que la venta quede congelada (precondición de NC/ND). */
  async function congelarVentaViaFiscal(ventaId: string): Promise<void> {
    const enviados = await http.post('/fiscal/procesos/enviar-sobres');
    expect(enviados.status).toBe(201);
    const veredictos = await http.post('/fiscal/procesos/consultar-veredictos');
    expect(veredictos.status).toBe(201);
    const venta = await http.get(`/ventas/${ventaId}`);
    expect(venta.body.estado).toBe('congelada');
  }

  async function ventaBoletaCongelada(): Promise<string> {
    await solicitarCaf(39);
    // Sin folios de nota de crédito la nota no se emite.
    await solicitarCaf(61);
    await registrarCertificadoVigente();
    const ventaId = await crearBorradorConLinea(50000);
    const emitida = await http.post(`/ventas/${ventaId}/emitir`);
    expect(emitida.status).toBe(201);
    await congelarVentaViaFiscal(ventaId);
    return ventaId;
  }

  /** Cuántas filas de la tabla tienen ese correlativo (tiene que ser exactamente una). */
  async function filasConCorrelativo(tabla: string, correlativo: number): Promise<number> {
    const filas: Array<{ cuenta: string }> = await app
      .get(DataSource)
      .query(`SELECT COUNT(*)::text AS cuenta FROM ${tabla} WHERE tenant_id = $1 AND correlativo = $2`, [
        entorno.tenantId,
        correlativo,
      ]);
    return Number(filas[0].cuenta);
  }

  it('dos POST de emitir EN PARALELO sobre la misma venta devuelven el mismo correlativo y dejan una sola fila', async () => {
    const ventaId = await crearBorradorConLinea();

    const [primera, segunda] = await Promise.all([
      http.post(`/ventas/${ventaId}/emitir`),
      http.post(`/ventas/${ventaId}/emitir`),
    ]);

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(primera.body.correlativo).toBe(1);
    // Antes: la que perdía la carrera tomaba el 2 y pisaba la fila — el ticket
    // impreso con el N° 1 quedaba sin ninguna fila que lo respalde.
    expect(segunda.body.correlativo).toBe(1);
    expect(await filasConCorrelativo('comprobantes_venta', 1)).toBe(1);

    // El evento de venta emitida salió UNA vez: el reintento no encola otro.
    const eventos: Array<{ cuenta: string }> = await app
      .get(DataSource)
      .query(
        `SELECT COUNT(*)::text AS cuenta FROM outbox_events WHERE aggregate_id = $1 AND event_name = 'comprobante.emitido'`,
        [ventaId],
      );
    expect(Number(eventos[0].cuenta)).toBe(1);

    // La numeración sigue sana: la venta siguiente toma el 2, sin huecos.
    const otraVenta = await crearBorradorConLinea();
    const siguiente = await http.post(`/ventas/${otraVenta}/emitir`);
    expect(siguiente.status).toBe(201);
    expect(siguiente.body.correlativo).toBe(2);
  });

  it('el reintento SECUENCIAL (el cajero aprieta de nuevo cuando vuelve el wifi) también devuelve el mismo número', async () => {
    const ventaId = await crearBorradorConLinea();

    const primera = await http.post(`/ventas/${ventaId}/emitir`);
    const segunda = await http.post(`/ventas/${ventaId}/emitir`);

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(segunda.body.correlativo).toBe(primera.body.correlativo);
    expect(await filasConCorrelativo('comprobantes_venta', primera.body.correlativo)).toBe(1);
  });

  it('dos POST de emitir sobre la misma NOTA DE CRÉDITO devuelven el mismo correlativo y el tope la cuenta una vez', async () => {
    const ventaId = await ventaBoletaCongelada(); // $59.500

    const nc = await http.post('/notas-credito').send({
      comprobanteId: ventaId,
      CodigoReferenciaSii: 'corrige_montos',
      motivo: 'Devolución parcial',
      fecha: '2026-07-10T12:00:00.000Z',
      // $35.700 con IVA: si la doble emisión la contara dos veces contra el
      // tope ($59.500), 2 × $35.700 = $71.400 ya lo excedería.
      lineas: [{ descripcion: 'Notebook', cantidad: 1, precioUnitario: 30000, tasaIva: '19' }],
    });
    expect(nc.status).toBe(201);

    const [primera, segunda] = await Promise.all([
      http.post(`/notas-credito/${nc.body.id}/emitir`),
      http.post(`/notas-credito/${nc.body.id}/emitir`),
    ]);

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(segunda.body.correlativo).toBe(primera.body.correlativo);
    expect(await filasConCorrelativo('notas_credito', primera.body.correlativo)).toBe(1);

    // Si la doble emisión hubiera sumado la NC dos veces contra el tope, esta
    // segunda NC (que completa el total EXACTO de la venta: $35.700 + $23.800
    // = $59.500) sería rechazada por exceso.
    const notaRestante = await http.post('/notas-credito').send({
      comprobanteId: ventaId,
      CodigoReferenciaSii: 'corrige_montos',
      motivo: 'Ajuste final por el resto',
      fecha: '2026-07-10T12:00:00.000Z',
      lineas: [{ descripcion: 'Ajuste', cantidad: 1, precioUnitario: 20000, tasaIva: '19' }],
    });
    expect(notaRestante.status).toBe(201);
    const emitidaRestante = await http.post(`/notas-credito/${notaRestante.body.id}/emitir`);
    expect(emitidaRestante.status).toBe(201);
  });

  it('dos POST de emitir sobre la misma NOTA DE DÉBITO devuelven el mismo correlativo y dejan una sola fila', async () => {
    const ventaId = await ventaBoletaCongelada();

    const nd = await http.post('/notas-debito').send({
      comprobanteId: ventaId,
      CodigoReferenciaSii: 'corrige_montos',
      motivo: 'Interés por mora',
      fecha: '2026-07-10T12:00:00.000Z',
      lineas: [{ descripcion: 'Interés', cantidad: 1, precioUnitario: 500, tasaIva: '19' }],
    });
    expect(nd.status).toBe(201);

    const [primera, segunda] = await Promise.all([
      http.post(`/notas-debito/${nd.body.id}/emitir`),
      http.post(`/notas-debito/${nd.body.id}/emitir`),
    ]);

    expect(primera.status).toBe(201);
    expect(segunda.status).toBe(201);
    expect(segunda.body.correlativo).toBe(primera.body.correlativo);
    expect(await filasConCorrelativo('notas_debito', primera.body.correlativo)).toBe(1);
  });
});
