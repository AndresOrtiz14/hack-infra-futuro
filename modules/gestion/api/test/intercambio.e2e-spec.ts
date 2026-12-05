/**
 * LA FACTURA QUE LLEGA POR CORREO YA NO SE ACEPTA SOLA (F5.6 del ciclo fiscal,
 * F4 del 12-11).
 *
 * Antes `POST /fiscal/procesos/intercambio` lo podía correr cualquiera con el
 * módulo fiscal, contestaba el correo de cualquier RUT (la casilla es una para
 * toda la plataforma) y firmaba un "ACEPTADO" a toda factura que llegaba.
 *
 * La casilla, el certificado y los datos del emisor son de mentira: nada sale
 * a un servidor de correo ni al SII.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import request from 'supertest';
import {
  CasillaDeIntercambioPort,
  CorreoConDocumentos,
  RespuestaPorCorreo,
} from '@modules/fiscal/domain/ports/casilla-de-intercambio.port';
import { AlmacenFirmaPort } from '@modules/fiscal/domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '@modules/fiscal/domain/ports/datos-emisor.port';
import { armarCertificadoDePruebas } from '@modules/fiscal/infrastructure/sii/certificado-de-pruebas';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

const NUESTRO_RUT = '76123456-0';

function envioPara(rutReceptor: string, folio: number): string {
  return `<?xml version="1.0" encoding="ISO-8859-1"?>
<EnvioDTE xmlns="http://www.sii.cl/SiiDte" version="1.0">
<SetDTE ID="SET_${folio}">
<Caratula version="1.0">
<RutEmisor>78467868-7</RutEmisor>
<RutReceptor>${rutReceptor}</RutReceptor>
</Caratula>
<DTE version="1.0"><Documento ID="F${folio}T33">
<Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>${folio}</Folio><FchEmis>2026-12-01</FchEmis></IdDoc>
<Emisor><RUTEmisor>78467868-7</RUTEmisor></Emisor>
<Receptor><RUTRecep>${rutReceptor}</RUTRecep></Receptor>
<Totales><MntTotal>916995</MntTotal></Totales>
</Encabezado>
</Documento><Signature><DigestValue>ABC</DigestValue></Signature></DTE>
</SetDTE>
<Signature><DigestValue>DIGEST-DEL-ENVIO</DigestValue></Signature>
</EnvioDTE>`;
}

class CasillaDeMentira extends CasillaDeIntercambioPort {
  correos: CorreoConDocumentos[] = [];
  respuestas: RespuestaPorCorreo[] = [];
  atendidos: string[] = [];
  documentosSinLeer(): Promise<CorreoConDocumentos[]> {
    return Promise.resolve(this.correos.filter((c) => !this.atendidos.includes(c.id)));
  }
  responder(respuesta: RespuestaPorCorreo): Promise<void> {
    this.respuestas.push(respuesta);
    return Promise.resolve();
  }
  marcarAtendido(id: string): Promise<void> {
    this.atendidos.push(id);
    return Promise.resolve();
  }
}

const casilla = new CasillaDeMentira();
const certificado = armarCertificadoDePruebas({ rut: '21491046-2', nombre: 'PRUEBA' });

describe('F5.6 · la factura que llega por la casilla de intercambio', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;
  let base: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas(TENANT_ID_PRUEBA, (m) =>
      m
        .overrideProvider(CasillaDeIntercambioPort)
        .useValue(casilla)
        .overrideProvider(AlmacenFirmaPort)
        .useValue({
          obtenerCredenciales: () =>
            Promise.resolve({ pfx: certificado.pfx, password: certificado.password, rutTitular: '21491046-2' }),
        })
        .overrideProvider(DatosEmisorPort)
        .useValue({ obtenerEmisor: () => Promise.resolve({ rut: NUESTRO_RUT }) }),
    );
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(base);
    casilla.respuestas = [];
    casilla.atendidos = [];
    casilla.correos = [
      {
        id: 'nuestro',
        remitente: 'facturacion@proveedor.cl',
        asunto: 'Factura 128',
        fecha: new Date(),
        adjuntos: [{ nombre: 'nuestro.xml', contenido: envioPara(NUESTRO_RUT, 128) }],
      },
      {
        id: 'de-otro',
        remitente: 'facturacion@proveedor.cl',
        asunto: 'Factura 129',
        fecha: new Date(),
        adjuntos: [{ nombre: 'ajeno.xml', contenido: envioPara('60803000-K', 129) }],
      },
    ];
    const respuesta = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(respuesta.status).toBe(201);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function comoCajero() {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['ventas', 'fiscal'] });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    return (pedido: (s: ReturnType<typeof request>) => request.Test) =>
      pedido(request(servidor))
        .set('X-Tenant', entorno.tenantId)
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);
  }

  it('el proceso de la casilla es del administrador: el cajero recibe 403', async () => {
    const cajero = await comoCajero();

    expect((await cajero((s) => s.post('/fiscal/procesos/intercambio'))).status).toBe(403);
    expect(casilla.respuestas).toHaveLength(0);
  });

  it('solo contesta lo de su RUT, solo acusa recibo y la factura queda pendiente', async () => {
    const resumen = await http.post('/fiscal/procesos/intercambio');

    expect(resumen.status).toBe(201);
    expect(resumen.body).toMatchObject({ documentosNuevos: 1, correosDeOtroRut: 1, correosLeidos: 1 });
    expect(casilla.atendidos).toEqual(['nuestro']);
    expect(casilla.respuestas).toHaveLength(1);
    expect(casilla.respuestas[0].adjuntos.map((a) => a.nombre)).toEqual([expect.stringContaining('acuse')]);
    expect(casilla.respuestas[0].adjuntos[0].contenido).not.toContain('<ResultadoDTE>');

    const pendientes = await http.get('/fiscal/intercambio/recibidos?pendientes=true');
    expect(pendientes.status).toBe(200);
    expect(pendientes.body).toEqual([
      expect.objectContaining({ folio: 128, rutEmisor: '78467868-7', decision: 'pendiente', montoTotal: 916995 }),
    ]);
  });

  /**
   * Contra la base de verdad el intercambio no atendía ningún correo: la
   * consulta de los ya recibidos era un `IN` de tuplas que Postgres rechaza, y
   * todo documento nuevo se contaba como repetido. Lo destapó esta prueba.
   */
  it('el mismo envío otra vez se cuenta como repetido y no se guarda dos veces', async () => {
    await http.post('/fiscal/procesos/intercambio');
    casilla.atendidos = [];

    const segunda = await http.post('/fiscal/procesos/intercambio');

    expect(segunda.body).toMatchObject({ documentosNuevos: 0, documentosRepetidos: 1, problemas: [] });
    expect((await http.get('/fiscal/intercambio/recibidos')).body).toHaveLength(1);
  });

  it('el administrador la acepta: sale la respuesta firmada, queda anotada y en la bitácora', async () => {
    await http.post('/fiscal/procesos/intercambio');
    const [{ id }] = (await http.get('/fiscal/intercambio/recibidos')).body as Array<{ id: string }>;
    casilla.respuestas = [];

    const aceptada = await http.post(`/fiscal/intercambio/${id}/aceptar`);

    expect(aceptada.status).toBe(201);
    expect(aceptada.body).toMatchObject({ id, decision: 'aceptado' });
    expect(casilla.respuestas).toHaveLength(1);
    expect(casilla.respuestas[0].para).toBe('facturacion@proveedor.cl');
    expect(casilla.respuestas[0].adjuntos[0].contenido).toContain('<EstadoDTE>0</EstadoDTE>');
    const bitacora = await base.query<Array<{ que: string }>>(
      `SELECT que FROM identidad_auditoria WHERE que = 'fiscal.recibido-aceptado'`,
    );
    expect(bitacora).toHaveLength(1);

    // Ya decidida, no se vuelve a decidir: una sola respuesta al emisor.
    const otraVez = await http.post(`/fiscal/intercambio/${id}/reclamar`).send({ motivo: 'cambié de idea' });
    expect(otraVez.status).toBe(409);
    expect((otraVez.body as { code: string }).code).toBe('DTE_RECIBIDO_NO_SE_PUEDE_DECIDIR');
    expect(casilla.respuestas).toHaveLength(1);
  });

  it('reclamar pide el motivo y lo manda en la respuesta', async () => {
    await http.post('/fiscal/procesos/intercambio');
    const [{ id }] = (await http.get('/fiscal/intercambio/recibidos')).body as Array<{ id: string }>;
    casilla.respuestas = [];

    expect((await http.post(`/fiscal/intercambio/${id}/reclamar`).send({})).status).toBe(400);
    const reclamada = await http.post(`/fiscal/intercambio/${id}/reclamar`).send({ motivo: 'La mercadería no llegó' });

    expect(reclamada.status).toBe(201);
    expect(reclamada.body).toMatchObject({ decision: 'reclamado', motivo: 'La mercadería no llegó' });
    expect(casilla.respuestas[0].adjuntos[0].contenido).toContain('<EstadoDTE>2</EstadoDTE>');
  });

  it('la lista y las decisiones son del administrador: el cajero recibe 403', async () => {
    await http.post('/fiscal/procesos/intercambio');
    const [{ id }] = (await http.get('/fiscal/intercambio/recibidos')).body as Array<{ id: string }>;
    const cajero = await comoCajero();

    expect((await cajero((s) => s.get('/fiscal/intercambio/recibidos'))).status).toBe(403);
    expect((await cajero((s) => s.post(`/fiscal/intercambio/${id}/aceptar`))).status).toBe(403);
    expect((await cajero((s) => s.post(`/fiscal/intercambio/${id}/reclamar`).send({ motivo: 'no' }))).status).toBe(
      403,
    );
  });

  it('un id que no existe responde 404', async () => {
    const respuesta = await http.post('/fiscal/intercambio/00000000-0000-4000-8000-000000000000/aceptar');
    expect(respuesta.status).toBe(404);
  });
});
