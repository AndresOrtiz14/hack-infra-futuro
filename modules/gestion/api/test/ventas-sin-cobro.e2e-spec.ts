/**
 * LAS VENTAS AL CONTADO EMITIDAS SIN COBRO LAS SABE EL SERVIDOR (28-11-2026).
 *
 * Vender y cobrar son dos pedidos. Si el segundo se pierde, la boleta queda
 * emitida y la plata fuera de la caja, y hasta hoy eso vivía solo en el
 * navegador que vendió: "Ya estaba cobrada" lo borraba sin rastro y la deuda
 * quedaba escondida en Consumidor final. Acá se recorre la bandeja entera por
 * HTTP, contra Postgres real: qué aparece, cómo se cobra y cómo se deja
 * constancia de que se anula.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

interface VentaDeLaBandeja {
  ventaId: string;
  tipoDocumento: string;
  total: number;
  cobrado: number;
  pendiente: number;
  vendedor: string | null;
  delTurnoAbierto: boolean;
  seAnula: { por: string | null; motivo: string } | null;
}
interface Bandeja {
  ventas: VentaDeLaBandeja[];
  cantidad: number;
  pendiente: number;
}

describe('Ventas sin cobro — E2E HTTP', () => {
  let app: INestApplication;
  let http: ClienteDePruebas;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
  });

  beforeEach(async () => {
    // Sin configuración sembrada: el negocio no emite con el SII, así que el
    // comprobante interno se vende sin pedir clave y su nota de crédito sale
    // sin esperar al SII. Lo que se prueba acá es la plata.
    await limpiarTablas(app);
    await conClaveDeAdminE2E(app);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** La caja del local, con el efectivo yendo a ella, y su turno abierto. */
  async function cajaAbierta(): Promise<{ caja: string; turno: string }> {
    const cuenta = await http.post('/cuentas').send({ nombre: 'Caja', tipo: 'caja', saldoInicial: 0 });
    expect(cuenta.status).toBe(201);
    const caja = (cuenta.body as { id: string }).id;
    const destinos = await http.put('/cuentas/destino-por-medio').send({ destinos: [{ medio: 'efectivo', cuentaId: caja }] });
    expect(destinos.status).toBe(200);
    const abierta = await http.post('/cierre-caja').send({ cuentaId: caja, fecha: new Date(Date.now() - 1000).toISOString() });
    expect(abierta.status).toBe(201);
    return { caja, turno: (abierta.body as { id: string }).id };
  }

  async function consumidor(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Consumidor final' });
    expect(respuesta.status).toBe(201);
    return (respuesta.body as { id: string }).id;
  }

  /** Una venta emitida, sin cobrar: lo que queda cuando el cobro del mostrador se pierde. */
  async function emitida(clienteId: string, total: number, extra: Record<string, unknown> = {}): Promise<string> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'ticket',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: total, tasaIva: '0' }],
      ...extra,
    });
    expect(borrador.status).toBe(201);
    const ventaId = (borrador.body as { id: string }).id;
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    return ventaId;
  }

  async function cobrar(clienteId: string, ventaId: string, monto: number): Promise<void> {
    const cobro = await http.post('/cobros').send({
      clienteId,
      fecha: new Date().toISOString(),
      medioPago: 'efectivo',
      imputaciones: [{ ventaId, monto, saldoPendiente: monto }],
    });
    expect(cobro.status).toBe(201);
  }

  async function bandeja(): Promise<Bandeja> {
    const respuesta = await http.get('/ventas-sin-cobro');
    expect(respuesta.status).toBe(200);
    return respuesta.body as Bandeja;
  }

  async function enCajon(turno: string): Promise<number> {
    const arqueo = await http.get(`/cierre-caja/${turno}/arqueo`);
    expect(arqueo.status).toBe(200);
    return (arqueo.body as { enCajon: number }).enCajon;
  }

  async function bitacora(que: string): Promise<Array<{ objetoId: string | null; detalle: string }>> {
    const filas: Array<{ objeto_id: string | null; detalle: string }> = await app
      .get(DataSource)
      .query(`SELECT objeto_id, detalle FROM identidad_auditoria WHERE que = $1 ORDER BY occurred_on`, [que]);
    return filas.map((f) => ({ objetoId: f.objeto_id, detalle: f.detalle }));
  }

  it('la venta al contado emitida sin cobro aparece, con lo que falta y quién la vendió; la cobrada y el fiado no', async () => {
    await cajaAbierta();
    const cliente = await consumidor();
    const sinCobro = await emitida(cliente, 3290);
    const cobrada = await emitida(cliente, 1500);
    await cobrar(cliente, cobrada, 1500);
    const aMedias = await emitida(cliente, 5000);
    await cobrar(cliente, aMedias, 2000);
    await emitida(cliente, 9990, { formaPago: 'credito' });

    const { ventas, cantidad, pendiente } = await bandeja();

    expect(ventas.map((v) => v.ventaId).sort()).toEqual([sinCobro, aMedias].sort());
    expect(ventas.find((v) => v.ventaId === sinCobro)).toMatchObject({
      total: 3290,
      cobrado: 0,
      pendiente: 3290,
      vendedor: 'Usuario de pruebas',
      delTurnoAbierto: true,
      seAnula: null,
    });
    expect(ventas.find((v) => v.ventaId === aMedias)).toMatchObject({ total: 5000, cobrado: 2000, pendiente: 3000 });
    expect([cantidad, pendiente]).toEqual([2, 6290]);
  });

  it('cobrarla desde la bandeja mete la plata a la caja del turno, la saca de la bandeja y queda en la bitácora', async () => {
    const { turno } = await cajaAbierta();
    const cliente = await consumidor();
    const ventaId = await emitida(cliente, 3290);
    expect(await enCajon(turno)).toBe(0);

    const cobro = await http.post(`/ventas-sin-cobro/${ventaId}/cobro`).send({ medioPago: 'efectivo', claveIdempotencia: 'k-1' });
    expect([cobro.status, cobro.body]).toEqual([201, expect.objectContaining({ total: 3290, ventaId, medioPago: 'efectivo' })]);

    expect((await bandeja()).ventas).toEqual([]);
    expect(await enCajon(turno)).toBe(3290);
    expect(await bitacora('venta-sin-cobro.cobrada')).toEqual([
      { objetoId: ventaId, detalle: 'Cobró $3.290 en efectivo de una venta que había quedado sin cobro' },
    ]);

    // La respuesta se perdió y la pantalla reintenta con la misma clave: el mismo cobro, sin plata de más.
    const otraVez = await http.post(`/ventas-sin-cobro/${ventaId}/cobro`).send({ medioPago: 'efectivo', claveIdempotencia: 'k-1' });
    expect([otraVez.status, (otraVez.body as { id: string }).id]).toEqual([201, (cobro.body as { id: string }).id]);
    expect(await enCajon(turno)).toBe(3290);
    expect(await bitacora('venta-sin-cobro.cobrada')).toHaveLength(1);

    // Con otra clave ya no hay nada que cobrar.
    const de = await http.post(`/ventas-sin-cobro/${ventaId}/cobro`).send({ medioPago: 'efectivo', claveIdempotencia: 'k-2' });
    expect([de.status, (de.body as { code: string }).code]).toEqual([404, 'VENTA_SIN_COBRO_NO_ENCONTRADA']);
  });

  it('dejarla para anular pide la clave de un administrador y deja constancia; ya no cuenta como plata esperada', async () => {
    await cajaAbierta();
    const cliente = await consumidor();
    const ventaId = await emitida(cliente, 3290);

    const sinClave = await http.post(`/ventas-sin-cobro/${ventaId}/anulacion`).send({ motivo: 'Salió dos veces' });
    expect([sinClave.status, (sinClave.body as { code: string }).code]).toEqual([409, 'CLAVE_INCORRECTA']);
    const claveMala = await http
      .post(`/ventas-sin-cobro/${ventaId}/anulacion`)
      .send({ clave: 'no-es', motivo: 'Salió dos veces' });
    expect(claveMala.status).toBe(409);
    expect((await bandeja()).ventas[0].seAnula).toBeNull();
    expect(await bitacora('venta-sin-cobro.se-anula')).toEqual([]);

    const conClave = await http
      .post(`/ventas-sin-cobro/${ventaId}/anulacion`)
      .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Salió dos veces' });
    expect([conClave.status, conClave.body]).toEqual([200, { ventaId, pendiente: 3290, motivo: 'Salió dos veces' }]);

    const despues = await bandeja();
    expect(despues.ventas).toHaveLength(1);
    expect(despues.ventas[0].seAnula).toMatchObject({ por: 'Usuario de pruebas', motivo: 'Salió dos veces' });
    expect([despues.cantidad, despues.pendiente]).toEqual([0, 0]);
    expect(await bitacora('venta-sin-cobro.se-anula')).toEqual([
      {
        objetoId: ventaId,
        detalle: 'Dejó para anular con nota de crédito una venta de $3.290 que no se cobró: Salió dos veces (clave de administrador)',
      },
    ]);
  });

  it('con la nota de crédito emitida, la venta sale de la bandeja', async () => {
    await cajaAbierta();
    const cliente = await consumidor();
    const ventaId = await emitida(cliente, 3290);

    const nota = await http.post('/notas-credito').send({
      comprobanteId: ventaId,
      CodigoReferenciaSii: 'anula',
      motivo: 'No se cobró',
      formaDevolucion: 'a_favor',
      fecha: new Date().toISOString(),
      lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitarioBruto: 3290, tasaIva: '0' }],
    });
    expect(nota.status).toBe(201);
    expect((await bandeja()).ventas).toHaveLength(1);
    expect((await http.post(`/notas-credito/${(nota.body as { id: string }).id}/emitir`)).status).toBe(201);

    expect((await bandeja()).ventas).toEqual([]);
  });

  /** La venta queda de un turno ya cerrado: de antes de que abriera el de hoy. */
  async function deUnTurnoCerrado(ventaId: string): Promise<void> {
    await app.get(DataSource).query(`UPDATE comprobantes_venta SET fecha = fecha - interval '3 days' WHERE id = $1`, [ventaId]);
  }

  async function saldoDe(clienteId: string): Promise<number> {
    const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
    expect(cuenta.status).toBe(200);
    return (cuenta.body as { saldoDeudor: number }).saldoDeudor;
  }

  it('la de un turno cerrado se deja como cobrada en su día con la clave de un administrador: sale de la bandeja y la cuenta queda en cero, sin dinero en la caja de hoy', async () => {
    const { turno } = await cajaAbierta();
    const cliente = await consumidor();
    const ventaId = await emitida(cliente, 4900);
    await deUnTurnoCerrado(ventaId);
    expect((await bandeja()).ventas[0]).toMatchObject({ ventaId, delTurnoAbierto: false, pendiente: 4900 });
    expect(await saldoDe(cliente)).toBe(4900);

    const sinClave = await http.post(`/ventas-sin-cobro/${ventaId}/cobrada-en-su-dia`).send({ motivo: 'Se cobró y no se registró' });
    expect([sinClave.status, (sinClave.body as { code: string }).code]).toEqual([409, 'CLAVE_INCORRECTA']);
    expect(await saldoDe(cliente)).toBe(4900);

    const conClave = await http
      .post(`/ventas-sin-cobro/${ventaId}/cobrada-en-su-dia`)
      .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Se cobró y no se registró' });
    expect([conClave.status, conClave.body]).toEqual([200, { ventaId, pendiente: 4900, motivo: 'Se cobró y no se registró' }]);

    expect((await bandeja()).ventas).toEqual([]);
    expect(await saldoDe(cliente)).toBe(0);
    expect(await enCajon(turno)).toBe(0);
    expect(await bitacora('venta-sin-cobro.cobrada-en-su-dia')).toEqual([
      {
        objetoId: ventaId,
        detalle:
          'Dejó como cobrada en su día una venta de $4.900, sin entrar dinero a la caja de hoy: Se cobró y no se registró (clave de administrador)',
      },
    ]);

    // Ya no espera cobro: ni otra vez por acá, ni cobrándola de nuevo.
    const otraVez = await http
      .post(`/ventas-sin-cobro/${ventaId}/cobrada-en-su-dia`)
      .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Otra vez' });
    expect(otraVez.status).toBe(404);
    const cobro = await http.post('/cobros').send({
      clienteId: cliente,
      fecha: new Date().toISOString(),
      medioPago: 'efectivo',
      imputaciones: [{ ventaId, monto: 4900, saldoPendiente: 4900 }],
    });
    expect(cobro.status).toBeGreaterThanOrEqual(400);
    expect(await enCajon(turno)).toBe(0);
    expect(await saldoDe(cliente)).toBe(0);
  });

  it('la del turno abierto no se deja como cobrada en su día: si se cobró hoy, se registra el cobro', async () => {
    await cajaAbierta();
    const cliente = await consumidor();
    const ventaId = await emitida(cliente, 3290);

    const respuesta = await http
      .post(`/ventas-sin-cobro/${ventaId}/cobrada-en-su-dia`)
      .send({ clave: CLAVE_DE_ADMIN_E2E, motivo: 'Se cobró' });

    expect([respuesta.status, (respuesta.body as { code: string }).code]).toEqual([409, 'VENTA_SIN_COBRO_DEL_TURNO_ABIERTO']);
    expect((await bandeja()).ventas).toHaveLength(1);
    expect(await saldoDe(cliente)).toBe(3290);
  });

  it('una venta de otro local no aparece ni se cobra desde este', async () => {
    await cajaAbierta();
    const cliente = await consumidor();
    const ventaId = await emitida(cliente, 3290);
    const otroLocal = '00000000-0000-4000-8000-0000000000b2';
    await app.get(DataSource).query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Local Norte', NULL, NULL, false, true)`,
      [otroLocal, entorno.tenantId],
    );
    await app.get(DataSource).query(`UPDATE comprobantes_venta SET sucursal_id = $1 WHERE id = $2`, [otroLocal, ventaId]);

    expect((await bandeja()).ventas).toEqual([]);
    const cobro = await http.post(`/ventas-sin-cobro/${ventaId}/cobro`).send({ medioPago: 'efectivo', claveIdempotencia: 'k-1' });
    expect(cobro.status).toBe(404);
  });

  // Hallazgo A de la revisión del 30-11: el reparto y la guía cobran por otro
  // camino, y sus ventas no son plata que le falte a la caja.
  describe('lo que se cobra por otro camino no es deuda', () => {
    /** El negocio reparte con la boleta al entregar: la venta sale al marcar la parada. */
    async function repartoAlEntregar(): Promise<void> {
      await sembrarConfiguracionDePruebas(app.get(DataSource));
      await app
        .get(DataSource)
        .query(`UPDATE tenancy_configuraciones SET circuito_despacho = 'al_entregar' WHERE tenant_id = $1`, [
          TENANT_ID_PRUEBA,
        ]);
    }

    async function pedido(clienteId: string, total: number): Promise<string> {
      const respuesta = await http.post('/pedidos').send({
        clienteId,
        fechaEntrega: new Date().toISOString().slice(0, 10),
        items: [{ descripcion: 'Cerveza caja', cantidad: 1, precioUnitario: total }],
      });
      expect(respuesta.status).toBe(201);
      return (respuesta.body as { id: string }).id;
    }

    async function ventaDelPedido(pedidoId: string): Promise<string> {
      const respuesta = await http.get(`/pedidos/${pedidoId}`);
      expect(respuesta.status).toBe(200);
      const { documentoId } = respuesta.body as { documentoId: string | null };
      expect(documentoId).not.toBeNull();
      return documentoId as string;
    }

    it('la venta del reparto cobrada en la puerta no aparece mientras la ruta no se rinde; al rendir, queda solo lo que no se cobró', async () => {
      await cajaAbierta();
      await repartoAlEntregar();
      const almacen = await consumidor();
      const pagado = await pedido(almacen, 5000);
      const aMedias = await pedido(almacen, 8000);
      const ruta = await http
        .post('/rutas')
        .send({ nombre: 'Zona sur', fecha: new Date().toISOString().slice(0, 10), pedidoIds: [pagado, aMedias] });
      expect(ruta.status).toBe(201);
      const rutaId = (ruta.body as { id: string }).id;

      for (const [pedidoId, cobrado] of [
        [pagado, 5000],
        [aMedias, 3000],
      ] as const) {
        const parada = await http
          .patch(`/rutas/${rutaId}/paradas/${pedidoId}`)
          .send({ estado: 'entregada', cobrado, medioPago: 'efectivo' });
        expect(parada.status).toBe(200);
      }
      const ventaAMedias = await ventaDelPedido(aMedias);

      // El camión anda afuera: la plata está en el bolsillo del repartidor y
      // entra al rendir. No es deuda, no traba el cierre y no se cobra dos veces.
      expect(await bandeja()).toEqual({ ventas: [], cantidad: 0, pendiente: 0 });
      const cobroDoble = await http
        .post(`/ventas-sin-cobro/${ventaAMedias}/cobro`)
        .send({ medioPago: 'efectivo', claveIdempotencia: 'k-1' });
      expect(cobroDoble.status).toBe(404);

      expect((await http.patch(`/rutas/${rutaId}/cerrar`).send({})).status).toBe(200);

      const despues = await bandeja();
      expect(despues.ventas.map((v) => v.ventaId)).toEqual([ventaAMedias]);
      expect(despues.ventas[0]).toMatchObject({ total: 8000, cobrado: 3000, pendiente: 5000 });
    });

    // 1.3 del ciclo del 01-12: solo la parada entregada con cobro trae plata
    // al rendir. Cualquier otra no puede esconder la deuda.
    // Junta esta rama con fix/el-pedido-que-no-estaba-se-reparte-otro-dia: un
    // pedido puede ir en dos rutas, y la vieja no puede esconder la nueva.
    it('el "no estaba" de una ruta sin cerrar no esconde lo que faltó cobrar en la ruta de otro día, ya rendida', async () => {
      await cajaAbierta();
      await repartoAlEntregar();
      const almacen = await consumidor();
      const pedidoId = await pedido(almacen, 10000);
      const hoy = new Date().toISOString().slice(0, 10);

      const rutaA = await http.post('/rutas').send({ nombre: 'Zona sur', fecha: hoy, pedidoIds: [pedidoId] });
      expect(rutaA.status).toBe(201);
      const a = (rutaA.body as { id: string }).id;
      expect((await http.patch(`/rutas/${a}/paradas/${pedidoId}`).send({ estado: 'no_estaba' })).status).toBe(200);
      // La ruta A queda en la calle: nadie la cerró.

      const rutaB = await http.post('/rutas').send({ nombre: 'Zona sur, otra vuelta', fecha: hoy, pedidoIds: [pedidoId] });
      expect(rutaB.status).toBe(201);
      const b = (rutaB.body as { id: string }).id;
      const entregada = await http
        .patch(`/rutas/${b}/paradas/${pedidoId}`)
        .send({ estado: 'entregada', cobrado: 5000, medioPago: 'efectivo' });
      expect(entregada.status).toBe(200);
      const venta = await ventaDelPedido(pedidoId);
      expect((await http.patch(`/rutas/${b}/cerrar`).send({})).status).toBe(200);

      const { ventas, cantidad, pendiente } = await bandeja();
      expect(ventas.map((v) => v.ventaId)).toEqual([venta]);
      expect(ventas[0]).toMatchObject({ total: 10000, cobrado: 5000, pendiente: 5000 });
      expect([cantidad, pendiente]).toEqual([1, 5000]);
    });

    it('la venta de mostrador puesta a un pedido que va en una ruta armada sigue en la bandeja', async () => {
      await cajaAbierta();
      const almacen = await consumidor();
      const delMostrador = await emitida(almacen, 4000);
      const pedidoId = await pedido(almacen, 4000);
      const ruta = await http
        .post('/rutas')
        .send({ nombre: 'Zona sur', fecha: new Date().toISOString().slice(0, 10), pedidoIds: [pedidoId] });
      expect(ruta.status).toBe(201);

      // El cliente lo retiró en el mostrador y se le puso la boleta a mano:
      // la parada sigue por entregar y al rendir no trae ni un peso.
      const entregado = await http.patch(`/pedidos/${pedidoId}/entregar`).send({ documentoId: delMostrador });
      expect(entregado.status).toBe(200);

      const { ventas, cantidad, pendiente } = await bandeja();
      expect(ventas.map((v) => v.ventaId)).toEqual([delMostrador]);
      expect([cantidad, pendiente]).toEqual([1, 4000]);
    });

    it('la factura de una guía no aparece: se cobra en el reparto', async () => {
      await cajaAbierta();
      const cliente = await consumidor();
      const factura = await emitida(cliente, 12000);
      const guia = '00000000-0000-4000-8000-0000000000e1';
      await app.get(DataSource).query(`UPDATE comprobantes_venta SET remito_origen_id = $1 WHERE id = $2`, [guia, factura]);

      expect(await bandeja()).toEqual({ ventas: [], cantidad: 0, pendiente: 0 });
    });
  });
});
