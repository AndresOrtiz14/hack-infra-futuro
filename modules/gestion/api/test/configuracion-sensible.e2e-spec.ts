/**
 * LO QUE CAMBIA CON QUÉ FIRMA Y A NOMBRE DE QUIÉN EMITE EL NEGOCIO ES DEL ADMIN.
 *
 * Reemplazar el certificado digital, pisar los datos del emisor, pedir o cargar
 * folios ante el SII y encender o apagar módulos pedían solo el módulo
 * Configuración (o Fiscal). Un empleado al que el dueño le dio Configuración
 * para cambiar los colores del ticket podía subir otro certificado y dejar los
 * documentos firmados por otra persona, o apagar la emisión.
 *
 * Se prueba el TOKEN CONTRA LA API, que es el único permiso de verdad: el
 * empleado tiene los dos módulos y aun así no pasa. Mirar sí puede.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  AppDePruebas,
  cerrarApp,
  crearAppDePruebas,
  limpiarTablas,
  sembrarConfiguracionDePruebas,
  tokenDeUsuarioCon,
} from './utils/app-de-pruebas';
import { SUCURSAL_ID_PRUEBA } from './utils/variables-de-entorno';

describe('La configuración sensible pide un administrador — E2E HTTP', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
  });

  beforeEach(async () => {
    await limpiarTablas(app);
    await sembrarConfiguracionDePruebas(app.get(DataSource));
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  /** Un usuario REAL, no admin, con Configuración y Fiscal. */
  async function empleadoConConfiguracion() {
    const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['config', 'fiscal'] });
    const servidor = app.getHttpServer() as Parameters<typeof request>[0];
    const con = (r: request.Test) =>
      r.set('X-Tenant', entorno.tenantId).set('X-Sucursal', SUCURSAL_ID_PRUEBA).set('Authorization', `Bearer ${token}`);
    return {
      get: (url: string) => con(request(servidor).get(url)),
      post: (url: string, cuerpo: object) => con(request(servidor).post(url)).send(cuerpo),
      put: (url: string, cuerpo: object) => con(request(servidor).put(url)).send(cuerpo),
      patch: (url: string, cuerpo: object) => con(request(servidor).patch(url)).send(cuerpo),
    };
  }

  const EMISOR = {
    rut: '76192083-9',
    razonSocial: 'OTRA EMPRESA SPA',
    giro: 'Comercio',
    actividadEconomica: [471100],
    direccionOrigen: 'Calle Falsa 123',
    comunaOrigen: 'Concepción',
    fechaResolucion: '2014-08-22',
    numeroResolucion: 80,
  };

  describe('el empleado con Configuración y Fiscal, que no es admin', () => {
    it('NO reemplaza el certificado digital (ni leyéndolo del archivo ni a mano)', async () => {
      const empleado = await empleadoConConfiguracion();

      const desdeArchivo = await empleado.post('/fiscal/certificados/leer', { pfxBase64: 'AAAA', password: 'x' });
      const aMano = await empleado.post('/fiscal/certificados', {
        rutContribuyente: '76192083-9',
        serie: 'abc',
        notValidAfter: '2030-01-01T00:00:00.000Z',
      });

      expect(desdeArchivo.status).toBe(403);
      expect(aMano.status).toBe(403);
    });

    it('NO pisa los datos del emisor', async () => {
      const respuesta = await (await empleadoConConfiguracion()).put('/emisor', EMISOR);

      expect(respuesta.status).toBe(403);
      const guardado = (await entorno.http.get('/emisor')).body as { razonSocial?: string } | null;
      expect(guardado?.razonSocial).not.toBe('OTRA EMPRESA SPA');
    });

    it('NO pide ni carga folios ante el SII', async () => {
      const empleado = await empleadoConConfiguracion();

      expect((await empleado.post('/fiscal/cafs', { tipoDte: 39, cantidad: 10 })).status).toBe(403);
      expect((await empleado.post('/fiscal/cafs/cargar', { xml: '<AUTORIZACION/>', tipoDte: 39 })).status).toBe(403);
    });

    it('NO enciende el pedido automático de folios: deja al sistema pidiendo al SII a nombre del negocio', async () => {
      const empleado = await empleadoConConfiguracion();

      const respuesta = await empleado.put('/fiscal/folios/pedido-automatico/39', { activo: true, cantidad: 300, cadaDias: 7 });

      expect(respuesta.status).toBe(403);
      expect((await entorno.http.get('/fiscal/folios/pedido-automatico')).body).toEqual({ pedidos: [] });
    });

    it('NO enciende ni apaga módulos', async () => {
      const empleado = await empleadoConConfiguracion();

      expect((await empleado.put('/configuracion/modulos', { claves: ['ventas'] })).status).toBe(403);
      expect((await empleado.patch('/configuracion/modulos', { usaRemitos: true })).status).toBe(403);
    });

    it('pero sigue pudiendo MIRAR el certificado cargado y los folios', async () => {
      const empleado = await empleadoConConfiguracion();

      expect((await empleado.get('/fiscal/certificados')).status).toBe(200);
      expect((await empleado.get('/fiscal/folios')).status).toBe(200);
      expect((await empleado.get('/fiscal/folios/pedido-automatico')).status).toBe(200);
    });
  });

  /**
   * LEER EL EMISOR SIGUE ABIERTO AL MOSTRADOR. Vender, Ventas y Notas de
   * crédito lo piden para imprimir el RUT y la razón social en cada boleta:
   * si leerlo pidiera un admin, el cajero imprimiría boletas sin emisor. Solo
   * escribirlo pide un admin.
   */
  describe('el cajero, que solo tiene Ventas', () => {
    it('lee los datos del emisor para imprimirlos en la boleta', async () => {
      await entorno.http.put('/emisor').send(EMISOR);
      const token = await tokenDeUsuarioCon(app, entorno.tenantId, { esAdmin: false, modulos: ['ventas'] });

      const respuesta = await request(app.getHttpServer() as Parameters<typeof request>[0])
        .get('/emisor')
        .set('X-Sucursal', SUCURSAL_ID_PRUEBA)
        .set('Authorization', `Bearer ${token}`);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ rut: EMISOR.rut, razonSocial: EMISOR.razonSocial });
    });
  });

  describe('el administrador', () => {
    it('sí guarda los datos del emisor', async () => {
      const respuesta = await entorno.http.put('/emisor').send(EMISOR);

      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ razonSocial: 'OTRA EMPRESA SPA' });
    });

    it('sí enciende y apaga módulos', async () => {
      const respuesta = await entorno.http.patch('/configuracion/modulos').send({ usaRemitos: true });

      expect(respuesta.status).toBe(200);
    });
  });
});
