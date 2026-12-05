/**
 * LA FACTURA QUE SE LE MANDA AL CLIENTE, DE PUNTA A PUNTA.
 *
 * Contra Postgres real y la app entera, en modo simulado. El correo y el
 * armado del paquete se reemplazan por dobles: en simulado no se le manda nada
 * a un cliente (el documento es de mentira), y en las pruebas no sale ningún
 * correo de verdad. Lo que se prueba es el camino real: la casilla de la ficha
 * del cliente, la llave por documento en la base, la venta que dice cómo va el
 * envío y la bitácora.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PaqueteParaElReceptorPort } from '@modules/fiscal/domain/ports/paquete-para-el-receptor.port';
import { EnviarDteAlReceptorUseCase } from '@modules/fiscal/application/dte/enviar-dte-al-receptor.use-case';
import { EnvioAlReceptorRepository } from '@modules/fiscal/domain/repositories/envio-al-receptor.repository';
import {
  AppDePruebas,
  ClienteDePruebas,
  cerrarApp,
  conClaveDeAdminE2E,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
} from './utils/app-de-pruebas';
import { TENANT_ID_PRUEBA } from './utils/variables-de-entorno';

type Cuerpo = Record<string, unknown>;
const cuerpo = <T = Cuerpo>(r: { body: unknown }): T => r.body as T;

class CorreoAnotado extends CorreoPort {
  enviados: CorreoASalir[] = [];
  estaConfigurado(): boolean {
    return true;
  }
  enviar(correo: CorreoASalir): Promise<void> {
    this.enviados.push(correo);
    return Promise.resolve();
  }
}

const correo = new CorreoAnotado();
const paquete: PaqueteParaElReceptorPort = {
  armar: () =>
    Promise.resolve({
      xml: { nombre: 'EnvioDTE.xml', contenido: Buffer.from('<EnvioDTE/>'), tipo: 'application/xml' },
      pdf: null,
    }),
};

describe('La factura al cliente — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let http: ClienteDePruebas;
  let base: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas(TENANT_ID_PRUEBA, (m) =>
      m.overrideProvider(CorreoPort).useValue(correo).overrideProvider(PaqueteParaElReceptorPort).useValue(paquete),
    );
    app = entorno.app;
    http = entorno.http;
    base = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(base);
    await conClaveDeAdminE2E(app);
    correo.enviados = [];
    process.env.FISCAL_SIMULADOR_VEREDICTO = 'aceptado';
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function prepararEmision(): Promise<void> {
    expect((await http.post('/fiscal/cafs').send({ tipoDte: 33, cantidad: 100 })).status).toBe(201);
    const certificado = await http.post('/fiscal/certificados').send({
      rutContribuyente: '76.123.456-0',
      serie: 'SERIE-TEST-001',
      notValidAfter: '2030-01-01T00:00:00.000Z',
    });
    expect(certificado.status).toBe(201);
  }

  async function crearClienteFactura(correoIntercambio?: string): Promise<string> {
    const registrado = await http.post('/clientes').send({ nombre: 'Comercial Los Andes SpA', rut: '76.543.210-3' });
    expect(registrado.status).toBe(201);
    const clienteId = cuerpo<{ id: string }>(registrado).id;
    const ficha = await http.patch(`/clientes/${clienteId}`).send({
      razonSocial: 'Comercial Los Andes SpA',
      giro: 'Venta al por mayor',
      direccion: 'Av. Las Condes 1234',
      comuna: 'Las Condes',
      ciudad: 'Santiago',
      ...(correoIntercambio ? { correoIntercambio } : {}),
    });
    expect(ficha.status).toBe(200);
    return clienteId;
  }

  async function venderFactura(clienteId: string): Promise<string> {
    const borrador = await http.post('/ventas').send({
      tipoDocumento: 'factura',
      clienteId,
      fecha: new Date().toISOString(),
      formaPago: 'credito',
    });
    expect(borrador.status).toBe(201);
    const ventaId = cuerpo<{ id: string }>(borrador).id;
    const linea = await http.post(`/ventas/${ventaId}/lineas`).send({
      linea: { descripcion: 'Caja de aceite', cantidad: 2, precioUnitario: 10000, tasaIva: '19' },
    });
    expect(linea.status).toBe(201);
    expect((await http.post(`/ventas/${ventaId}/emitir`)).status).toBe(201);
    return ventaId;
  }

  async function elSiiAcepta(): Promise<void> {
    await base.query(
      `UPDATE documentos_tributarios SET timbrado_en = now() - interval '45 minutes', reclamado_hasta = NULL
        WHERE tenant_id = $1 AND estado = 'timbrado'`,
      [TENANT_ID_PRUEBA],
    );
    expect((await http.post('/fiscal/procesos/enviar-sobres')).status).toBe(201);
    await base.query(
      `UPDATE sobres_envio SET proxima_consulta_en = now() - interval '1 minute' WHERE tenant_id = $1 AND estado = 'enviado'`,
      [TENANT_ID_PRUEBA],
    );
    expect((await http.post('/fiscal/procesos/consultar-veredictos')).status).toBe(201);
  }

  async function dteIdDe(ventaId: string): Promise<string> {
    const respuesta = await http.get(`/dte/por-origen/${ventaId}`);
    expect(respuesta.status).toBe(200);
    return cuerpo<{ dteId: string; estado: string }>(respuesta).dteId;
  }

  it('la ficha devuelve el correo de intercambio que se le cargó', async () => {
    const clienteId = await crearClienteFactura('DTE@LosAndes.cl');

    const ficha = await http.get(`/clientes/${clienteId}`);

    expect(cuerpo(ficha)).toMatchObject({ correoIntercambio: 'dte@losandes.cl' });
  });

  it('aceptada la factura sale una sola vez a la casilla de intercambio, aunque el aviso llegue dos veces', async () => {
    await prepararEmision();
    const ventaId = await venderFactura(await crearClienteFactura('dte@losandes.cl'));
    await elSiiAcepta();
    const dteId = await dteIdDe(ventaId);

    // Lo que hace el aviso de aceptación, dos veces (camino rápido y buzón).
    const enviar = app.get(EnviarDteAlReceptorUseCase);
    await TenantContext.run(TENANT_ID_PRUEBA, () => enviar.alAceptarse(dteId));
    await TenantContext.run(TENANT_ID_PRUEBA, () => enviar.alAceptarse(dteId));

    expect(correo.enviados.map((c) => c.para)).toEqual(['dte@losandes.cl']);
    const estado = await http.get(`/dte/por-origen/${ventaId}/envio-al-cliente`);
    expect(estado.status).toBe(200);
    expect(cuerpo(estado)).toMatchObject({ corresponde: true, estado: 'enviado', correo: 'dte@losandes.cl', intentos: 1 });

    const historial = await http.get(`/auditoria/venta/${ventaId}`);
    expect(cuerpo<Array<{ que: string }>>(historial).map((h) => h.que)).toContain('sii.enviado-al-cliente');
  });

  it('la llave por documento la pone la base: el segundo reclamo no entra', async () => {
    await prepararEmision();
    const ventaId = await venderFactura(await crearClienteFactura());
    await elSiiAcepta();
    const dteId = await dteIdDe(ventaId);
    const envios = app.get(EnvioAlReceptorRepository);

    const primero = await TenantContext.run(TENANT_ID_PRUEBA, () => envios.reclamar(dteId, ventaId, new Date()));
    const segundo = await TenantContext.run(TENANT_ID_PRUEBA, () => envios.reclamar(dteId, ventaId, new Date()));

    expect([primero, segundo]).toEqual([true, false]);
  });

  it('sin correo la venta lo dice; con el correo escrito ahí sale y queda en la ficha', async () => {
    await prepararEmision();
    const clienteId = await crearClienteFactura();
    const ventaId = await venderFactura(clienteId);
    await elSiiAcepta();
    const dteId = await dteIdDe(ventaId);
    await TenantContext.run(TENANT_ID_PRUEBA, () => app.get(EnviarDteAlReceptorUseCase).alAceptarse(dteId));

    const antes = await http.get(`/dte/por-origen/${ventaId}/envio-al-cliente`);
    expect(cuerpo(antes)).toMatchObject({ estado: 'sin_correo', motivo: 'Falta el correo de intercambio del cliente.' });
    expect(correo.enviados).toHaveLength(0);

    const reenvio = await http.post(`/dte/por-origen/${ventaId}/envio-al-cliente`).send({ correo: 'dte@losandes.cl' });

    expect(reenvio.status).toBe(201);
    expect(cuerpo(reenvio)).toMatchObject({ estado: 'enviado', correo: 'dte@losandes.cl', intentos: 2 });
    expect(correo.enviados.map((c) => c.para)).toEqual(['dte@losandes.cl']);
    expect(cuerpo(await http.get(`/clientes/${clienteId}`))).toMatchObject({ correoIntercambio: 'dte@losandes.cl' });
  });

  it('un correo mal escrito vuelve con un mensaje que dice cómo es', async () => {
    await prepararEmision();
    const ventaId = await venderFactura(await crearClienteFactura());
    await elSiiAcepta();

    const respuesta = await http.post(`/dte/por-origen/${ventaId}/envio-al-cliente`).send({ correo: 'dte arroba losandes' });

    expect(respuesta.status).toBe(409);
    expect(cuerpo<{ code: string }>(respuesta).code).toBe('CORREO_DE_INTERCAMBIO_INVALIDO');
  });

  it('reenviar tiene tope por día: el sexto clic responde 429 y no manda nada (F16 del 12-11)', async () => {
    await prepararEmision();
    const ventaId = await venderFactura(await crearClienteFactura('dte@losandes.cl'));
    await elSiiAcepta();

    for (let i = 0; i < 5; i++) {
      expect((await http.post(`/dte/por-origen/${ventaId}/envio-al-cliente`).send({})).status).toBe(201);
    }
    const sexto = await http.post(`/dte/por-origen/${ventaId}/envio-al-cliente`).send({});

    expect(sexto.status).toBe(429);
    expect(cuerpo<{ code: string }>(sexto).code).toBe('DEMASIADOS_REENVIOS_HOY');
    expect(correo.enviados).toHaveLength(5);
  });

  it('la copia cedible sale en PDF', async () => {
    await prepararEmision();
    const ventaId = await venderFactura(await crearClienteFactura());

    const respuesta = await http.get(`/dte/por-origen/${ventaId}/pdf?copia=cedible`).buffer(true);

    expect(respuesta.status).toBe(200);
    expect(respuesta.headers['content-type']).toContain('application/pdf');
  });
});
