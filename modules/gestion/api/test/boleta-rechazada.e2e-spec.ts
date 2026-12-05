/**
 * LA BOLETA QUE EL SII RECHAZÓ, DE PUNTA A PUNTA (punto 2 de "Los cinco
 * pendientes grandes", decisiones del 18-10).
 *
 * Contra Postgres real y la app entera, en modo simulado: la venta se emite por
 * HTTP, el sobre sale con el proceso manual de fiscal, y el rechazo lo da el
 * simulador (`FISCAL_SIMULADOR_VEREDICTO=rechazado`, que se lee en cada
 * consulta). Así el rechazo recorre el camino real: el documento lo guarda con
 * su motivo, la venta queda rechazada, la campana avisa y la bitácora lo anota.
 *
 * Los dos caminos que salen de ahí:
 *  - corregir los datos del cliente y volver a mandar, hasta que el SII acepta;
 *  - anular la venta devolviendo en efectivo: el stock vuelve al local de la
 *    venta y la plata sale de la caja de ese local, aunque se anule desde otro.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ProcesarOutboxPendienteUseCase } from '@shared/infrastructure/outbox/procesar-outbox-pendiente.use-case';
import {
  AppDePruebas,
  CLAVE_DE_ADMIN_E2E,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA, USUARIO_ID_PRUEBA } from './utils/variables-de-entorno';

const NORTE = '00000000-0000-4000-8000-0000000000d2';

/** El cuerpo de la respuesta con su forma, para leerlo sin `any`. */
type Cuerpo = Record<string, unknown>;
const cuerpo = <T = Cuerpo>(r: { body: unknown }): T => r.body as T;
const idDe = (r: { body: unknown }): string => cuerpo<{ id: string }>(r).id;
const codigoDe = (r: { body: unknown }): string => cuerpo<{ code: string }>(r).code;
const estadoDe = (r: { body: unknown }): string => cuerpo<{ estado: string }>(r).estado;

interface Dte {
  dteId: string;
  estado: string;
  folio: number | null;
  motivoRechazo: string | null;
  foliosAnulados: number[];
}

describe('Boleta rechazada por el SII — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;
  let base: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(base);
    await conClaveDeAdminE2E(app);
    process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
  });

  afterAll(async () => {
    process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
    await cerrarApp(app);
  });

  // -----------------------------------------------------------------------

  async function prepararEmision(): Promise<void> {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 39, cantidad: 100 })).status).toBe(201);
    const certificado = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(certificado.status).toBe(201);
  }

  async function crearCliente(): Promise<string> {
    const respuesta = await http.post('/clientes').send({ nombre: 'Cliente de mostrador' });
    expect(respuesta.status).toBe(201);
    return idDe(respuesta);
  }

  async function crearProductoConStock(cantidad: number): Promise<string> {
    const producto = await http.post('/productos').send({ nombre: 'Pan amasado', precio: 1000, tasaIva: '19' });
    expect(producto.status).toBe(201);
    const id = idDe(producto);
    const entrada = await http.post(`/inventario/stock/${id}/entrada`).send({ cantidad, motivo: 'compra' });
    expect(entrada.status).toBe(201);
    return id;
  }

  /** Una boleta emitida en la casa matriz, con o sin producto de catálogo. */
  async function venderBoleta(opciones: { productoId?: string; cantidad?: number } = {}): Promise<{ ventaId: string; clienteId: string; total: number }> {
    const clienteId = await crearCliente();
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'boleta',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'contado',
    });
    expect(borrador.status).toBe(201);
    const ventaId = idDe(borrador);
    const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: {
        productoId: opciones.productoId,
        descripcion: 'Pan amasado',
        cantidad: opciones.cantidad ?? 1,
        precioUnitario: 1000,
        tasaIva: '19',
      },
    });
    expect(linea.status).toBe(201);
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    const venta = await http.get(`/ventas/${ventaId}`);
    return { ventaId, clienteId, total: cuerpo<{ totales: { total: number } }>(venta).totales.total };
  }

  async function dteDe(ventaId: string): Promise<Dte> {
    const respuesta = await http.get(`/dte/por-origen/${ventaId}`);
    expect(respuesta.status).toBe(200);
    return cuerpo<Dte>(respuesta);
  }

  /** Manda los sobres pendientes y trae el veredicto que se pida. */
  async function elSiiContesta(veredicto: 'aceptado' | 'rechazado'): Promise<void> {
    // Las boletas esperan media hora juntándose antes de salir en un sobre:
    // se las hace "viejas" en vez de esperar.
    await base.query(
      `UPDATE documentos_tributarios SET timbrado_en = now() - interval '45 minutes', reclamado_hasta = NULL
        WHERE tenant_id = $1 AND estado = 'timbrado'`,
      [TENANT_ID_PRUEBA],
    );
    const envio = await http.post('/fiscal/procesos/enviar-sobres');
    expect(envio.status).toBe(201);
    expect(cuerpo<{ enviados: number }>(envio).enviados).toBeGreaterThan(0);
    // Y el sobre se consulta al rato de mandarse: se adelanta la consulta.
    await base.query(
      `UPDATE sobres_envio SET proxima_consulta_en = now() - interval '1 minute' WHERE tenant_id = $1 AND estado = 'enviado'`,
      [TENANT_ID_PRUEBA],
    );
    process.env.FISCAL_SIMULADOR_VEREDICTO = veredicto;
    try {
      expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
    } finally {
      process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
    }
  }

  async function stockEn(productoId: string, local: string): Promise<number | null> {
    const respuesta = await http.get(`/inventario/stock/${productoId}`).set('X-Sucursal', local);
    return respuesta.status === 200 ? cuerpo<{ cantidad: number }>(respuesta).cantidad : null;
  }

  async function saldoDe(cuentaId: string, local = SUCURSAL_ID_PRUEBA): Promise<number> {
    const respuesta = await http.get(`/cuentas/${cuentaId}`).set('X-Sucursal', local);
    expect(respuesta.status).toBe(200);
    return cuerpo<{ saldo: number }>(respuesta).saldo;
  }

  /** La última fila del buzón con ese evento para ese documento de origen. */
  async function filaDelBuzon(evento: string, ventaId: string): Promise<string> {
    const [fila] = await base.query<Array<{ id: string }>>(
      `SELECT id FROM outbox_events
        WHERE tenant_id = $1 AND event_name = $2 AND payload->>'documentoOrigenId' = $3
        ORDER BY occurred_on DESC LIMIT 1`,
      [TENANT_ID_PRUEBA, evento, ventaId],
    );
    return fila.id;
  }

  /** Lo que hace el poller: todo lo pendiente se da por entregado (ya corrió por el camino rápido). */
  async function elBuzonAlDia(): Promise<void> {
    await base.query(`UPDATE outbox_events SET published_at = now() WHERE published_at IS NULL AND tenant_id = $1`, [
      TENANT_ID_PRUEBA,
    ]);
  }

  /** El buzón vuelve a entregar ESA fila, tarde: un reintento o un poller atrasado. */
  async function reentregarTarde(filaId: string): Promise<void> {
    await base.query(
      `UPDATE outbox_events SET published_at = NULL, attempts = 0, next_attempt_at = NULL, created_at = now() - interval '1 hour'
        WHERE id = $1`,
      [filaId],
    );
    await app.get(ProcesarOutboxPendienteUseCase).execute(50);
  }

  async function abrirNorte(): Promise<void> {
    await base.query(
      `INSERT INTO tenancy_sucursales (id, tenant_id, nombre, codigo_sii, direccion, es_casa_matriz, activa)
       VALUES ($1, $2, 'Norte', NULL, NULL, false, true)`,
      [NORTE, TENANT_ID_PRUEBA],
    );
  }

  // -----------------------------------------------------------------------

  it('venta, rechazo, corregir el cliente y volver a mandar: el SII la acepta y la venta queda congelada con el folio nuevo', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    const primerFolio = (await dteDe(ventaId)).folio as number;

    await elSiiContesta('rechazado');

    // El rechazo queda con su motivo, en el documento y en la venta.
    expect(await dteDe(ventaId)).toMatchObject({ estado: 'rechazado', motivoRechazo: 'Rechazo simulado para pruebas' });
    const rechazada = await http.get(`/ventas/${ventaId}`);
    expect(cuerpo(rechazada)).toMatchObject({
      estado: 'rechazada',
      estadoSii: 'rechazada',
      motivoRechazoSii: 'Rechazo simulado para pruebas',
      reenviosSinCambios: 0,
    });
    // La campana avisa, con el folio y el motivo.
    const avisos = await http.get('/notificaciones');
    expect(cuerpo<unknown[]>(avisos)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tipo: 'documento_rechazado', titulo: `El SII no aceptó la boleta electrónica N° ${primerFolio}` }),
      ]),
    );

    // Corregir el cliente y volver a mandar.
    const reenvio = await http.post(`/ventas/${ventaId}/reenviar`).send({
      receptor: { rut: '12.345.678-5', razonSocial: 'Juana Pérez' },
    });
    expect(reenvio.status).toBe(201);
    expect(cuerpo(reenvio)).toMatchObject({ folioAnulado: primerFolio, conCambios: true, reenviosSinCambiosQuedan: 2 });
    const folioNuevo = cuerpo<{ folioNuevo: number }>(reenvio).folioNuevo;
    expect(folioNuevo).not.toBe(primerFolio);

    // El documento sale de nuevo con el cliente corregido, y el folio viejo queda anulado.
    expect(await dteDe(ventaId)).toMatchObject({
      estado: 'timbrado',
      folio: folioNuevo,
      motivoRechazo: null,
      foliosAnulados: [primerFolio],
    });
    const [datos] = await base.query<Array<{ rut: string }>>(
      `SELECT datos_origen->'receptor'->>'rut' AS rut FROM documentos_tributarios WHERE documento_origen_id = $1`,
      [ventaId],
    );
    expect(datos.rut).toBe('12345678-5');
    expect(cuerpo(await http.get(`/ventas/${ventaId}`))).toMatchObject({ estado: 'emitida', estadoSii: 'esperando' });

    // El SII acepta el reenvío: la respuesta no se pierde, la venta se congela.
    await elSiiContesta('aceptado');
    expect((await dteDe(ventaId)).estado).toBe('aceptado');
    expect(cuerpo(await http.get(`/ventas/${ventaId}`))).toMatchObject({ estado: 'congelada', folio: folioNuevo });

    // La bitácora de la venta cuenta la historia entera.
    const historial = await http.get(`/auditoria/venta/${ventaId}`);
    expect(cuerpo<Array<{ que: string }>>(historial).map((h) => h.que)).toEqual(
      expect.arrayContaining(['sii.rechazado', 'venta.reenviada', 'sii.reemitido']),
    );
  });

  it('el doble toque en "Volver a enviar" quema UN folio: el segundo se entera de que ya salió', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');

    const respuestas = await Promise.all([
      http.post(`/ventas/${ventaId}/reenviar`).send({}),
      http.post(`/ventas/${ventaId}/reenviar`).send({}),
    ]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
    const dte = await dteDe(ventaId);
    expect(dte.foliosAnulados).toHaveLength(1);
    const [{ cantidad }] = await base.query<Array<{ cantidad: number }>>(
      `SELECT count(*)::int AS cantidad FROM fiscal_folios_anulados WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    expect(cantidad).toBe(1);
  });

  it('sin cambios, hasta dos veces; la tercera pide corregir o anular y no gasta folio', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');

    for (let intento = 0; intento < 2; intento++) {
      expect((await http.post(`/ventas/${ventaId}/reenviar`).send({})).status).toBe(201);
      await elSiiContesta('rechazado');
    }
    const antes = (await dteDe(ventaId)).foliosAnulados.length;

    const tercera = await http.post(`/ventas/${ventaId}/reenviar`).send({});

    expect(tercera.status).toBe(409);
    expect(codigoDe(tercera)).toBe('REENVIOS_SIN_CAMBIOS_AGOTADOS');
    expect((await dteDe(ventaId)).foliosAnulados).toHaveLength(antes);
  });

  it('quien vendió no cambia porque otra persona vuelva a mandar la venta', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');
    const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas'] });

    const reenvio = await http
      .post(`/ventas/${ventaId}/reenviar`)
      .set('Authorization', `Bearer ${cajero}`)
      .send({ clave: CLAVE_DE_ADMIN_E2E });

    expect(reenvio.status).toBe(201);
    const [fila] = await base.query<Array<{ usuario_id: string }>>(
      `SELECT usuario_id FROM comprobantes_venta WHERE id = $1`,
      [ventaId],
    );
    expect(fila.usuario_id).toBe(USUARIO_ID_PRUEBA);
  });

  it('un cajero sin la clave de un administrador no la vuelve a mandar: no se gasta ningún folio', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');
    const antes = (await dteDe(ventaId)).foliosAnulados.length;
    const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas'] });

    const sinClave = await http.post(`/ventas/${ventaId}/reenviar`).set('Authorization', `Bearer ${cajero}`).send({});
    const conOtra = await http
      .post(`/ventas/${ventaId}/reenviar`)
      .set('Authorization', `Bearer ${cajero}`)
      .send({ clave: 'la-del-cajero' });
    const todas = await http.post('/ventas/reenviar-rechazadas').set('Authorization', `Bearer ${cajero}`).send({});

    expect([sinClave.status, conOtra.status, todas.status]).toEqual([409, 409, 409]);
    expect(codigoDe(sinClave)).toBe('CLAVE_INCORRECTA');
    expect((await dteDe(ventaId)).foliosAnulados).toHaveLength(antes);
    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('rechazada');
  });

  it('venta, rechazo y anular devolviendo en efectivo desde otro local: el stock vuelve a su local y la plata sale de su caja', async () => {
    await prepararEmision();
    await abrirNorte();
    const productoId = await crearProductoConStock(10);
    const caja = await http.post('/cuentas').send({ nombre: 'Caja Centro', tipo: 'caja', saldoInicial: 50000 });
    const cajaNorte = await http
      .post('/cuentas')
      .set('X-Sucursal', NORTE)
      .send({ nombre: 'Caja Norte', tipo: 'caja', saldoInicial: 30000 });
    expect([caja.status, cajaNorte.status]).toEqual([201, 201]);

    const { ventaId, clienteId, total } = await venderBoleta({ productoId, cantidad: 2 });
    const cobro = await http.post('/cobros').send({
      clienteId,
      fecha: new Date().toISOString(),
      medioPago: 'efectivo',
      cuentaDestinoId: idDe(caja),
      imputaciones: [{ ventaId, monto: total, saldoPendiente: total }],
    });
    expect(cobro.status).toBe(201);
    expect(await stockEn(productoId, SUCURSAL_ID_PRUEBA)).toBe(8);
    expect(await saldoDe(idDe(caja))).toBe(50000 + total);

    await elSiiContesta('rechazado');
    const folioRechazado = (await dteDe(ventaId)).folio as number;

    // Un cajero sin la clave de un administrador no puede anularla.
    const cajero = await tokenDeUsuarioCon(app, TENANT_ID_PRUEBA, { modulos: ['ventas'] });
    const sinClave = await http
      .post(`/ventas/${ventaId}/anular`)
      .set('Authorization', `Bearer ${cajero}`)
      .send({ formaDevolucion: 'efectivo' });
    expect(sinClave.status).toBe(409);
    expect(codigoDe(sinClave)).toBe('CLAVE_INCORRECTA');

    // Con la clave, desde el local Norte.
    const anulada = await http
      .post(`/ventas/${ventaId}/anular`)
      .set('Authorization', `Bearer ${cajero}`)
      .set('X-Sucursal', NORTE)
      .send({ formaDevolucion: 'efectivo', clave: CLAVE_DE_ADMIN_E2E });
    expect(anulada.status).toBe(201);
    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('anulada');

    // El stock vuelve al local de la venta, no al de quien anuló.
    expect(await stockEn(productoId, SUCURSAL_ID_PRUEBA)).toBe(10);
    // La plata sale de la caja del local de la venta, una vez; la de Norte no se toca.
    expect(await saldoDe(idDe(caja))).toBe(50000);
    expect(await saldoDe(idDe(cajaNorte), NORTE)).toBe(30000);
    // El folio rechazado queda anotado como anulado.
    expect((await dteDe(ventaId)).foliosAnulados).toEqual([folioRechazado]);
    // Y la bitácora dice cómo se devolvió, sin la clave.
    const historial = await http.get(`/auditoria/venta/${ventaId}`);
    const anulacion = cuerpo<Array<{ que: string; detalle: string }>>(historial).find(
      (h) => h.que === 'venta.anulada',
    );
    expect(anulacion?.detalle).toMatch(/en efectivo$/);
    expect(JSON.stringify(cuerpo(historial))).not.toContain(CLAVE_DE_ADMIN_E2E);

    // Anular de nuevo no devuelve otra vez.
    const otraVez = await http.post(`/ventas/${ventaId}/anular`).send({ formaDevolucion: 'efectivo' });
    expect(otraVez.status).toBe(409);
    expect(await saldoDe(idDe(caja))).toBe(50000);
    expect(await stockEn(productoId, SUCURSAL_ID_PRUEBA)).toBe(10);
  });

  // #8 (auditoría del 12-11): anular devolvía en efectivo el total de la
  // venta aunque nadie la hubiera pagado. Sale solo lo cobrado.
  it('#8 · anular en efectivo una venta rechazada cobrada a medias saca solo lo cobrado y le borra el resto de la deuda', async () => {
    await prepararEmision();
    const caja = await http.post('/cuentas').send({ nombre: 'Caja Centro', tipo: 'caja', saldoInicial: 50000 });
    expect(caja.status).toBe(201);
    const { ventaId, clienteId, total } = await venderBoleta({ cantidad: 3 });
    const cobrado = 1000;
    const cobro = await http.post('/cobros').send({
      clienteId,
      fecha: new Date().toISOString(),
      medioPago: 'efectivo',
      cuentaDestinoId: idDe(caja),
      imputaciones: [{ ventaId, monto: cobrado, saldoPendiente: total }],
    });
    expect(cobro.status).toBe(201);
    expect(await saldoDe(idDe(caja))).toBe(50000 + cobrado);
    await elSiiContesta('rechazado');

    const anulada = await http.post(`/ventas/${ventaId}/anular`).send({ formaDevolucion: 'efectivo' });
    expect(anulada.status).toBe(201);

    expect(await saldoDe(idDe(caja))).toBe(50000);
    const cuenta = await http.get(`/cuentas-corrientes/${clienteId}`);
    expect(cuerpo<{ saldoDeudor: number }>(cuenta).saldoDeudor).toBe(0);
  });

  it('un sobre entero rechazado deja UN aviso, y "Volver a enviar todas" las manda de nuevo', async () => {
    await prepararEmision();
    const primera = await venderBoleta();
    const segunda = await venderBoleta();
    await elSiiContesta('rechazado');
    expect(estadoDe(await http.get(`/ventas/${primera.ventaId}`))).toBe('rechazada');
    expect(estadoDe(await http.get(`/ventas/${segunda.ventaId}`))).toBe('rechazada');

    const avisos = cuerpo<Array<{ tipo: string }>>(await http.get('/notificaciones'));
    expect(avisos.filter((a) => a.tipo === 'documento_rechazado')).toHaveLength(1);

    const todas = await http.post('/ventas/reenviar-rechazadas');

    expect(todas.status).toBe(201);
    expect(cuerpo(todas)).toEqual({ reenviadas: 2, sinReenviar: [] });
    expect((await dteDe(primera.ventaId)).estado).toBe('timbrado');
    expect((await dteDe(segunda.ventaId)).estado).toBe('timbrado');
  });

  it('el rechazo viejo que el buzón entrega tarde no vuelve a rechazar una venta que ya se mandó de nuevo', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');
    const rechazoViejo = await filaDelBuzon('dte.rechazado', ventaId);
    await elBuzonAlDia();

    expect((await http.post(`/ventas/${ventaId}/reenviar`).send({})).status).toBe(201);
    await reentregarTarde(rechazoViejo);

    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('emitida');
    expect(cuerpo(await http.get(`/ventas/${ventaId}`))).toMatchObject({ estadoSii: 'esperando' });
  });

  it('el reenvío viejo que el buzón entrega tarde no saca de rechazada a una venta que el SII volvió a rechazar', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');
    expect((await http.post(`/ventas/${ventaId}/reenviar`).send({})).status).toBe(201);
    const reenvioViejo = await filaDelBuzon('dte.reemitido', ventaId);
    await elBuzonAlDia();
    await elSiiContesta('rechazado');
    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('rechazada');

    await reentregarTarde(reenvioViejo);

    // Sigue rechazada, con sus botones: si quedara "emitida" con el documento
    // rechazado, no habría cómo arreglarla desde ninguna pantalla.
    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('rechazada');
  });

  it('el reemitir de fiscal también saca la venta de rechazada, y el veredicto la congela', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('rechazado');
    const dte = await dteDe(ventaId);

    expect((await http.post(`/fiscal/procesos/dte/${dte.dteId}/reemitir`)).status).toBe(201);
    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('emitida');

    await elSiiContesta('aceptado');
    expect(estadoDe(await http.get(`/ventas/${ventaId}`))).toBe('congelada');
  });

  // F4.9 del ciclo fiscal del 01-12: reemitir uno aceptado con reparos dejaba
  // dos documentos válidos ante el SII por la misma venta.
  it('F4.9 · el reemitir de fiscal no toca una boleta aceptada con reparos: 409, sin folio nuevo ni anulado', async () => {
    await prepararEmision();
    const { ventaId } = await venderBoleta();
    await elSiiContesta('aceptado');
    const antes = await dteDe(ventaId);
    // El simulador no contesta reparos: se deja el veredicto así en la base.
    await base.query(`UPDATE documentos_tributarios SET estado = 'aceptado_con_reparos' WHERE id = $1`, [antes.dteId]);

    const respuesta = await http.post(`/fiscal/procesos/dte/${antes.dteId}/reemitir`);

    expect(respuesta.status).toBe(409);
    expect(codigoDe(respuesta)).toBe('DTE_ACEPTADO_NO_SE_REEMITE');
    expect(cuerpo<{ message: string }>(respuesta).message).toContain('nota de crédito');
    const despues = await dteDe(ventaId);
    expect(despues.estado).toBe('aceptado_con_reparos');
    expect(despues.folio).toBe(antes.folio);
    const [{ cantidad }] = await base.query<Array<{ cantidad: number }>>(
      `SELECT count(*)::int AS cantidad FROM fiscal_folios_anulados WHERE tenant_id = $1`,
      [TENANT_ID_PRUEBA],
    );
    expect(cantidad).toBe(0);
  });
});
